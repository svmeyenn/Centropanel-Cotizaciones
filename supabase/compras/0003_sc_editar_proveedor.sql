-- Productos y cantidades propios de UN proveedor, sin cambiar lo que reciben los demas.
-- Escrito para public; para sandbox se reemplaza "public." y el search_path por sandbox.
create table if not exists public.nm_cantidades (
  id_part bigint not null references public.nm_proveedores(id) on delete cascade,
  id_item bigint not null references public.necesidad_items(id) on delete cascade,
  cantidad numeric not null check (cantidad > 0),
  primary key (id_part, id_item)
);
alter table public.nm_cantidades enable row level security;
revoke all on public.nm_cantidades from public, anon, authenticated;
grant select on public.nm_cantidades to authenticated;
drop policy if exists nm_cantidades_select on public.nm_cantidades;
create policy nm_cantidades_select on public.nm_cantidades for select to authenticated
  using ((select public.nm_visible((select i.id_necesidad from public.necesidad_items i where i.id = nm_cantidades.id_item))));

create or replace function public.sc_editar_proveedor(p_sc bigint, p_part bigint,
  p_cantidades jsonb default '[]'::jsonb, p_quitar bigint[] default null, p_agregar jsonb default '[]'::jsonb)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare s public.solicitudes_cotizacion; v_orden int; r record; v_estado text;
begin
  select * into s from public.solicitudes_cotizacion where id = p_sc for update;
  if not found then raise exception 'La solicitud no existe.'; end if;
  perform public.nm_cargar(s.id_necesidad, true);
  select estado into v_estado from public.nm_proveedores where id = p_part and id_necesidad = s.id_necesidad;
  if v_estado is null then raise exception 'El proveedor no esta invitado.'; end if;
  if v_estado = 'Declino' then raise exception 'El proveedor declino.'; end if;
  if s.estado not in ('Borrador', 'En cotizacion', 'Adjudicada') then
    raise exception 'Una solicitud % no se puede editar.', lower(s.estado); end if;
  if s.id_oc is not null then raise exception 'Ya tiene una orden de compra: no se puede editar.'; end if;
  if exists (select 1 from public.nm_envios e where e.id_sc = p_sc and e.id_participante = p_part and e.tipo = 'SC' and e.reversado_en is null and e.anulado_en is null) then
    raise exception 'La solicitud ya se envio a este proveedor.'; end if;
  if s.estado = 'Adjudicada' then perform public.sc_revocar_adjudicacion(p_sc); end if;

  for r in select (x->>'id_item')::bigint id, (x->>'cantidad')::numeric cant from jsonb_array_elements(coalesce(p_cantidades, '[]'::jsonb)) x loop
    if r.cant is null or r.cant <= 0 then raise exception 'Cada producto necesita una cantidad mayor que cero.'; end if;
    if not exists (select 1 from public.sc_items where id_solicitud = p_sc and id_item = r.id and vigente) then
      raise exception 'Hay un producto que no es de esta solicitud.'; end if;
    if exists (select 1 from public.necesidad_items where id = r.id and cantidad = r.cant) then
      delete from public.nm_cantidades where id_part = p_part and id_item = r.id;
    else
      insert into public.nm_cantidades (id_part, id_item, cantidad) values (p_part, r.id, r.cant)
        on conflict (id_part, id_item) do update set cantidad = excluded.cantidad;
    end if;
  end loop;

  if coalesce(array_length(p_quitar, 1), 0) > 0 then
    if (select count(*) from public.sc_items where id_solicitud = p_sc and vigente and id_item = any (p_quitar)) <> array_length(p_quitar, 1) then
      raise exception 'Hay un producto que no es de esta solicitud.'; end if;
    perform public.nm_excluir(p_part, p_quitar, true);
    delete from public.nm_cantidades where id_part = p_part and id_item = any (p_quitar);
  end if;

  -- Lo nuevo entra a la solicitud solo para este proveedor: los demas quedan excluidos de esos productos.
  if jsonb_array_length(coalesce(p_agregar, '[]'::jsonb)) > 0 then
    select coalesce(max(orden), 0) into v_orden from public.necesidad_items where id_necesidad = s.id_necesidad;
    perform public.sc_agregar_items(p_sc, p_agregar, null);
    insert into public.nm_exclusiones (id_part, id_item, creado_por, incluir)
      select p.id, i.id, public.mi_id_vendedor(), false
        from public.nm_proveedores p join public.necesidad_items i on i.id_necesidad = p.id_necesidad
       where p.id_necesidad = s.id_necesidad and p.id <> p_part and i.orden > v_orden
      on conflict (id_part, id_item) do update set incluir = false;
    for r in select id from public.necesidad_items where id_necesidad = s.id_necesidad and orden > v_orden loop
      perform public.nm_agregar_a_maestra(p_part, r.id);
    end loop;
  end if;

  if not exists (select 1 from public.sc_items si where si.id_solicitud = p_sc and si.vigente
                  and not exists (select 1 from public.nm_exclusiones ex where ex.id_part = p_part and ex.id_item = si.id_item and not ex.incluir)) then
    raise exception 'El proveedor quedaria sin productos en esta solicitud.'; end if;
  perform public.nm_recalcular(s.id_necesidad);
end $$;
revoke all on function public.sc_editar_proveedor(bigint, bigint, jsonb, bigint[], jsonb) from public, anon;
grant execute on function public.sc_editar_proveedor(bigint, bigint, jsonb, bigint[], jsonb) to authenticated;

-- El detalle entrega las cantidades propias; al adjudicar, la solicitud toma las del ganador (y los demas conservan las suyas).
do $do$
declare d text; m text;
begin
  d := pg_get_functiondef('public.nm_detalle(bigint)'::regprocedure);
  if position('nm_cantidades' in d) = 0 then
    m := $m$'precios', (select$m$;
    if position(m in d) = 0 then raise exception 'nm_detalle cambio: revisar'; end if;
    execute replace(d, m, $n$'cantidades', (select coalesce(jsonb_agg(jsonb_build_object('p', c.id_part, 'i', c.id_item, 'q', c.cantidad)), '[]'::jsonb)
                from public.nm_cantidades c join public.nm_proveedores p on p.id = c.id_part where p.id_necesidad = p_nm),
    $n$ || m);
  end if;

  d := pg_get_functiondef('public.sc_adjudicar(bigint,bigint)'::regprocedure);
  if position('nm_cantidades' in d) = 0 then
    m := 'update public.solicitudes_cotizacion';
    if position(m in d) = 0 then raise exception 'sc_adjudicar cambio: revisar'; end if;
    execute replace(d, m, $n$if exists (select 1 from public.nm_cantidades c join public.sc_items si on si.id_item = c.id_item and si.vigente where si.id_solicitud = p_sc and c.id_part = p_part) then
    insert into public.nm_cantidades (id_part, id_item, cantidad)
      select o.id, i.id, i.cantidad
        from public.nm_cantidades c
        join public.sc_items si on si.id_item = c.id_item and si.vigente and si.id_solicitud = p_sc
        join public.necesidad_items i on i.id = c.id_item
        join public.nm_proveedores o on o.id_necesidad = s.id_necesidad and o.id <> p_part
       where c.id_part = p_part
      on conflict do nothing;
    perform public.sc_editar_cantidades(p_sc, (select jsonb_agg(jsonb_build_object('id_item', c.id_item, 'cantidad', c.cantidad))
      from public.nm_cantidades c join public.sc_items si on si.id_item = c.id_item and si.vigente and si.id_solicitud = p_sc where c.id_part = p_part));
    delete from public.nm_cantidades where id_part = p_part and id_item in (select id_item from public.sc_items where id_solicitud = p_sc);
  end if;
  $n$ || m);
  end if;

  -- Si un producto se reparte, manda el reparto explicito.
  if to_regprocedure('public._item_dividir(bigint,numeric[])') is not null then
    d := pg_get_functiondef('public._item_dividir(bigint,numeric[])'::regprocedure);
    if position('nm_cantidades' in d) = 0 then
      m := 'update public.necesidad_items set cantidad = p_cant[1] where id = p_item;';
      if position(m in d) = 0 then raise exception '_item_dividir cambio: revisar'; end if;
      execute replace(d, m, 'delete from public.nm_cantidades where id_item = p_item;
  ' || m);
    end if;
  end if;
end $do$;
