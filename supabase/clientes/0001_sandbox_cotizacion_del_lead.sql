-- Solo sandbox: le faltaba v008.080 (la cotizacion es del lead, no del cliente).
-- Copia de public las definiciones que ya estan en produccion.
alter table sandbox.cotizacion_lead_manual add column if not exists origen text not null default 'manual';

-- Lo que hasta ahora se deducia por la ficha queda fijado, como hizo la migracion 080.
insert into sandbox.cotizacion_lead_manual (id_cotizacion, id_clientify, id_vendedor, origen)
select v.id_cotizacion, v.id_clientify, c.id_vendedor, 'migracion_080'
  from sandbox.v_cotizacion_lead v
  join sandbox.cotizaciones c on c.id = v.id_cotizacion
 where not exists (select 1 from sandbox.cotizacion_lead_manual m where m.id_cotizacion = v.id_cotizacion)
   and not exists (select 1 from sandbox.clientify_oportunidades o
                    where o.id_contacto is not null and c.num_cotizacion = any (o.cotizaciones));

do $$
declare f text; d text;
begin
  foreach f in array array['clientify_cotizaciones_de', 'leads_n_cotizaciones', 'cotizacion_vincular_lead', 'duplicar_cotizacion'] loop
    select pg_get_functiondef(oid) into d from pg_proc where pronamespace = 'public'::regnamespace and proname = f;
    d := replace(replace(d, 'public.', 'sandbox.'), 'SET search_path TO ''public''', 'SET search_path TO ''sandbox''');
    execute d;
  end loop;
end $$;

create or replace view sandbox.v_cotizacion_lead as
 select distinct on (c.id) c.id as id_cotizacion, l.id_clientify
   from sandbox.cotizaciones c
   join lateral (
     select m.id_clientify, 0 as prioridad from sandbox.cotizacion_lead_manual m where m.id_cotizacion = c.id
     union all
     select o.id_contacto, 1 from sandbox.clientify_oportunidades o
      where o.id_contacto is not null and c.num_cotizacion = any (o.cotizaciones)
   ) l on true
  order by c.id, l.prioridad, l.id_clientify;
