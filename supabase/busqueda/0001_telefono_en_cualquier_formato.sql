-- Buscar por telefono sin importar como este escrito: se comparan solo digitos, con o sin 56/51.
create or replace function public.fono_coincide(p_guardado text, p_q text)
returns boolean language sql immutable set search_path to 'pg_catalog' as $$
  select coalesce(p_q ~ '^[0-9+() .-]+$'
     and length(regexp_replace(p_q, '\D', '', 'g')) >= 7
     and position(regexp_replace(regexp_replace(p_q, '\D', '', 'g'), '^(56|51)(?=\d{8})', '')
                  in regexp_replace(coalesce(p_guardado, ''), '\D', '', 'g')) > 0, false)
$$;

do $$
declare d text; n text;
begin
  foreach n in array array['lead_buscar_para_cotizacion', 'lead_duplicados'] loop
    select pg_get_functiondef(p.oid) into d from pg_proc p
     where p.proname = n and p.pronamespace = 'public'::regnamespace;
    if position('fono_coincide' in d) = 0 then
      if position('coalesce(l.telefonos::text, ''''))) > 0' in d) = 0 then raise exception 'No calza %', n; end if;
      execute replace(d, 'coalesce(l.telefonos::text, ''''))) > 0',
        'coalesce(l.telefonos::text, ''''))) > 0 or exists (select 1 from jsonb_array_elements(coalesce(l.telefonos, ''[]''::jsonb)) t where public.fono_coincide(t ->> ''phone'', v_q))'
        );
    end if;
  end loop;
  select pg_get_functiondef(p.oid) into d from pg_proc p
   where p.proname = 'cotizacion_buscar_para_lead' and p.pronamespace = 'public'::regnamespace;
  if position('fono_coincide' in d) = 0 then
    if position('coalesce(cl.razon_social, ''''))) > 0' in d) = 0 then raise exception 'No calza cotizacion_buscar_para_lead'; end if;
    execute replace(d, 'and position(v_q in lower(coalesce(c.num_cotizacion, '''') || '' '' || coalesce(cl.razon_social, ''''))) > 0',
      'and (position(v_q in lower(coalesce(c.num_cotizacion, '''') || '' '' || coalesce(cl.razon_social, ''''))) > 0 or public.fono_coincide(cl.telefono, v_q))');
  end if;
end $$;
