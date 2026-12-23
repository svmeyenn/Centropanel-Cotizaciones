-- Editar cantidades de una solicitud de cotizacion, repartir su orden de compra en varias y ver lo que falta.
-- Escrito para public; para sandbox se reemplaza "public." y el search_path por sandbox.

-- Separa p_cant de un item en un item nuevo, con sus precios y exclusiones, sin solicitud.
create or replace function public._item_separar(p_item bigint, p_cant numeric)
returns bigint language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare v_new bigint;
begin
  update public.necesidad_items set cantidad = cantidad - p_cant where id = p_item and cantidad > p_cant;
  if not found then raise exception 'La cantidad a separar no es valida.'; end if;
  insert into public.necesidad_items(id_necesidad, orden, id_materia_prima, id_producto, descripcion, unidad, cantidad, id_partida, nota, sku)
  select id_necesidad, orden, id_materia_prima, id_producto, descripcion, unidad, p_cant, id_partida, nota, sku
    from public.necesidad_items where id = p_item returning id into v_new;
  insert into public.nm_precios(id_participante, id_item, precio_unitario)
  select id_participante, v_new, precio_unitario from public.nm_precios where id_item = p_item;
  insert into public.nm_exclusiones(id_part, id_item, creado, creado_por, incluir)
  select id_part, v_new, creado, creado_por, incluir from public.nm_exclusiones where id_item = p_item;
  return v_new;
end $$;

-- p_items: [{id_item, cantidad}]. Lo que se baja queda sin solicitud; lo que se sube consume primero lo sin solicitud.
create or replace function public.sc_editar_cantidades(p_sc bigint, p_items jsonb)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare s public.solicitudes_cotizacion; i public.necesidad_items; l record; r record; v_delta numeric; v_toma numeric;
begin
  select * into s from public.solicitudes_cotizacion where id = p_sc for update;
  if not found then raise exception 'La solicitud no existe.'; end if;
  perform public.nm_cargar(s.id_necesidad, true);
  if s.estado not in ('Borrador', 'En cotizacion') then
    raise exception 'Una solicitud % no se puede editar.', lower(s.estado); end if;
  for r in select (e->>'id_item')::bigint as id_item, (e->>'cantidad')::numeric as cantidad from jsonb_array_elements(p_items) e loop
    select ni.* into i from public.necesidad_items ni join public.sc_items si on si.id_item = ni.id
     where ni.id = r.id_item and si.id_solicitud = p_sc and si.vigente for update of ni;
    if not found then raise exception 'Hay un producto que no es de esta solicitud.'; end if;
    if r.cantidad is null or r.cantidad <= 0 then raise exception 'La cantidad debe ser mayor que cero.'; end if;
    v_delta := r.cantidad - i.cantidad;
    if v_delta < 0 then
      perform public._item_separar(i.id, -v_delta);
    elsif v_delta > 0 then
      for l in select x.id, x.cantidad from public.necesidad_items x
                where x.id_necesidad = s.id_necesidad and x.id <> i.id
                  and x.id_materia_prima is not distinct from i.id_materia_prima
                  and x.id_producto is not distinct from i.id_producto
                  and not exists (select 1 from public.sc_items y where y.id_item = x.id)
                order by x.id for update loop
        exit when v_delta <= 0;
        v_toma := least(v_delta, l.cantidad);
        if v_toma = l.cantidad then delete from public.necesidad_items where id = l.id;
        else update public.necesidad_items set cantidad = cantidad - v_toma where id = l.id; end if;
        v_delta := v_delta - v_toma;
      end loop;
      update public.necesidad_items set cantidad = r.cantidad where id = i.id;
    end if;
  end loop;
  perform public.nm_recalcular(s.id_necesidad);
end $$;

-- p_items: [{id_item, cantidad}] que quedan pendientes. Pasan a una solicitud hermana adjudicada al mismo proveedor,
-- que genera su propia orden de compra.
create or replace function public.sc_dividir(p_sc bigint, p_items jsonb)
returns bigint language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare s public.solicitudes_cotizacion; n public.necesidades_material; i public.necesidad_items; o public.ordenes_compra;
  d record; r record; v_hija bigint; v_item bigint; v_folio text; v_k int := 1; v_resta numeric; v_toma numeric;
begin
  select * into s from public.solicitudes_cotizacion where id = p_sc for update;
  if not found then raise exception 'La solicitud no existe.'; end if;
  select * into n from public.necesidades_material where id = s.id_necesidad for update;
  if public.mi_id_vendedor() is null or n.id_pais not in (select public.paises_visibles()) or not public.puede_comprar() then
    raise exception 'Solo quien compra puede hacer esto.' using errcode = 'insufficient_privilege'; end if;
  if n.estado = 'Anulada' then raise exception 'La necesidad esta anulada.'; end if;
  if s.estado <> 'Adjudicada' then raise exception 'Solo se reparte una solicitud adjudicada.'; end if;
  if s.id_oc is not null then
    select * into o from public.ordenes_compra where id = s.id_oc for update;
    if o.estado not in ('Borrador', 'Pendiente aprobacion') then
      raise exception 'La orden % esta %: reverse primero su aprobacion o envio.', o.num_oc, lower(o.estado); end if;
    if exists (select 1 from public.oc_detalle where id_oc = o.id and recibido > 0)
       or exists (select 1 from public.oc_facturas where id_oc = o.id)
       or exists (select 1 from public.movimientos where id_oc = o.id) then
      raise exception 'La orden % ya tiene recepciones, facturas o pagos: no se puede repartir.', o.num_oc; end if;
  end if;
  if coalesce(jsonb_array_length(p_items), 0) = 0 then raise exception 'Indique que queda pendiente.'; end if;
  if (select coalesce(sum(x.cantidad), 0) from public.sc_items si join public.necesidad_items x on x.id = si.id_item
       where si.id_solicitud = p_sc and si.vigente)
     <= (select coalesce(sum((e->>'cantidad')::numeric), 0) from jsonb_array_elements(p_items) e) then
    raise exception 'No puede dejar todo pendiente.'; end if;
  loop
    v_k := v_k + 1;
    v_folio := s.folio || '.' || v_k;
    exit when not exists (select 1 from public.solicitudes_cotizacion where folio = v_folio);
  end loop;
  insert into public.solicitudes_cotizacion(folio, id_necesidad, id_padre, estado, id_participante, adjudicada_en, id_adjudicador, notas, fecha_entrega, direccion_destino)
  values (v_folio, s.id_necesidad, s.id_padre, 'Adjudicada', s.id_participante, s.adjudicada_en, s.id_adjudicador, s.notas, s.fecha_entrega, s.direccion_destino)
  returning id into v_hija;
  for r in select (e->>'id_item')::bigint as id_item, (e->>'cantidad')::numeric as cantidad from jsonb_array_elements(p_items) e loop
    select ni.* into i from public.necesidad_items ni join public.sc_items si on si.id_item = ni.id
     where ni.id = r.id_item and si.id_solicitud = p_sc and si.vigente for update of ni;
    if not found then raise exception 'Hay un producto que no es de esta solicitud.'; end if;
    if r.cantidad is null or r.cantidad <= 0 or r.cantidad > i.cantidad then
      raise exception 'La cantidad pendiente de % no es valida.', i.descripcion; end if;
    if s.id_oc is not null then
      v_resta := r.cantidad;
      for d in select id, unidades from public.oc_detalle where id_oc = s.id_oc
                  and id_materia_prima is not distinct from i.id_materia_prima
                  and id_producto is not distinct from i.id_producto order by id desc loop
        exit when v_resta <= 0;
        v_toma := least(v_resta, d.unidades);
        if v_toma = d.unidades then delete from public.oc_detalle where id = d.id;
        else update public.oc_detalle set unidades = unidades - v_toma where id = d.id; end if;
        v_resta := v_resta - v_toma;
      end loop;
      if v_resta > 0 then raise exception 'La orden % no tiene esa cantidad de %.', o.num_oc, i.descripcion; end if;
    end if;
    if r.cantidad = i.cantidad then
      update public.sc_items set vigente = false where id_solicitud = p_sc and id_item = i.id;
      v_item := i.id;
    else
      v_item := public._item_separar(i.id, r.cantidad);
    end if;
    insert into public.sc_items(id_solicitud, id_item) values (v_hija, v_item);
  end loop;
  perform public.nm_recalcular(s.id_necesidad);
  return v_hija;
end $$;

-- Por material: lo que pide el pedido, lo que esta en solicitudes vigentes y lo que esta en ordenes de compra.
create or replace function public.nm_cobertura(p_nm bigint)
returns table(id_materia_prima bigint, id_producto bigint, descripcion text, unidad text, requerido numeric, en_solicitud numeric, en_oc numeric)
language plpgsql stable security definer set search_path to 'public', 'pg_catalog' as $$
#variable_conflict use_column
declare v_pedido bigint;
begin
  if not public.nm_visible(p_nm) then raise exception 'La necesidad no existe.'; end if;
  select n.id_pedido into v_pedido from public.necesidades_material n where n.id = p_nm;
  return query
  with nec as (
    select i.id_materia_prima mp, i.id_producto pr, min(i.descripcion) d, min(i.unidad) u, sum(i.cantidad) total,
           coalesce(sum(i.cantidad) filter (where exists (select 1 from public.sc_items s where s.id_item = i.id and s.vigente)), 0) en_sc
      from public.necesidad_items i where i.id_necesidad = p_nm group by 1, 2
  ),
  ped as (
    select p.id_materia_prima mp, p.id_producto pr, p.descripcion d, p.unidades req
      from public.necesidades_pedido(v_pedido) p where v_pedido is not null
  ),
  oc as (
    select od.id_materia_prima mp, od.id_producto pr, sum(od.unidades) c
      from public.ordenes_compra o join public.oc_detalle od on od.id_oc = o.id
     where o.estado not in ('Anulada', 'Rechazada')
       and o.id in (select s.id_oc from public.solicitudes_cotizacion s where s.id_necesidad = p_nm and s.id_oc is not null)
     group by 1, 2
  ),
  claves as (select mp, pr from nec union select mp, pr from ped)
  select k.mp, k.pr, coalesce(nec.d, ped.d), nec.u,
         case when v_pedido is null then coalesce(nec.total, 0) else coalesce(ped.req, 0) end,
         coalesce(nec.en_sc, 0), coalesce(oc.c, 0)
    from claves k
    left join nec on nec.mp is not distinct from k.mp and nec.pr is not distinct from k.pr
    left join ped on ped.mp is not distinct from k.mp and ped.pr is not distinct from k.pr
    left join oc on oc.mp is not distinct from k.mp and oc.pr is not distinct from k.pr
   order by 3;
end $$;

revoke all on function public._item_separar(bigint, numeric) from public, anon, authenticated;
revoke all on function public.sc_editar_cantidades(bigint, jsonb), public.sc_dividir(bigint, jsonb), public.nm_cobertura(bigint) from public, anon;
grant execute on function public.sc_editar_cantidades(bigint, jsonb), public.sc_dividir(bigint, jsonb), public.nm_cobertura(bigint) to authenticated;
