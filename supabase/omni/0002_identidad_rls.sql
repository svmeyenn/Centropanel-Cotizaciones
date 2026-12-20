-- Igual que normalizarFono (src/lib/mensajes.ts) y normalizePhone de WAS.
create or replace function __ESQ__.omni_normalizar_telefono(p_fono text, p_prefijo text default '56')
returns text language sql immutable set search_path = pg_catalog as $$
  with d as (select regexp_replace(coalesce(p_fono, ''), '\D', '', 'g') as n)
  select case
    when n = '' then null
    when p_fono ~ '^\s*(\+|00)' then regexp_replace(n, '^00', '')
    when n like p_prefijo || '%' and length(n) >= length(p_prefijo) + 8 then n
    when n like '9%' and length(n) = 9 then p_prefijo || n
    when length(n) = 8 and p_prefijo = '56' then '569' || n
    else n end
  from d;
$$;

-- Leads que tienen ese teléfono o correo (últimos 9 dígitos, como src/lib/meta.ts).
create or replace function __ESQ__.omni_leads_por_valor(p_tipo text, p_valor text)
returns bigint[] language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select coalesce(array_agg(distinct l.id_clientify order by l.id_clientify), '{}')
  from v_leads l
  where case p_tipo
    when 'telefono' then right(p_valor, 9) = any (
      select right(regexp_replace(coalesce(t, ''), '\D', '', 'g'), 9)
      from unnest(array[l.telefono] || array(select x->>'phone' from jsonb_array_elements(coalesce(l.telefonos, '[]'::jsonb)) x)) t
      where length(regexp_replace(coalesce(t, ''), '\D', '', 'g')) >= 8)
    when 'email' then lower(p_valor) = any (
      array[lower(l.email)] || array(select lower(x->>'email') from jsonb_array_elements(coalesce(l.emails, '[]'::jsonb)) x))
    else false end;
$$;

-- Devuelve (y crea si falta) la identidad, resuelta contra los leads.
create or replace function __ESQ__.omni_resolver_identidad(p_tipo text, p_valor text, p_nombre text default null)
returns __ESQ__.omni_identidades language plpgsql security definer set search_path = __ESQ__, pg_catalog as $$
declare i omni_identidades; c bigint[];
begin
  if p_tipo in ('psid','igsid') then c := '{}';
  else c := omni_leads_por_valor(p_tipo, p_valor); end if;
  insert into omni_identidades (tipo, valor, nombre_visible) values (p_tipo, p_valor, left(nullif(btrim(p_nombre), ''), 120))
  on conflict (tipo, valor) do update set nombre_visible = coalesce(omni_identidades.nombre_visible, excluded.nombre_visible)
  returning * into i;
  -- Una decisión humana (decidido_por) no se pisa sola.
  if i.decidido_por is null then
    update omni_identidades set
      id_clientify = case when cardinality(c) = 1 then c[1] else null end,
      estado = case cardinality(c) when 0 then 'sin_lead' when 1 then 'resuelta' else 'ambigua' end,
      candidatos = c, actualizado_en = now()
    where id = i.id returning * into i;
  end if;
  return i;
end $$;

-- Quién ve una conversación (P-3.4).
create or replace function __ESQ__.omni_ve_conversacion(p_conv uuid)
returns boolean language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select exists (
    select 1 from omni_conversaciones c
    join omni_canales k on k.id = c.id_canal
    left join clientify_contactos l on l.id_clientify = c.id_clientify
    where c.id = p_conv and mi_id_vendedor() is not null and ve_pais(c.id_pais)
      and (es_admin() or c.id_asignado = mi_id_vendedor() or k.id_vendedor_dueno = mi_id_vendedor()
           or lower(l.propietario_email) = lower((select email from mi_vendedor()))
           or (k.compartido and c.id_asignado is null)));
$$;

create or replace function __ESQ__.omni_puede_operar_canal(p_canal uuid)
returns boolean language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select auth.role() = 'service_role' or exists (
    select 1 from omni_canales k
    where k.id = p_canal and k.activo
      and (es_admin() or k.id_vendedor_dueno = mi_id_vendedor()
           or k.id_agente in (select id from omni_agentes where id_vendedor = mi_id_vendedor() and revocado_en is null)));
$$;

-- Estado vigente de consentimiento por canal: el último registro manda; 'todos' cuenta para cualquier canal.
create or replace function __ESQ__.omni_dio_de_baja(p_identidad uuid, p_lead bigint, p_canal text)
returns boolean language sql stable security definer set search_path = __ESQ__, pg_catalog as $$
  select coalesce((
    select estado = 'optout' from omni_consentimientos
    where (id_identidad = p_identidad or (p_lead is not null and id_clientify = p_lead))
      and canal in (p_canal, 'todos')
    order by registrado_en desc limit 1), false);
$$;

-- Igual que OPT_OUT de src/core/rules.js:42.
create or replace function __ESQ__.omni_es_baja(p_texto text)
returns boolean language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_texto, '') ~* '^\s*(baja|stop|salir|no (me )?(env[ií]en?|enviar|escriban|escribas|mandes|manden)( m[aá]s)?( mensajes)?|no m[aá]s( mensajes)?)\s*[.!]*\s*$';
$$;

-- RLS: lectura por visibilidad; escritura solo por RPC.
alter table __ESQ__.omni_config enable row level security;
alter table __ESQ__.omni_agentes enable row level security;
alter table __ESQ__.omni_canales enable row level security;
alter table __ESQ__.omni_identidades enable row level security;
alter table __ESQ__.omni_conversaciones enable row level security;
alter table __ESQ__.omni_mensajes enable row level security;
alter table __ESQ__.omni_adjuntos enable row level security;
alter table __ESQ__.omni_salida enable row level security;
alter table __ESQ__.omni_consentimientos enable row level security;

create policy omni_config_ver on __ESQ__.omni_config for select to authenticated using ((select __ESQ__.mi_id_vendedor()) is not null);
create policy omni_agentes_ver on __ESQ__.omni_agentes for select to authenticated
  using (id_vendedor = (select __ESQ__.mi_id_vendedor()) or (select __ESQ__.es_admin()));
create policy omni_canales_ver on __ESQ__.omni_canales for select to authenticated
  using ((select __ESQ__.mi_id_vendedor()) is not null and __ESQ__.ve_pais(id_pais));
create policy omni_identidades_ver on __ESQ__.omni_identidades for select to authenticated
  using (exists (select 1 from __ESQ__.omni_conversaciones c where c.id_identidad = omni_identidades.id and __ESQ__.omni_ve_conversacion(c.id)));
create policy omni_conv_ver on __ESQ__.omni_conversaciones for select to authenticated using (__ESQ__.omni_ve_conversacion(id));
create policy omni_msg_ver on __ESQ__.omni_mensajes for select to authenticated using (__ESQ__.omni_ve_conversacion(id_conversacion));
create policy omni_adj_ver on __ESQ__.omni_adjuntos for select to authenticated
  using (exists (select 1 from __ESQ__.omni_mensajes m where m.id = id_mensaje and __ESQ__.omni_ve_conversacion(m.id_conversacion)));
create policy omni_salida_ver on __ESQ__.omni_salida for select to authenticated
  using (exists (select 1 from __ESQ__.omni_mensajes m where m.id = id_mensaje and __ESQ__.omni_ve_conversacion(m.id_conversacion)));
create policy omni_consent_ver on __ESQ__.omni_consentimientos for select to authenticated
  using ((select __ESQ__.mi_id_vendedor()) is not null and (id_clientify is null or __ESQ__.lead_visible(id_clientify)));
-- Sin políticas de insert/update/delete: todo pasa por funciones SECURITY DEFINER.
revoke all on __ESQ__.omni_config, __ESQ__.omni_agentes, __ESQ__.omni_canales, __ESQ__.omni_identidades,
  __ESQ__.omni_conversaciones, __ESQ__.omni_mensajes, __ESQ__.omni_adjuntos, __ESQ__.omni_salida, __ESQ__.omni_consentimientos from anon;
revoke insert, update, delete, truncate on __ESQ__.omni_config, __ESQ__.omni_agentes, __ESQ__.omni_canales, __ESQ__.omni_identidades,
  __ESQ__.omni_conversaciones, __ESQ__.omni_mensajes, __ESQ__.omni_adjuntos, __ESQ__.omni_salida, __ESQ__.omni_consentimientos from authenticated;
