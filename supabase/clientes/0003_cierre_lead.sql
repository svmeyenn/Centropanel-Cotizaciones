-- Al cerrar un lead (perdido, no calificado o cliente) sus cotizaciones se
-- cierran con el: perdido, todas rechazadas; cliente, una aceptada y las demas
-- rechazadas. Las que tienen pedido no se tocan nunca.
-- Para sandbox: ejecutar reemplazando 'public' por 'sandbox'.

-- Las cotizaciones de un lead, para preguntar antes de cerrarlo.
create or replace function public.lead_cierre_cotizaciones(p_lead bigint)
returns table (id bigint, folio text, estado text, neto numeric, moneda text, con_pedido boolean)
language sql stable security definer set search_path to 'public', 'pg_catalog'
as $$
  select c.id, c.num_cotizacion, c.estado, t.total_neto::numeric, c.moneda,
         exists (select 1 from public.pedidos p where p.id_cotizacion = c.id)
    from public.v_cotizacion_lead x
    join public.cotizaciones c on c.id = x.id_cotizacion
    left join public.v_cotizacion_totales t on t.id = c.id
   where x.id_clientify = p_lead
     and public.mi_id_vendedor() is not null
     and public.lead_visible(p_lead)
   order by c.num_cotizacion;
$$;

-- Cambia el estado del lead y cierra sus cotizaciones en un solo paso. Con el
-- estado que el lead ya tiene, solo cierra las cotizaciones pendientes.
create or replace function public.lead_cerrar(
  p_lead bigint, p_estado text, p_aceptada bigint default null, p_motivo bigint default null,
  p_comentario text default null, p_rechazar_aceptadas boolean default false)
returns text
language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $$
declare
  yo bigint := public.mi_id_vendedor();
  es_perdido boolean; vigente boolean; v_acep text; v_rech text; v_motivo text;
  v_coment text := nullif(btrim(coalesce(p_comentario, '')), '');
  ids bigint[]; hay_aceptadas boolean;
begin
  if not public.puede_editar() then
    raise exception 'Su perfil no permite cambiar el estado de un lead.' using errcode = 'insufficient_privilege';
  end if;
  if not public.lead_visible(p_lead) then raise exception 'No se encontro el lead.'; end if;
  select 'perdido' = any (marcas), activo into es_perdido, vigente from public.estados_lead where codigo = p_estado;
  if es_perdido is null or not (es_perdido or p_estado = 'client') then
    raise exception 'Ese estado no cierra un lead.';
  end if;
  if length(v_coment) > 1000 then raise exception 'El comentario es demasiado largo (maximo 1000 letras).'; end if;
  select codigo into v_acep from public.estados_cotizacion where rol = 'aceptada';
  select codigo into v_rech from public.estados_cotizacion where rol = 'rechazada';

  if p_aceptada is not null then
    if es_perdido then raise exception 'Un lead perdido no puede tener una cotizacion aceptada.'; end if;
    if not exists (select 1 from public.lead_cierre_cotizaciones(p_lead) q where q.id = p_aceptada and not q.con_pedido) then
      raise exception 'Esa cotizacion no se puede marcar como aceptada.';
    end if;
  elsif not es_perdido
    and not exists (select 1 from public.lead_cierre_cotizaciones(p_lead) q where q.con_pedido)
    and exists (select 1 from public.lead_cierre_cotizaciones(p_lead) q where q.estado <> v_rech) then
    raise exception 'Elija cual cotizacion queda aceptada.';
  end if;

  select array_agg(q.id), coalesce(bool_or(q.estado = v_acep), false) into ids, hay_aceptadas
    from public.lead_cierre_cotizaciones(p_lead) q
   where not q.con_pedido and q.estado <> v_rech and q.id is distinct from p_aceptada;
  if hay_aceptadas and not coalesce(p_rechazar_aceptadas, false) then
    raise exception 'Hay cotizaciones ya aceptadas: confirme que tambien se rechazan.';
  end if;
  if ids is not null then
    select etiqueta into v_motivo from public.motivos_estado
     where id = p_motivo and tipo = 'cotizacion' and estado = v_rech and activo;
    if v_motivo is null then raise exception 'Elija el motivo del rechazo de las cotizaciones.'; end if;
  end if;

  -- Un estado desactivado no se le pone a nadie; el que ya lo tiene si puede
  -- resolver sus cotizaciones.
  if vigente then
    perform public.lead_fijar_estado(p_lead, p_estado);
  elsif p_estado is distinct from (select estado_efectivo from public.v_leads where id_clientify = p_lead) then
    raise exception 'Ese estado no es valido.';
  end if;

  if p_aceptada is not null then
    update public.cotizaciones set estado = v_acep where id = p_aceptada and estado <> v_acep;
  end if;
  if ids is not null then
    update public.cotizaciones set estado = v_rech where id = any (ids);
    insert into public.estado_registros (tipo, id_ref, estado, id_motivo, motivo, comentario, id_vendedor)
    select 'cotizacion', i, v_rech, p_motivo, v_motivo, v_coment, yo from unnest(ids) i;
  end if;
  return format('Estado actualizado. Cotizaciones rechazadas: %s.', coalesce(cardinality(ids), 0));
end;
$$;

-- Leads cerrados que aun tienen cotizaciones sin resolver: lo que dejan los
-- cambios masivos y las importaciones, donde no hay a quien preguntar.
create or replace function public.leads_cierre_pendiente(p_ids bigint[] default null)
returns table (id_clientify bigint, nombre text, estado text, folios text)
language sql stable security definer set search_path to 'public', 'pg_catalog'
as $$
  select l.id_clientify, l.nombre_completo::text, l.estado_efectivo,
         string_agg(c.num_cotizacion, ', ' order by c.num_cotizacion)
    from public.v_cotizacion_lead x
    join public.cotizaciones c on c.id = x.id_cotizacion
    join public.v_leads l on l.id_clientify = x.id_clientify
    join public.estados_lead e on e.codigo = l.estado_efectivo
    join public.estados_cotizacion ec on ec.codigo = c.estado
   where public.mi_id_vendedor() is not null
     and public.ve_pais(l.id_pais)
     and (p_ids is null or l.id_clientify = any (p_ids))
     and ('perdido' = any (e.marcas) or e.codigo = 'client')
     and ec.rol is distinct from 'rechazada'
     and not (e.codigo = 'client' and ec.rol is not distinct from 'aceptada')
     and not exists (select 1 from public.pedidos p where p.id_cotizacion = c.id)
   group by 1, 2, 3
   order by 2;
$$;

revoke all on function public.lead_cierre_cotizaciones(bigint) from public, anon;
revoke all on function public.lead_cerrar(bigint, text, bigint, bigint, text, boolean) from public, anon;
revoke all on function public.leads_cierre_pendiente(bigint[]) from public, anon;
grant execute on function public.lead_cierre_cotizaciones(bigint) to authenticated;
grant execute on function public.lead_cerrar(bigint, text, bigint, bigint, text, boolean) to authenticated;
grant execute on function public.leads_cierre_pendiente(bigint[]) to authenticated;
