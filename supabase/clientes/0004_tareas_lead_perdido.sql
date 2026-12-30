-- Regla: al perderse un lead sus compromisos abiertos se cierran, pero siempre
-- preguntando antes. La base no los cierra sola: la app pregunta y llama.
-- Para sandbox: ejecutar reemplazando 'public' por 'sandbox'.

-- Cuantos compromisos abiertos tienen esos leads (de la ficha y de sus cotizaciones).
create or replace function public.leads_tareas_abiertas(p_ids bigint[])
returns bigint
language sql stable security definer set search_path to 'public', 'pg_catalog'
as $$
  select
    (select count(*) from public.lead_actividad a
      where a.id_clientify = any (p_ids) and public.lead_visible(a.id_clientify)
        and a.proxima_accion is not null and a.ejecutada_en is null
        and a.revocada_en is null and a.caducada_en is null)
  + (select count(*) from public.cotizacion_actividad a
       join public.v_cotizacion_lead x on x.id_cotizacion = a.id_cotizacion
      where x.id_clientify = any (p_ids) and public.lead_visible(x.id_clientify)
        and a.proxima_accion is not null and a.ejecutada_en is null and a.caducada_en is null);
$$;

-- Los cierra. Solo toca leads que ya estan en un estado perdido.
create or replace function public.leads_cerrar_tareas(p_ids bigint[])
returns bigint
language plpgsql security definer set search_path to 'public', 'pg_catalog'
as $$
declare
  yo bigint := public.mi_id_vendedor();
  ids bigint[]; n bigint; m bigint;
begin
  if not public.puede_editar() then
    raise exception 'Su perfil no permite cerrar compromisos.' using errcode = 'insufficient_privilege';
  end if;
  select array_agg(l.id_clientify) into ids
    from public.v_leads l join public.estados_lead e on e.codigo = l.estado_efectivo
   where l.id_clientify = any (p_ids) and 'perdido' = any (e.marcas) and public.lead_visible(l.id_clientify);

  update public.lead_actividad
     set revocada_en = now(), id_revocador = yo, motivo_revoca = 'Lead perdido'
   where id_clientify = any (ids) and proxima_accion is not null and ejecutada_en is null
     and revocada_en is null and caducada_en is null;
  get diagnostics n = row_count;

  update public.cotizacion_actividad a
     set caducada_en = now(), id_caducador = yo, motivo_caduca = 'Lead perdido'
    from public.v_cotizacion_lead x
   where x.id_cotizacion = a.id_cotizacion and x.id_clientify = any (ids)
     and a.proxima_accion is not null and a.ejecutada_en is null and a.caducada_en is null;
  get diagnostics m = row_count;
  return n + m;
end;
$$;

revoke all on function public.leads_tareas_abiertas(bigint[]) from public, anon;
revoke all on function public.leads_cerrar_tareas(bigint[]) from public, anon;
grant execute on function public.leads_tareas_abiertas(bigint[]) to authenticated;
grant execute on function public.leads_cerrar_tareas(bigint[]) to authenticated;
