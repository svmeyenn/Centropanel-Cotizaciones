-- WP-S8 · funciones pedidas por el Plan 3. __ESQ__ = sandbox | public. Solo agrega objetos nuevos.

-- Alta de lead desde un canal (Plan 3, C01). lead_crear devuelve {"id": n} o {"duplicados": [...]} (verificado leyendo su definición).
create or replace function __ESQ__.lead_crear_desde_canal(p_nombre text, p_apellido text, p_telefono text, p_email text,
  p_comuna text, p_canal text, p_nota text, p_propietario_email text default null)
returns bigint language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare r jsonb;
begin
  r := lead_crear(jsonb_build_object(
    'nombre', p_nombre, 'apellido', p_apellido, 'comuna', p_comuna,
    'telefonos', case when nullif(btrim(p_telefono), '') is null then '[]'::jsonb else jsonb_build_array(p_telefono) end,
    'emails', case when nullif(btrim(p_email), '') is null then '[]'::jsonb else jsonb_build_array(lower(p_email)) end,
    'origen', 'WhatsApp Scheduler · ' || coalesce(p_canal, 'whatsapp'), 'observaciones', left(p_nota, 2000),
    'propietario', p_propietario_email), false);
  if r ? 'id' then return (r->>'id')::bigint; end if;
  raise exception 'Ya existe un lead con ese teléfono o correo: %', coalesce(r->>'duplicados', r::text);
end $$;
revoke execute on function __ESQ__.lead_crear_desde_canal(text,text,text,text,text,text,text,text) from public, anon;
grant execute on function __ESQ__.lead_crear_desde_canal(text,text,text,text,text,text,text,text) to authenticated, service_role;

-- Las conversaciones abiertas siguen al nuevo dueño del lead (forma de omni_tr_fusion).
create or replace function __ESQ__.omni_tr_propietario()
returns trigger language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare v bigint;
begin
  select id into v from vendedores where lower(email) = lower(new.propietario_email) and activo limit 1;
  if v is not null then
    update omni_conversaciones set id_asignado = v, actualizado_en = now()
     where id_clientify = new.id_clientify and estado <> 'resuelta' and id_asignado is distinct from v;
  end if;
  return new;
end $$;
create trigger omni_tr_propietario after update of propietario_email on __ESQ__.clientify_contactos
  for each row when (new.propietario_email is distinct from old.propietario_email)
  execute function __ESQ__.omni_tr_propietario();
revoke execute on function __ESQ__.omni_tr_propietario() from public, anon, authenticated;

-- Posventa (Plan 3, G02). pedido_despachos(id_pedido, fecha), pedidos(num_pedido, id_cotizacion), cotizaciones_lead(p_ids bigint[]).
create or replace view __ESQ__.v_posventa_whatsapp with (security_invoker = true) as
select cl.id_clientify, l.nombre_completo, l.telefono, p.num_pedido, d.fecha as fecha_despacho
  from __ESQ__.pedido_despachos d join __ESQ__.pedidos p on p.id = d.id_pedido
  join lateral (select x.id_clientify from __ESQ__.cotizaciones_lead(array[p.id_cotizacion]) x limit 1) cl on true
  join __ESQ__.v_leads l on l.id_clientify = cl.id_clientify;
revoke all on __ESQ__.v_posventa_whatsapp from public, anon;
grant select on __ESQ__.v_posventa_whatsapp to authenticated, service_role;
