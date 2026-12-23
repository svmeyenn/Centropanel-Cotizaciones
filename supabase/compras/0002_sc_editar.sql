-- Editar de una vez una solicitud de cotizacion que aun no se envia: cabecera, cantidades, quitar y agregar.
-- Escrito para public; para sandbox se reemplaza "public." y el search_path por sandbox.
create or replace function public.sc_editar(p_sc bigint, p_fecha date, p_direccion text, p_notas text,
  p_cantidades jsonb default '[]'::jsonb, p_quitar bigint[] default null, p_agregar jsonb default '[]'::jsonb, p_maestra bigint[] default null)
returns void language plpgsql security definer set search_path to 'public', 'pg_catalog' as $$
declare s public.solicitudes_cotizacion; v_n int;
begin
  select * into s from public.solicitudes_cotizacion where id = p_sc for update;
  if not found then raise exception 'La solicitud no existe.'; end if;
  perform public.nm_cargar(s.id_necesidad, true);
  if s.estado not in ('Borrador', 'En cotizacion', 'Adjudicada') then
    raise exception 'Una solicitud % no se puede editar.', lower(s.estado); end if;
  if s.id_oc is not null then raise exception 'Ya tiene una orden de compra: no se puede editar.'; end if;
  if exists (select 1 from public.nm_envios e where e.id_sc = p_sc and e.tipo = 'SC' and e.reversado_en is null and e.anulado_en is null) then
    raise exception 'La solicitud ya se envio a un proveedor.'; end if;
  if s.estado = 'Adjudicada' then perform public.sc_revocar_adjudicacion(p_sc); end if;
  perform public.sc_actualizar_cabecera(p_sc, p_fecha, p_direccion, p_notas);
  if jsonb_array_length(coalesce(p_cantidades, '[]'::jsonb)) > 0 then perform public.sc_editar_cantidades(p_sc, p_cantidades); end if;
  if coalesce(array_length(p_quitar, 1), 0) > 0 then
    delete from public.sc_items where id_solicitud = p_sc and id_item = any (p_quitar);
    get diagnostics v_n = row_count;
    if v_n <> array_length(p_quitar, 1) then raise exception 'Hay un producto que no es de esta solicitud.'; end if;
  end if;
  if jsonb_array_length(coalesce(p_agregar, '[]'::jsonb)) > 0 then perform public.sc_agregar_items(p_sc, p_agregar, p_maestra); end if;
  if not exists (select 1 from public.sc_items where id_solicitud = p_sc and vigente) then
    raise exception 'La solicitud no puede quedar sin productos: anulela.'; end if;
  perform public.nm_recalcular(s.id_necesidad);
end $$;

revoke all on function public.sc_editar(bigint, date, text, text, jsonb, bigint[], jsonb, bigint[]) from public, anon;
grant execute on function public.sc_editar(bigint, date, text, text, jsonb, bigint[], jsonb, bigint[]) to authenticated;
