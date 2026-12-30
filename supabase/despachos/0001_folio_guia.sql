-- Folio propio de la guia de despacho (G00001...). Un correlativo por ambiente,
-- comun a Chile y Peru. Se usa un contador y no una secuencia: un registro que
-- falla no deja hueco, y anular un despacho no vuelve a usar su folio.
-- Aplicada en sandbox y en public (30-12-2026). Para public, cambiar 'sandbox' por 'public' en s.
do $mig$
declare
  s text := 'sandbox';
begin
    execute replace($sql$
      create table if not exists #.guia_folio (ultimo bigint not null);
      alter table #.guia_folio enable row level security;
      revoke all on #.guia_folio from public, anon, authenticated;
      insert into #.guia_folio (ultimo) select 0 where not exists (select 1 from #.guia_folio);

      alter table #.pedido_despachos add column if not exists folio bigint;

      -- Los despachos ya registrados reciben folio en el orden en que se ingresaron.
      with n as (
        select id, (select ultimo from #.guia_folio) + row_number() over (order by creado, id) as folio
          from #.pedido_despachos where folio is null
      )
      update #.pedido_despachos d set folio = n.folio from n where n.id = d.id;
      update #.guia_folio set ultimo = greatest(ultimo, (select coalesce(max(folio), 0) from #.pedido_despachos));

      create or replace function #.siguiente_folio_guia() returns bigint
      language sql security definer set search_path = #, pg_catalog
      as 'update #.guia_folio set ultimo = ultimo + 1 returning ultimo';
      revoke execute on function #.siguiente_folio_guia() from public, anon, authenticated;

      alter table #.pedido_despachos alter column folio set default #.siguiente_folio_guia();
      alter table #.pedido_despachos alter column folio set not null;
      create unique index if not exists pedido_despachos_folio_idx on #.pedido_despachos (folio);
    $sql$, '#', s);
end $mig$;
