-- Vendedores que deben enterarse de un cambio en una conversación.
create or replace function __ESQ__.omni_destinatarios(p_conv uuid)
returns setof bigint language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select distinct v.id from vendedores v, omni_conversaciones c join omni_canales k on k.id = c.id_canal
  left join clientify_contactos l on l.id_clientify = c.id_clientify
  where c.id = p_conv and v.activo and (
    v.id = c.id_asignado or v.id = k.id_vendedor_dueno or lower(v.email) = lower(l.propietario_email)
    or (v.rol in ('Administrador','Supervisor') and (v.mercado = 'Ambos'
        or c.id_pais = (select id from paises where codigo = case v.mercado when 'Peru' then 'PE' else 'CL' end))));
$$;

create or replace function __ESQ__.omni_tr_mensaje()
returns trigger language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare v bigint;
begin
  if tg_op = 'INSERT' then
    update omni_conversaciones set
      ultimo_mensaje_en = greatest(coalesce(ultimo_mensaje_en, new.ocurrido_en), new.ocurrido_en),
      ultimo_entrante_en = case when new.direccion = 'entrante' then greatest(coalesce(ultimo_entrante_en, new.ocurrido_en), new.ocurrido_en) else ultimo_entrante_en end,
      no_leidos = case when new.direccion = 'entrante' then no_leidos + 1 when new.direccion = 'saliente' and new.autor_tipo = 'vendedor' then 0 else no_leidos end,
      estado = case when new.direccion = 'entrante' and estado in ('resuelta','pospuesta') then 'abierta' else estado end,
      actualizado_en = now()
    where id = new.id_conversacion;
  end if;
  if new.direccion = 'saliente' and new.estado in ('enviado','entregado','leido') and new.autor_tipo = 'vendedor' then
    update omni_conversaciones set ultimo_saliente_en = greatest(coalesce(ultimo_saliente_en, new.ocurrido_en), new.ocurrido_en),
      primera_respuesta_en = coalesce(primera_respuesta_en, case when ultimo_entrante_en is not null then new.ocurrido_en end)
    where id = new.id_conversacion;
  end if;
  for v in select omni_destinatarios(new.id_conversacion) loop
    perform realtime.send(
      jsonb_build_object('conv', new.id_conversacion, 'msg', new.id, 'estado', new.estado, 'direccion', new.direccion),
      case when tg_op = 'INSERT' and new.direccion = 'entrante' then 'mensaje_entrante' when tg_op = 'INSERT' then 'mensaje_nuevo' else 'mensaje_estado' end,
      'omni:__ESQ__:v:' || v, true);
  end loop;
  return new;
end $$;
create trigger omni_tr_mensaje after insert or update of estado on __ESQ__.omni_mensajes
  for each row execute function __ESQ__.omni_tr_mensaje();

create or replace function __ESQ__.omni_tr_conversacion()
returns trigger language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare v bigint;
begin
  for v in select omni_destinatarios(new.id) loop
    perform realtime.send(jsonb_build_object('conv', new.id, 'estado', new.estado, 'asignado', new.id_asignado),
                          'conversacion', 'omni:__ESQ__:v:' || v, true);
  end loop;
  return new;
end $$;
create trigger omni_tr_conversacion after update of estado, id_asignado on __ESQ__.omni_conversaciones
  for each row execute function __ESQ__.omni_tr_conversacion();

-- El agente recibe aviso inmediato de trabajo nuevo en sus canales.
create or replace function __ESQ__.omni_tr_salida()
returns trigger language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare a uuid; v bigint;
begin
  select k.id_agente, g.id_vendedor into a, v from omni_canales k left join omni_agentes g on g.id = k.id_agente where k.id = new.id_canal;
  if a is not null then
    perform realtime.send(jsonb_build_object('agente', a, 'salida', new.id), 'salida', 'omni:__ESQ__:v:' || v, true);
  end if;
  return new;
end $$;
create trigger omni_tr_salida after insert on __ESQ__.omni_salida for each row when (new.estado = 'en_cola')
  execute function __ESQ__.omni_tr_salida();

-- Al fusionar leads (lead_fusionar inserta en lead_fusiones), lo omnicanal sigue al destino.
create or replace function __ESQ__.omni_tr_fusion()
returns trigger language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  update omni_identidades set id_clientify = new.id_destino, actualizado_en = now(),
         candidatos = array_remove(candidatos, new.id_origen)
   where id_clientify = new.id_origen;
  update omni_identidades set candidatos = array(select distinct unnest(array_replace(candidatos, new.id_origen, new.id_destino))),
         estado = case when cardinality(array(select distinct unnest(array_replace(candidatos, new.id_origen, new.id_destino)))) = 1 then 'resuelta' else estado end,
         id_clientify = case when cardinality(array(select distinct unnest(array_replace(candidatos, new.id_origen, new.id_destino)))) = 1 then new.id_destino else id_clientify end
   where new.id_origen = any (candidatos);
  update omni_conversaciones set id_clientify = new.id_destino where id_clientify = new.id_origen;
  update omni_consentimientos set id_clientify = new.id_destino where id_clientify = new.id_origen;
  return new;
end $$;
create trigger omni_tr_fusion after insert on __ESQ__.lead_fusiones for each row execute function __ESQ__.omni_tr_fusion();

-- Cuando sale un mensaje que nació de mensajes_programados: cerrar el programado y registrar el envío como hoy.
create or replace function __ESQ__.omni_tr_programado()
returns trigger language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare p mensajes_programados; v_user uuid;
begin
  select * into p from mensajes_programados where id_mensaje_omni = new.id and estado = 'Programado';
  if p.id is null then return new; end if;
  if new.estado = 'enviado' then
    select user_id into v_user from vendedores where id = p.id_vendedor;
    perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    perform lead_registrar_envio(p.id_clientify, 'whatsapp', coalesce(p.plantilla, 'Mensaje libre'), p.destino,
      coalesce(p.nombres_adjuntos[1:coalesce(array_length(p.ids_cotizacion, 1), 0)], '{}'),
      'Enviado desde la bandeja omnicanal.', coalesce(array_length(p.ids_cotizacion, 1), 0) > 0, null, left(p.cuerpo, 4500), null);
    update mensajes_programados set estado = 'Enviado', resuelto_en = now() where id = p.id;
    update omni_mensajes set meta = meta || '{"registrado_envio": true}' where id = new.id;
  elsif new.estado in ('fallido','cancelado') then
    update mensajes_programados set estado = 'Cancelado', resuelto_en = now() where id = p.id and new.estado = 'cancelado';
  end if;
  return new;
end $$;
create trigger omni_tr_programado after update of estado on __ESQ__.omni_mensajes
  for each row when (new.estado in ('enviado','fallido','cancelado') and old.estado is distinct from new.estado)
  execute function __ESQ__.omni_tr_programado();

-- Permisos solo sobre las funciones omni_ (no toca las existentes): nada para anon; authenticated sí.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = '__ESQ__' and p.proname like 'omni\_%' loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke execute on function __ESQ__.omni_liberar_vencidos() from authenticated;
-- Internas y de trigger: no ejecutables por usuarios (el do-block las re-concede, se vuelven a quitar).
revoke execute on function __ESQ__.omni_resolver_identidad(text,text,text) from authenticated;
revoke execute on function __ESQ__.omni_leads_por_valor(text,text) from authenticated;
revoke execute on function __ESQ__.omni_conversacion_de(__ESQ__.omni_canales,__ESQ__.omni_identidades) from authenticated;
revoke execute on function __ESQ__.omni_asignado_inicial(__ESQ__.omni_canales,bigint) from authenticated;
revoke execute on function __ESQ__.omni_tomar_salida_servidor(int) from authenticated;
revoke execute on function __ESQ__.omni_enlazar_identidad(text,text,bigint) from authenticated;
revoke execute on function __ESQ__.omni_liberar_vencidos() from authenticated;
revoke execute on function __ESQ__.omni_destinatarios(uuid) from authenticated;
revoke execute on function __ESQ__.omni_tr_mensaje() from authenticated;
revoke execute on function __ESQ__.omni_tr_conversacion() from authenticated;
revoke execute on function __ESQ__.omni_tr_salida() from authenticated;
revoke execute on function __ESQ__.omni_tr_fusion() from authenticated;
revoke execute on function __ESQ__.omni_tr_programado() from authenticated;

