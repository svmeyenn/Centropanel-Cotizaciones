create or replace function __ESQ__.omni_config_valor(p_clave text)
returns jsonb language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select valor from omni_config where clave = p_clave;
$$;

create or replace function __ESQ__.omni_asignado_inicial(p_canal __ESQ__.omni_canales, p_lead bigint)
returns bigint language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select coalesce(
    (select v.id from clientify_contactos l join vendedores v on lower(v.email) = lower(l.propietario_email) and v.activo
      where l.id_clientify = p_lead limit 1),
    case when not p_canal.compartido then p_canal.id_vendedor_dueno end,
    (select (valor #>> '{}')::bigint from omni_config where clave = 'asignacion.por_defecto' and valor <> 'null'::jsonb),
    (select min(id) from vendedores where activo and rol = 'Administrador'));
$$;

create or replace function __ESQ__.omni_conversacion_de(p_canal __ESQ__.omni_canales, p_ident __ESQ__.omni_identidades)
returns uuid language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare v uuid;
begin
  insert into omni_conversaciones (id_canal, id_identidad, id_clientify, id_pais, id_asignado)
  values (p_canal.id, p_ident.id, p_ident.id_clientify,
          coalesce((select id_pais from clientify_contactos where id_clientify = p_ident.id_clientify), p_canal.id_pais),
          omni_asignado_inicial(p_canal, p_ident.id_clientify))
  on conflict (id_canal, id_identidad) do update
    set id_clientify = coalesce(omni_conversaciones.id_clientify, excluded.id_clientify)
  returning id into v;
  return v;
end $$;

-- Orden de los estados de entrega: solo se avanza.
create or replace function __ESQ__.omni_rango_estado(p text) returns int language sql immutable set search_path = pg_catalog as $$
  select case p when 'borrador' then 0 when 'en_cola' then 1 when 'desconocido' then 2 when 'fallido' then 2
    when 'enviado' then 3 when 'entregado' then 4 when 'leido' then 5 when 'recibido' then 5 when 'cancelado' then 6 else -1 end;
$$;

/*
 Ingesta por lotes (agente de escritorio y webhooks). p_items: arreglo de
 { "clave": "…", "id_externo": "…", "direccion": "entrante|saliente", "tipo": "texto|imagen|…",
   "cuerpo": "…", "ocurrido_en": "ISO", "estado": "recibido|enviado|entregado|leido",
   "autor_tipo": "cliente|vendedor|asistente|sistema",
   "contacto": { "tipo": "telefono|email|psid|igsid", "valor": "…", "nombre": "…" },
   "adjuntos": [ { "nombre": "…", "mime": "…", "tamano": 123, "miniatura": "base64?" } ],
   "meta": { … } }
 Devuelve [{ clave, id_mensaje, id_conversacion, nuevo, ignorado? }].
*/
create or replace function __ESQ__.omni_registrar(p_canal uuid, p_items jsonb)
returns jsonb language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare
  k omni_canales; it jsonb; a jsonb; idn omni_identidades; v_conv uuid; v_msg uuid; v_out jsonb := '[]';
  v_valor text; v_pref text; v_existe boolean;
begin
  select * into k from omni_canales where id = p_canal and activo;
  if k.id is null then raise exception 'Ese canal no existe o está apagado.'; end if;
  if not omni_puede_operar_canal(p_canal) then
    raise exception 'No puede registrar mensajes de este canal.' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then
    raise exception 'Envíe un arreglo de hasta 200 mensajes.';
  end if;
  select coalesce(nullif(regexp_replace(prefijo_telefono, '\D', '', 'g'), ''), '56') into v_pref from paises where id = k.id_pais;

  for it in select * from jsonb_array_elements(p_items) loop
    select id, id_conversacion into v_msg, v_conv from omni_mensajes where clave = it->>'clave';
    v_existe := v_msg is not null;
    if v_existe then
      if omni_rango_estado(it->>'estado') > (select omni_rango_estado(estado) from omni_mensajes where id = v_msg) then
        update omni_mensajes set estado = it->>'estado' where id = v_msg;
      end if;
    else
      v_valor := it->'contacto'->>'valor';
      if it->'contacto'->>'tipo' = 'telefono' then v_valor := omni_normalizar_telefono(v_valor, v_pref); end if;
      if v_valor is null then
        v_out := v_out || jsonb_build_object('clave', it->>'clave', 'ignorado', 'sin_contacto'); continue;
      end if;
      idn := omni_resolver_identidad(it->'contacto'->>'tipo', v_valor, it->'contacto'->>'nombre');
      -- P5: de quien no es lead no se guarda nada, salvo en canales comerciales.
      if idn.estado = 'sin_lead' and not k.captura_desconocidos then
        v_out := v_out || jsonb_build_object('clave', it->>'clave', 'ignorado', 'sin_lead'); continue;
      end if;
      v_conv := omni_conversacion_de(k, idn);
      -- Eco de algo que salió de la bandeja (ya existe con otra clave y ese id del proveedor): no se duplica.
      select id into v_msg from omni_mensajes
       where id_conversacion = v_conv and nullif(it->>'id_externo', '') is not null
         and (id_externo = it->>'id_externo' or meta->'partes' ? (it->>'id_externo'));
      if v_msg is not null then
        v_out := v_out || jsonb_build_object('clave', it->>'clave', 'id_mensaje', v_msg, 'id_conversacion', v_conv, 'nuevo', false);
        continue;
      end if;
      insert into omni_mensajes (id_conversacion, clave, id_externo, direccion, tipo, cuerpo, autor_tipo, estado, ocurrido_en, meta)
      values (v_conv, it->>'clave', nullif(it->>'id_externo', ''), it->>'direccion', coalesce(it->>'tipo', 'texto'),
              left(it->>'cuerpo', 8000), coalesce(it->>'autor_tipo', case when it->>'direccion' = 'entrante' then 'cliente' else 'vendedor' end),
              coalesce(it->>'estado', case when it->>'direccion' = 'entrante' then 'recibido' else 'enviado' end),
              coalesce((it->>'ocurrido_en')::timestamptz, now()), coalesce(it->'meta', '{}'))
      on conflict (clave) do nothing
      returning id into v_msg;
      if v_msg is null then  -- carrera con otra llamada: ya existe
        select id into v_msg from omni_mensajes where clave = it->>'clave'; v_existe := true;
      else
        for a in select * from jsonb_array_elements(coalesce(it->'adjuntos', '[]')) loop
          insert into omni_adjuntos (id_mensaje, nombre, mime, tamano, miniatura)
          values (v_msg, left(coalesce(a->>'nombre', 'archivo'), 200), coalesce(a->>'mime', 'application/octet-stream'),
                  (a->>'tamano')::bigint, a->>'miniatura');
        end loop;
        if it->>'direccion' = 'entrante' and omni_es_baja(it->>'cuerpo') then
          insert into omni_consentimientos (id_identidad, id_clientify, canal, estado, fuente, evidencia)
          values (idn.id, idn.id_clientify, case when k.tipo like 'whatsapp%' then 'whatsapp' when k.tipo = 'correo' then 'correo' else k.tipo end,
                  'optout', 'cliente_pidio', left(it->>'cuerpo', 500));
        end if;
      end if;
    end if;
    v_out := v_out || jsonb_build_object('clave', it->>'clave', 'id_mensaje', v_msg, 'id_conversacion', v_conv, 'nuevo', not v_existe,
      'adjuntos', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'nombre', nombre)), '[]') from omni_adjuntos where id_mensaje = v_msg and ruta is null));
  end loop;
  return v_out;
end $$;

-- Estado de entrega por id del proveedor (recibos de Baileys, statuses de Cloud API).
create or replace function __ESQ__.omni_estado_entrega(p_canal uuid, p_items jsonb)  -- [{ "id_externo": "…", "estado": "entregado|leido|fallido", "error": "…" }]
returns int language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare it jsonb; n int := 0; f int;
begin
  if not omni_puede_operar_canal(p_canal) then raise exception 'No puede operar este canal.' using errcode = 'insufficient_privilege'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    update omni_mensajes m set estado = it->>'estado', error = left(it->>'error', 500)
    from omni_conversaciones c
    where m.id_conversacion = c.id and c.id_canal = p_canal and m.id_externo = it->>'id_externo'
      and omni_rango_estado(it->>'estado') > omni_rango_estado(m.estado);
    get diagnostics f = row_count;
    n := n + f;
  end loop;
  return n;
end $$;

/*
 Escribir desde la web (o el asistente del Plan 3). Valida permiso, baja y ventana de 24 h.
 p_adjuntos: [{ "origen": "cotizacion|lead_archivo|documento|canal", "id_origen": 123, "nombre": "…", "mime": "…", "ruta": "…" }]
*/
create or replace function __ESQ__.omni_encolar(
  p_conversacion uuid, p_clave text, p_cuerpo text, p_tipo text default 'texto',
  p_adjuntos jsonb default '[]', p_plantilla text default null, p_ids_cotizacion bigint[] default '{}',
  p_no_antes_de timestamptz default now(), p_autor_tipo text default 'vendedor', p_estado_inicial text default 'en_cola')
returns uuid language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare c omni_conversaciones; k omni_canales; i omni_identidades; v_msg uuid; a jsonb; v_canal_cons text;
begin
  if mi_id_vendedor() is null and auth.role() <> 'service_role' then raise exception 'Sin sesión.' using errcode = 'insufficient_privilege'; end if;
  if auth.role() <> 'service_role' and (not puede_editar() or not omni_ve_conversacion(p_conversacion)) then
    raise exception 'Su perfil no permite escribir en esta conversación.' using errcode = 'insufficient_privilege';
  end if;
  if p_estado_inicial not in ('en_cola','borrador') then raise exception 'Estado inicial inválido.'; end if;
  if p_autor_tipo not in ('vendedor','asistente','sistema') then raise exception 'Autor inválido.'; end if;
  select * into c from omni_conversaciones where id = p_conversacion;
  select * into k from omni_canales where id = c.id_canal;
  select * into i from omni_identidades where id = c.id_identidad;
  if not k.activo then raise exception 'Ese canal está apagado.'; end if;
  if k.tipo in ('llamada','nota','formulario_meta','formulario_web') then raise exception 'Por este canal no se envían mensajes.'; end if;
  v_canal_cons := case when k.tipo like 'whatsapp%' then 'whatsapp' when k.tipo = 'correo' then 'correo' else k.tipo end;
  -- Una baja bloquea todo, también plantillas.
  if omni_dio_de_baja(i.id, c.id_clientify, v_canal_cons) then
    raise exception 'Este contacto pidió no recibir mensajes por este canal.';
  end if;
  -- Ventana de 24 h: fuera de ella, Cloud API solo admite plantillas; Messenger/IG requieren etiqueta HUMAN_AGENT (hasta 7 días).
  if k.tipo = 'whatsapp_cloud' and p_tipo <> 'plantilla' and (c.ultimo_entrante_en is null or c.ultimo_entrante_en < now() - interval '24 hours') then
    raise exception 'Pasaron más de 24 horas desde el último mensaje del cliente: usa una plantilla aprobada.';
  end if;
  -- Con el permiso human_agent aprobado por Meta (omni_config 'meta.human_agent' = true) se responde hasta 7 días; sin él, 24 h.
  if k.tipo in ('messenger','instagram') and (c.ultimo_entrante_en is null or c.ultimo_entrante_en < now() -
       case when coalesce((omni_config_valor('meta.human_agent') #>> '{}')::boolean, false) then interval '7 days' else interval '24 hours' end) then
    raise exception 'Pasó el plazo que Meta permite para responder a este contacto.';
  end if;
  insert into omni_mensajes (id_conversacion, clave, direccion, tipo, cuerpo, autor_tipo, id_autor, estado, plantilla, ids_cotizacion, ocurrido_en, meta)
  values (p_conversacion, p_clave, 'saliente', p_tipo, left(p_cuerpo, 8000), p_autor_tipo, mi_id_vendedor(), p_estado_inicial,
          p_plantilla, p_ids_cotizacion, greatest(now(), p_no_antes_de),
          case when k.tipo in ('messenger','instagram') and c.ultimo_entrante_en < now() - interval '24 hours'
               then '{"etiqueta_meta":"HUMAN_AGENT"}'::jsonb else '{}'::jsonb end)
  on conflict (clave) do nothing returning id into v_msg;
  if v_msg is null then select id into v_msg from omni_mensajes where clave = p_clave; return v_msg; end if;  -- reintento del navegador
  for a in select * from jsonb_array_elements(coalesce(p_adjuntos, '[]')) loop
    insert into omni_adjuntos (id_mensaje, nombre, mime, ruta, bucket, origen, id_origen)
    values (v_msg, left(a->>'nombre', 200), coalesce(a->>'mime', 'application/octet-stream'), a->>'ruta', a->>'bucket',
            coalesce(a->>'origen', 'canal'), (a->>'id_origen')::bigint);
  end loop;
  if p_estado_inicial = 'en_cola' then
    insert into omni_salida (id_mensaje, id_canal, no_antes_de) values (v_msg, k.id, p_no_antes_de);
  end if;
  insert into bitacora (tabla, id_fila, accion, user_id, id_vendedor, quien, cambios)
  values ('omni_mensajes', v_msg::text, 'creado', auth.uid(), mi_id_vendedor(), (select nombre from mi_vendedor()),
          jsonb_build_object('omni_accion', 'encolar', 'conversacion', p_conversacion, 'canal', k.tipo, 'autor', p_autor_tipo, 'estado', p_estado_inicial));
  return v_msg;
end $$;

-- Una persona aprueba un borrador (del asistente, Plan 3): pasa a la cola.
create or replace function __ESQ__.omni_aprobar_borrador(p_mensaje uuid, p_cuerpo text default null)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare m omni_mensajes; k uuid;
begin
  select * into m from omni_mensajes where id = p_mensaje and estado = 'borrador';
  if m.id is null then raise exception 'Ese borrador ya no existe o ya se envió.'; end if;
  if not puede_editar() or not omni_ve_conversacion(m.id_conversacion) then raise exception 'Sin permiso.' using errcode = 'insufficient_privilege'; end if;
  select id_canal into k from omni_conversaciones where id = m.id_conversacion;
  update omni_mensajes set estado = 'en_cola', cuerpo = coalesce(left(p_cuerpo, 8000), cuerpo), id_autor = mi_id_vendedor(),
         meta = meta || jsonb_build_object('aprobado_por', mi_id_vendedor(), 'editado', p_cuerpo is not null and p_cuerpo <> m.cuerpo)
   where id = p_mensaje;
  insert into omni_salida (id_mensaje, id_canal) values (p_mensaje, k);
end $$;

-- El agente toma trabajo de sus canales. Lease de 2 minutos; lo vencido vuelve a la cola (omni_liberar_vencidos).
create or replace function __ESQ__.omni_tomar_salida(p_agente uuid, p_max int default 5)
returns table (id_salida uuid, id_mensaje uuid, id_canal uuid, destino text, tipo text, cuerpo text, adjuntos jsonb, intentos smallint, ids_cotizacion bigint[])
language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
#variable_conflict use_column
begin
  if not exists (select 1 from omni_agentes where id = p_agente and id_vendedor = mi_id_vendedor() and revocado_en is null) then
    raise exception 'Este equipo no está registrado a su nombre.' using errcode = 'insufficient_privilege';
  end if;
  update omni_agentes set ultimo_latido = now() where id = p_agente;
  return query
  with t as (
    select s.id from omni_salida s join omni_canales k on k.id = s.id_canal
    where s.estado = 'en_cola' and s.no_antes_de <= now() and k.id_agente = p_agente and k.activo
    order by s.no_antes_de limit least(greatest(p_max, 1), 20)
    for update of s skip locked)
  update omni_salida s set estado = 'tomado', tomado_por = p_agente, lease_hasta = now() + interval '2 minutes',
         intentos = s.intentos + 1, actualizado_en = now()
  from t, omni_mensajes m, omni_conversaciones c, omni_identidades i
  where s.id = t.id and m.id = s.id_mensaje and c.id = m.id_conversacion and i.id = c.id_identidad
  returning s.id, m.id, s.id_canal, i.valor, m.tipo, m.cuerpo,
    (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'mime', a.mime, 'bucket', a.bucket, 'ruta', a.ruta,
            'origen', a.origen, 'id_origen', a.id_origen)), '[]') from omni_adjuntos a where a.id_mensaje = m.id),
    s.intentos, m.ids_cotizacion;
end $$;

-- p_partes: ids del proveedor de cada parte enviada (texto y cada archivo); p_id_externo = el primero.
create or replace function __ESQ__.omni_confirmar_salida(p_salida uuid, p_ok boolean, p_id_externo text default null,
  p_error text default null, p_reintentar boolean default false, p_partes text[] default '{}')
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare s omni_salida;
begin
  select * into s from omni_salida where id = p_salida for update;
  if s.id is null then raise exception 'Ese envío no existe.'; end if;
  if auth.role() <> 'service_role' and not exists (select 1 from omni_agentes where id = s.tomado_por and id_vendedor = mi_id_vendedor()) then
    raise exception 'Este envío lo tomó otro equipo.' using errcode = 'insufficient_privilege';
  end if;
  if p_ok then
    update omni_salida set estado = 'enviado', lease_hasta = null, actualizado_en = now() where id = p_salida;
    -- Si el eco del canal llegó antes que esta confirmación, se borra la copia (aún no anotada).
    delete from omni_mensajes d using omni_mensajes w
     where w.id = s.id_mensaje and d.id_conversacion = w.id_conversacion and d.id <> w.id and d.id_lead_actividad is null
       and (d.id_externo = p_id_externo or d.id_externo = any (p_partes));
    update omni_mensajes set estado = 'enviado', id_externo = coalesce(p_id_externo, id_externo), ocurrido_en = now(),
           meta = meta || jsonb_build_object('partes', to_jsonb(p_partes)) where id = s.id_mensaje;
  elsif p_reintentar and s.intentos < s.max_intentos then
    -- espera exponencial: 1, 2, 4, 8 minutos
    update omni_salida set estado = 'en_cola', tomado_por = null, lease_hasta = null, ultimo_error = left(p_error, 500),
           no_antes_de = now() + (interval '1 minute' * power(2, s.intentos - 1)), actualizado_en = now() where id = p_salida;
  else
    update omni_salida set estado = 'fallido', lease_hasta = null, ultimo_error = left(p_error, 500), actualizado_en = now() where id = p_salida;
    update omni_mensajes set estado = 'fallido', error = left(p_error, 500) where id = s.id_mensaje;
  end if;
end $$;

-- Lo tomado por un equipo que se apagó a mitad: NO se reenvía solo (igual que engine.js #recover).
create or replace function __ESQ__.omni_liberar_vencidos()
returns int language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare n int;
begin
  with v as (update omni_salida set estado = 'fallido', ultimo_error = 'El equipo se desconectó durante el envío. Revisa el chat antes de reintentar.',
             actualizado_en = now() where estado = 'tomado' and lease_hasta < now() returning id_mensaje)
  update omni_mensajes m set estado = 'desconocido', error = 'No se pudo confirmar el envío. Revisa el chat antes de reintentar.'
  from v where m.id = v.id_mensaje;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function __ESQ__.omni_reintentar(p_mensaje uuid)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  if not puede_editar() or not omni_ve_conversacion((select id_conversacion from omni_mensajes where id = p_mensaje)) then
    raise exception 'Sin permiso.' using errcode = 'insufficient_privilege'; end if;
  update omni_salida set estado = 'en_cola', no_antes_de = now(), intentos = 0, tomado_por = null, lease_hasta = null, actualizado_en = now()
   where id_mensaje = p_mensaje and estado in ('fallido','cancelado');
  update omni_mensajes set estado = 'en_cola', error = null where id = p_mensaje and estado in ('fallido','desconocido','cancelado');
end $$;

create or replace function __ESQ__.omni_cancelar(p_mensaje uuid)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  if not puede_editar() or not omni_ve_conversacion((select id_conversacion from omni_mensajes where id = p_mensaje)) then
    raise exception 'Sin permiso.' using errcode = 'insufficient_privilege'; end if;
  update omni_salida set estado = 'cancelado', actualizado_en = now() where id_mensaje = p_mensaje and estado = 'en_cola';
  if not found then raise exception 'Ya salió o lo está enviando un equipo: no se puede cancelar.'; end if;
  update omni_mensajes set estado = 'cancelado' where id = p_mensaje;
end $$;

-- Agentes y canales de escritorio.
create or replace function __ESQ__.omni_registrar_agente(p_id uuid, p_equipo text, p_version text)
returns uuid language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  if mi_id_vendedor() is null then raise exception 'Sin sesión.' using errcode = 'insufficient_privilege'; end if;
  insert into omni_agentes (id, id_vendedor, equipo, version) values (coalesce(p_id, gen_random_uuid()), mi_id_vendedor(), left(p_equipo, 80), left(p_version, 20))
  on conflict (id) do update set ultimo_latido = now(), version = excluded.version, equipo = excluded.equipo
    where omni_agentes.id_vendedor = mi_id_vendedor() and omni_agentes.revocado_en is null
  returning id into p_id;
  if p_id is null then raise exception 'Este equipo fue dado de baja o es de otra persona.' using errcode = 'insufficient_privilege'; end if;
  return p_id;
end $$;

-- Un número vinculado en WAS. Personal por defecto; "compartido" solo lo marca un administrador desde la web.
create or replace function __ESQ__.omni_vincular_numero(p_agente uuid, p_telefono text, p_nombre text)
returns uuid language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare v uuid; v_pais bigint;
begin
  if not exists (select 1 from omni_agentes where id = p_agente and id_vendedor = mi_id_vendedor() and revocado_en is null) then
    raise exception 'Este equipo no está registrado a su nombre.' using errcode = 'insufficient_privilege'; end if;
  select id into v_pais from paises where p_telefono like regexp_replace(prefijo_telefono, '\D', '', 'g') || '%' and opera order by length(prefijo_telefono) desc limit 1;
  insert into omni_canales (tipo, nombre, identificador, id_pais, id_vendedor_dueno, id_agente)
  values ('whatsapp_escritorio', left(p_nombre, 60), p_telefono, coalesce(v_pais, mi_pais(), 1), mi_id_vendedor(), p_agente)
  on conflict (tipo, identificador) do update set id_agente = excluded.id_agente, activo = true
    where omni_canales.id_vendedor_dueno = mi_id_vendedor() or omni_canales.compartido or es_admin()
  returning id into v;
  if v is null then raise exception 'Ese número está registrado a nombre de otro vendedor. Pide a un administrador que lo traspase.'; end if;
  return v;
end $$;

-- Bandeja: estado, asignación y lectura.
create or replace function __ESQ__.omni_cambiar_estado(p_conv uuid, p_estado text, p_hasta timestamptz default null)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  if not omni_ve_conversacion(p_conv) or not puede_editar() then raise exception 'Sin permiso.' using errcode = 'insufficient_privilege'; end if;
  if p_estado not in ('abierta','pendiente','resuelta','pospuesta') then raise exception 'Estado inválido.'; end if;
  if p_estado = 'pospuesta' and (p_hasta is null or p_hasta <= now()) then raise exception 'Elige una fecha futura para retomarla.'; end if;
  update omni_conversaciones set estado = p_estado, pospuesta_hasta = case when p_estado = 'pospuesta' then p_hasta end, actualizado_en = now() where id = p_conv;
end $$;

create or replace function __ESQ__.omni_asignar(p_conv uuid, p_vendedor bigint)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare c omni_conversaciones;
begin
  select * into c from omni_conversaciones where id = p_conv;
  if not omni_ve_conversacion(p_conv) or not (es_admin() or c.id_asignado = mi_id_vendedor() or c.id_asignado is null) then
    raise exception 'Solo quien la tiene asignada o un administrador puede reasignarla.' using errcode = 'insufficient_privilege'; end if;
  if not exists (select 1 from vendedores where id = p_vendedor and activo) then raise exception 'Ese vendedor no está activo.'; end if;
  update omni_conversaciones set id_asignado = p_vendedor, actualizado_en = now() where id = p_conv;
  insert into bitacora (tabla, id_fila, accion, user_id, id_vendedor, quien, cambios)
  values ('omni_conversaciones', p_conv::text, 'modificado', auth.uid(), mi_id_vendedor(), (select nombre from mi_vendedor()),
          jsonb_build_object('omni_accion', 'asignar', 'antes', c.id_asignado, 'despues', p_vendedor));
end $$;

create or replace function __ESQ__.omni_marcar_leida(p_conv uuid)
returns void language sql security definer set search_path = __ESQ__, pg_catalog as $$
  update omni_conversaciones set no_leidos = 0 where id = p_conv and omni_ve_conversacion(p_conv);
$$;

-- Decisión humana sobre un número de varios leads (reemplaza crm.json decisions).
create or replace function __ESQ__.omni_decidir_identidad(p_identidad uuid, p_lead bigint)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare i omni_identidades;
begin
  select * into i from omni_identidades where id = p_identidad;
  if not puede_editar() or not (p_lead = any (i.candidatos) or es_admin()) or not lead_visible(p_lead) then
    raise exception 'Ese lead no tiene este contacto o no es de su mercado.' using errcode = 'insufficient_privilege'; end if;
  update omni_identidades set id_clientify = p_lead, estado = 'resuelta', decidido_por = mi_id_vendedor(), actualizado_en = now() where id = p_identidad;
  update omni_conversaciones set id_clientify = p_lead where id_identidad = p_identidad;
end $$;

create or replace function __ESQ__.omni_baja(p_identidad uuid, p_lead bigint, p_canal text, p_estado text, p_evidencia text,
  p_telefono text default null)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  if not puede_editar() then raise exception 'Sin permiso.' using errcode = 'insufficient_privilege'; end if;
  if p_lead is not null and not lead_visible(p_lead) then raise exception 'Ese lead no es de su mercado.'; end if;
  if p_identidad is null and p_telefono is not null then
    p_identidad := (omni_resolver_identidad('telefono', omni_normalizar_telefono(p_telefono, '56'))).id;
  end if;
  insert into omni_consentimientos (id_identidad, id_clientify, canal, estado, fuente, evidencia, id_vendedor)
  values (p_identidad, p_lead, p_canal, p_estado, 'vendedor', left(p_evidencia, 500), mi_id_vendedor());
end $$;

-- Lo que el agente de escritorio necesita saber al arrancar y cada 5 minutos.
create or replace function __ESQ__.omni_mi_config(p_agente uuid)
returns jsonb language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select jsonb_build_object(
    'flags', (select jsonb_object_agg(clave, valor) from omni_config where clave like 'flag.%'),
    'canales', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'telefono', identificador, 'compartido', compartido,
                 'captura_desconocidos', captura_desconocidos, 'activo', activo)), '[]')
                from omni_canales where id_agente = p_agente),
    'bajas', (select coalesce(jsonb_agg(distinct i.valor), '[]') from omni_identidades i
              where i.tipo = 'telefono' and omni_dio_de_baja(i.id, i.id_clientify, 'whatsapp')));
$$;

-- Vincular un archivo ya subido a Storage con su adjunto (lo llaman el agente y la web después del upload).
create or replace function __ESQ__.omni_adjunto_subido(p_adjunto uuid, p_ruta text)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  update omni_adjuntos a set bucket = case when '__ESQ__' = 'sandbox' then 'omni-adjuntos-sandbox' else 'omni-adjuntos' end, ruta = p_ruta
    from omni_mensajes m
   where a.id = p_adjunto and m.id = a.id_mensaje and omni_ve_conversacion(m.id_conversacion)
     and p_ruta like m.id_conversacion::text || '/' || m.id::text || '/%';
  if not found then raise exception 'Ese adjunto no existe o la ruta no corresponde.'; end if;
end $$;


-- Abre (o devuelve) la conversación de un lead en un canal: para "Escribir" desde la ficha.
create or replace function __ESQ__.omni_iniciar(p_lead bigint, p_canal uuid)
returns uuid language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare k omni_canales; l v_leads; v_pref text; v_valor text; v_tipo text; i omni_identidades;
begin
  if not puede_editar() or not lead_visible(p_lead) then raise exception 'Ese lead no existe o no es de su mercado.' using errcode = 'insufficient_privilege'; end if;
  select * into k from omni_canales where id = p_canal and activo;
  if k.id is null then raise exception 'Ese canal no existe o está apagado.'; end if;
  if not (k.compartido or k.id_vendedor_dueno = mi_id_vendedor() or es_admin()) then raise exception 'Ese canal es de otro vendedor.' using errcode = 'insufficient_privilege'; end if;
  select * into l from v_leads where id_clientify = p_lead;
  select coalesce(nullif(regexp_replace(prefijo_telefono, '\D', '', 'g'), ''), '56') into v_pref from paises where id = l.id_pais;
  if k.tipo = 'correo' then v_tipo := 'email'; v_valor := lower(coalesce(l.email, l.emails->0->>'email'));
  elsif k.tipo like 'whatsapp%' then v_tipo := 'telefono'; v_valor := omni_normalizar_telefono(coalesce(l.telefono, l.telefonos->0->>'phone'), v_pref);
  else raise exception 'Por este canal la conversación la inicia el cliente.'; end if;
  if v_valor is null then raise exception 'El lead no tiene % registrado.', case when v_tipo = 'email' then 'correo' else 'teléfono' end; end if;
  i := omni_resolver_identidad(v_tipo, v_valor, l.nombre_completo);
  if i.estado = 'ambigua' and i.decidido_por is null then
    update omni_identidades set id_clientify = p_lead, estado = 'resuelta', decidido_por = mi_id_vendedor() where id = i.id returning * into i;
  end if;
  return omni_conversacion_de(k, i);
end $$;

-- Nota o llamada manual (canal manual del país del lead; se crea la primera vez).
create or replace function __ESQ__.omni_registrar_manual(p_lead bigint, p_tipo text, p_texto text, p_meta jsonb default '{}')
returns uuid language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare k omni_canales; l v_leads; i omni_identidades; v_conv uuid; v_msg uuid; v_pref text;
begin
  if p_tipo not in ('nota','llamada') then raise exception 'Tipo inválido.'; end if;
  if not puede_editar() or not lead_visible(p_lead) then raise exception 'Ese lead no existe o no es de su mercado.' using errcode = 'insufficient_privilege'; end if;
  if length(btrim(coalesce(p_texto, ''))) = 0 then raise exception 'Escribe qué pasó.'; end if;
  select * into l from v_leads where id_clientify = p_lead;
  insert into omni_canales (tipo, nombre, identificador, id_pais, compartido)
  values (p_tipo, case p_tipo when 'nota' then 'Notas' else 'Llamadas' end, 'manual-' || l.id_pais, l.id_pais, true)
  on conflict (tipo, identificador) do update set activo = true returning * into k;
  select coalesce(nullif(regexp_replace(prefijo_telefono, '\D', '', 'g'), ''), '56') into v_pref from paises where id = l.id_pais;
  if coalesce(l.telefono, l.telefonos->0->>'phone') is not null then
    i := omni_resolver_identidad('telefono', omni_normalizar_telefono(coalesce(l.telefono, l.telefonos->0->>'phone'), v_pref), l.nombre_completo);
  elsif coalesce(l.email, l.emails->0->>'email') is not null then
    i := omni_resolver_identidad('email', lower(coalesce(l.email, l.emails->0->>'email')), l.nombre_completo);
  else raise exception 'El lead no tiene teléfono ni correo para agrupar la nota.'; end if;
  if i.id_clientify is distinct from p_lead then
    update omni_identidades set id_clientify = p_lead, estado = 'resuelta', decidido_por = mi_id_vendedor() where id = i.id returning * into i;
  end if;
  v_conv := omni_conversacion_de(k, i);
  insert into omni_mensajes (id_conversacion, clave, direccion, tipo, cuerpo, autor_tipo, id_autor, estado, ocurrido_en, meta, id_lead_actividad)
  values (v_conv, 'manual:' || gen_random_uuid(), 'interno', p_tipo, left(p_texto, 8000), 'vendedor', mi_id_vendedor(), 'recibido', now(), coalesce(p_meta, '{}'), 0)
  returning id into v_msg;
  return v_msg;
end $$;

-- Toma de salida para canales de servidor (Cloud API, Messenger, Instagram, correo). Solo service_role.
create or replace function __ESQ__.omni_tomar_salida_servidor(p_max int default 25)
returns table (id_salida uuid, id_mensaje uuid, id_canal uuid, tipo_canal text, externo jsonb, destino text, tipo text, cuerpo text,
               plantilla text, adjuntos jsonb, meta jsonb, ids_cotizacion bigint[], intentos smallint)
language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
#variable_conflict use_column
begin
  if auth.role() <> 'service_role' then raise exception 'Solo el servidor.' using errcode = 'insufficient_privilege'; end if;
  return query
  with t as (
    select s.id from omni_salida s join omni_canales k on k.id = s.id_canal
    where s.estado = 'en_cola' and s.no_antes_de <= now() and k.activo and k.tipo in ('whatsapp_cloud','messenger','instagram','correo')
    order by s.no_antes_de limit least(greatest(p_max, 1), 50) for update of s skip locked)
  update omni_salida s set estado = 'tomado', lease_hasta = now() + interval '2 minutes', intentos = s.intentos + 1, actualizado_en = now()
  from t, omni_mensajes m, omni_conversaciones c, omni_identidades i, omni_canales k
  where s.id = t.id and m.id = s.id_mensaje and c.id = m.id_conversacion and i.id = c.id_identidad and k.id = s.id_canal
  returning s.id, m.id, s.id_canal, k.tipo, k.externo, i.valor, m.tipo, m.cuerpo, m.plantilla,
    (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'nombre', a.nombre, 'mime', a.mime, 'bucket', a.bucket, 'ruta', a.ruta,
            'origen', a.origen, 'id_origen', a.id_origen)), '[]') from omni_adjuntos a where a.id_mensaje = m.id),
    m.meta, m.ids_cotizacion, s.intentos;
end $$;

-- Enlaza una identidad (PSID/IGSID) al lead que creó o encontró meta_ingresar. Solo service_role.
create or replace function __ESQ__.omni_enlazar_identidad(p_tipo text, p_valor text, p_lead bigint)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
begin
  if auth.role() <> 'service_role' then raise exception 'Solo el servidor.' using errcode = 'insufficient_privilege'; end if;
  insert into omni_identidades (tipo, valor, id_clientify, estado) values (p_tipo, p_valor, p_lead, 'resuelta')
  on conflict (tipo, valor) do update set id_clientify = coalesce(omni_identidades.id_clientify, p_lead),
    estado = case when omni_identidades.id_clientify is null then 'resuelta' else omni_identidades.estado end, actualizado_en = now();
  update omni_conversaciones c set id_clientify = p_lead from omni_identidades i
   where i.tipo = p_tipo and i.valor = p_valor and c.id_identidad = i.id and c.id_clientify is null;
end $$;

-- Configuración de canales (solo administradores).
create or replace function __ESQ__.omni_configurar_canal(p_canal uuid, p_cambios jsonb)
returns void language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare antes omni_canales;
begin
  if not es_admin() then raise exception 'Solo un administrador configura canales.' using errcode = 'insufficient_privilege'; end if;
  if exists (select 1 from jsonb_object_keys(p_cambios) k where k not in ('nombre','compartido','captura_desconocidos','id_vendedor_dueno','activo')) then
    raise exception 'Cambio no permitido.'; end if;
  select * into antes from omni_canales where id = p_canal;
  if coalesce((p_cambios->>'captura_desconocidos')::boolean, antes.captura_desconocidos)
     and not coalesce((p_cambios->>'compartido')::boolean, antes.compartido) then
    raise exception 'Solo un canal compartido de la empresa puede guardar mensajes de números que no son leads.';
  end if;
  update omni_canales set
    nombre = coalesce(left(p_cambios->>'nombre', 60), nombre),
    compartido = coalesce((p_cambios->>'compartido')::boolean, compartido),
    captura_desconocidos = coalesce((p_cambios->>'captura_desconocidos')::boolean, captura_desconocidos),
    id_vendedor_dueno = case when p_cambios ? 'id_vendedor_dueno' then (p_cambios->>'id_vendedor_dueno')::bigint else id_vendedor_dueno end,
    activo = coalesce((p_cambios->>'activo')::boolean, activo)
  where id = p_canal;
  insert into bitacora (tabla, id_fila, accion, user_id, id_vendedor, quien, cambios)
  values ('omni_canales', p_canal::text, 'modificado', auth.uid(), mi_id_vendedor(), (select nombre from mi_vendedor()),
          jsonb_build_object('omni_accion', 'configurar', 'antes', to_jsonb(antes), 'cambios', p_cambios));
end $$;

-- Alta de canales de servidor (Cloud API, página, buzón). Solo administradores.
create or replace function __ESQ__.omni_crear_canal(p_tipo text, p_nombre text, p_identificador text, p_id_pais bigint,
  p_externo jsonb default '{}', p_dueno bigint default null, p_compartido boolean default true, p_captura boolean default false)
returns uuid language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare v uuid;
begin
  if not es_admin() then raise exception 'Solo un administrador configura canales.' using errcode = 'insufficient_privilege'; end if;
  if p_tipo = 'whatsapp_escritorio' then raise exception 'Los números de escritorio se vinculan desde WhatsApp Scheduler.'; end if;
  if p_externo::text ~* '(token|secret|clave|password)' then raise exception 'No guardes secretos en la configuración del canal.'; end if;
  insert into omni_canales (tipo, nombre, identificador, id_pais, id_vendedor_dueno, compartido, captura_desconocidos, externo)
  values (p_tipo, left(p_nombre, 60), p_identificador, p_id_pais, p_dueno, p_compartido, p_captura, coalesce(p_externo, '{}'))
  returning id into v;
  return v;
end $$;

-- Permisos solo sobre las funciones omni_ (no toca las existentes): nada para anon; authenticated sí.
do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = '__ESQ__' and p.proname like 'omni\_%' loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
revoke execute on function __ESQ__.omni_liberar_vencidos() from authenticated;
-- Funciones internas: solo desde otras funciones o desde el servidor.
revoke execute on function __ESQ__.omni_resolver_identidad(text,text,text) from authenticated;
revoke execute on function __ESQ__.omni_leads_por_valor(text,text) from authenticated;
revoke execute on function __ESQ__.omni_conversacion_de(__ESQ__.omni_canales,__ESQ__.omni_identidades) from authenticated;
revoke execute on function __ESQ__.omni_asignado_inicial(__ESQ__.omni_canales,bigint) from authenticated;
revoke execute on function __ESQ__.omni_tomar_salida_servidor(int) from authenticated;
revoke execute on function __ESQ__.omni_enlazar_identidad(text,text,bigint) from authenticated;
revoke execute on function __ESQ__.omni_liberar_vencidos() from authenticated;

