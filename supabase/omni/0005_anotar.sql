create or replace function __ESQ__.omni_anotar_tramos()
returns int language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare
  c record; v_quieto interval := make_interval(mins => coalesce((omni_config_valor('anotar.quieto_min') #>> '{}')::int, 5));
  v_lineas text; v_ult omni_mensajes; v_autor bigint; v_id bigint; v_zona text; v_hoy date; v_canal text; v_nombre text;
  v_espera_yo boolean; v_hubo_resp boolean; v_tarea text; v_fecha date; v_cont text; v_nuevo text; v_n int := 0;
begin
  if (omni_config_valor('flag.anotar_servidor') #>> '{}')::boolean is not true then return 0; end if;
  -- Envíos que ya anotó lead_registrar_envio (campañas de WAS y programados del cotizador): 0 = "anotado por otra vía".
  update omni_mensajes set id_lead_actividad = 0
   where id_lead_actividad is null and coalesce((meta->>'registrado_envio')::boolean, false);
  select codigo into v_cont from estados_lead where rol = 'al_contactar' and activo;
  select codigo into v_nuevo from estados_lead where rol = 'nuevo';
  for c in
    select cv.*, k.tipo as tipo_canal, k.nombre as nombre_canal, i.valor as contacto
    from omni_conversaciones cv join omni_canales k on k.id = cv.id_canal join omni_identidades i on i.id = cv.id_identidad
    where cv.id_clientify is not null and cv.ultimo_mensaje_en < now() - v_quieto
      and exists (select 1 from omni_mensajes m where m.id_conversacion = cv.id and m.id_lead_actividad is null
                  and m.direccion <> 'interno' and m.estado not in ('borrador','en_cola','cancelado'))
    for update of cv skip locked
  loop
    select string_agg(to_char(m.ocurrido_en at time zone 'America/Santiago', 'DD-MM HH24:MI') || ' ' ||
             case when m.direccion = 'entrante' then coalesce(l.nombre_completo, 'Cliente')
                  when m.autor_tipo = 'asistente' then 'Asistente' else coalesce(v.nombre, 'Yo') end || ': ' ||
             coalesce(nullif(m.cuerpo, ''), '(' || m.tipo || ')'), E'\n' order by m.ocurrido_en),
           bool_or(m.direccion = 'entrante')
      into v_lineas, v_hubo_resp
      from omni_mensajes m left join vendedores v on v.id = m.id_autor left join clientify_contactos l on l.id_clientify = c.id_clientify
     where m.id_conversacion = c.id and m.id_lead_actividad is null and m.direccion <> 'interno' and m.estado not in ('borrador','en_cola','cancelado');
    select * into v_ult from omni_mensajes where id_conversacion = c.id and direccion <> 'interno' order by ocurrido_en desc limit 1;
    v_espera_yo := v_ult.direccion = 'entrante';
    v_autor := coalesce(c.id_asignado, (select id_vendedor_dueno from omni_canales where id = c.id_canal), (select min(id) from vendedores where activo and rol = 'Administrador'));
    select case p.codigo when 'PE' then 'America/Lima' else 'America/Santiago' end into v_zona from paises p where p.id = c.id_pais;
    v_hoy := (now() at time zone coalesce(v_zona, 'America/Santiago'))::date;
    v_canal := case when c.tipo_canal like 'whatsapp%' then 'WhatsApp' when c.tipo_canal = 'correo' then 'correo'
                    when c.tipo_canal = 'messenger' then 'Messenger' when c.tipo_canal = 'instagram' then 'Instagram' else c.tipo_canal end;
    -- Tarea: "Responder <canal>" si el último es del cliente y no hay una abierta; si no hay ninguna abierta, seguimiento a 2 días hábiles.
    v_tarea := null; v_fecha := null;
    if v_espera_yo and not exists (select 1 from lead_actividad where id_clientify = c.id_clientify and proxima_accion = 'Responder ' || v_canal
                                   and ejecutada_en is null and revocada_en is null and caducada_en is null) then
      v_tarea := 'Responder ' || v_canal; v_fecha := v_hoy;
    elsif not exists (select 1 from lead_actividad where id_clientify = c.id_clientify and proxima_accion is not null
                      and ejecutada_en is null and revocada_en is null and caducada_en is null) then
      v_tarea := 'Dar seguimiento al ' || v_canal || ' enviado';
      v_fecha := v_hoy + 2;
      while extract(isodow from v_fecha) in (6, 7) loop v_fecha := v_fecha + 1; end loop;
    end if;
    perform set_config('__ESQ__.registrando_envio', 'on', true);  -- guardia de lead_actividad (fn_lead_actividad_marca_envio)
    insert into lead_actividad (id_clientify, id_vendedor, fecha_hecho, comentario, proxima_accion, proxima_fecha, id_responsable, canal_envio)
    values (c.id_clientify, v_autor, v_hoy,
            left('Conversación por ' || v_canal || ' (' || c.nombre_canal || ', ' || c.contacto || '), registrada por la bandeja omnicanal.' || E'\n\n' || v_lineas, 4500),
            v_tarea, v_fecha, case when v_tarea is not null then v_autor end,
            case when c.tipo_canal like 'whatsapp%' then 'whatsapp' when c.tipo_canal = 'correo' then 'email' end)
    returning id into v_id;
    perform set_config('__ESQ__.registrando_envio', 'off', true);
    update omni_mensajes set id_lead_actividad = v_id
     where id_conversacion = c.id and id_lead_actividad is null and direccion <> 'interno' and estado not in ('borrador','en_cola','cancelado');
    update omni_conversaciones set anotado_hasta = v_ult.ocurrido_en where id = c.id;
    -- Si respondió: se cierran sus "Dar seguimiento…". Si el último es nuestro: se cierra "Responder …".
    update lead_actividad set ejecutada_en = now(), id_ejecutor = v_autor
     where id_clientify = c.id_clientify and ejecutada_en is null and revocada_en is null and caducada_en is null and id <> v_id
       and ((v_hubo_resp and proxima_accion like 'Dar seguimiento al %') or (not v_espera_yo and proxima_accion = 'Responder ' || v_canal));
    -- "No contactado" pasa a "Contactado" si hubo mensaje nuestro (igual que crm.js markContacted).
    if v_cont is not null and exists (select 1 from omni_mensajes where id_lead_actividad = v_id and direccion = 'saliente')
       and (select estado_efectivo from v_leads where id_clientify = c.id_clientify) = v_nuevo then
      perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from vendedores where id = v_autor))::text, true);
      perform lead_fijar_estado(c.id_clientify, v_cont);
    end if;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function __ESQ__.omni_anotar_tramos() from public, anon, authenticated;
grant execute on function __ESQ__.omni_anotar_tramos() to service_role;
