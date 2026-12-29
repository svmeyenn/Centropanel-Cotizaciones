-- Facturar uno o varios despachos de un pedido. El documento lo sigue emitiendo el sistema de
-- facturacion electronica; aqui se calcula el monto, se registra el numero y los despachos quedan
-- ligados a el. Anular el documento los libera (on delete set null).
-- Aplicada en sandbox y en public (29-12-2026). Para public, cambiar 'sandbox' por 'public' en s.
do $mig$
declare
  s text := 'sandbox';
begin
  execute replace($q$
    alter table #.pedido_despachos
      add column if not exists id_factura bigint references #.facturas (id) on delete set null;
    create index if not exists pedido_despachos_factura_idx on #.pedido_despachos (id_factura);
  $q$, '#', s);

  -- Lo que corresponde facturar por los despachos elegidos. Se reparte lo que falta por facturar
  -- segun el valor de lo que sale: asi un anticipo ya facturado se descuenta en proporcion y el
  -- ultimo despacho se lleva el redondeo.
  execute replace($q$
    create or replace function #.cuenta_despachos(p_pedido bigint, p_despachos bigint[])
    returns jsonb language plpgsql stable security definer set search_path to '#', 'public' as $f$
    declare
      cta record; v_pais bigint; v_dec int; v_tasa numeric;
      v_todo numeric; v_sel numeric; v_facturado_antes numeric;
      v_total numeric; v_neto numeric; v_neto_pedido numeric;
      v_lineas jsonb; v_suma numeric; v_anticipo numeric; v_n int;
    begin
      if not ve_pedido(p_pedido) then raise exception 'El pedido no existe.'; end if;
      select count(*) into v_n from (select distinct unnest(p_despachos)) x;
      if coalesce(v_n, 0) = 0 then raise exception 'Elija al menos un despacho.'; end if;
      if (select count(*) from pedido_despachos where id = any(p_despachos) and id_pedido = p_pedido) <> v_n then
        raise exception 'Hay un despacho que no es de este pedido.'; end if;
      if exists (select 1 from pedido_despachos where id = any(p_despachos) and id_factura is not null) then
        raise exception 'Hay un despacho que ya esta facturado.'; end if;

      select * into cta from v_pedido_cuenta where id = p_pedido;
      select id_pais into v_pais from pedidos where id = p_pedido;
      v_dec := decimales_pais(v_pais);
      v_tasa := coalesce(p_num('IVA', v_pais), 0)::numeric;

      -- Valor de cada linea con el descuento de su grupo, con la misma regla de base_descuento_pedido.
      with linea as (
        select d.id, d.sku, d.descripcion, d.orden, d.unidades, d.unidades * d.valor_unitario as bruto,
               coalesce(pr.grupo_descuento, fa.grupo, 'Productos') as grupo
          from pedido_detalle d
          left join productos pr on pr.id = d.id_producto
          left join familias fa on fa.id_pais = pr.id_pais and fa.nombre = pr.familia
         where d.id_pedido = p_pedido
      ), neta as (
        select l.*,
               case when l.unidades = 0 then 0 else
                 (l.bruto - case l.grupo
                    when 'Productos' then coalesce(cta.descuento_monto, 0) * l.bruto / nullif(cta.base_productos, 0)
                    when 'Flete' then coalesce(cta.descuento2_monto, 0) * l.bruto / nullif(cta.base_flete, 0)
                    when 'Instalaciones' then coalesce(cta.descuento3_monto, 0) * l.bruto / nullif(cta.base_instalaciones, 0)
                    else 0 end) / l.unidades
               end as unitario
          from linea l
      ), sale as (
        select x.id_detalle,
               sum(x.cantidad) filter (where h.id = any(p_despachos)) as cantidad,
               sum(x.cantidad) filter (where h.id_factura is not null) as ya
          from pedido_despachos h join pedido_despacho_detalle x on x.id_despacho = h.id
         where h.id_pedido = p_pedido
         group by x.id_detalle
      )
      select coalesce(sum(n.unitario * n.unidades), 0),
             coalesce(sum(n.unitario * s.cantidad), 0),
             coalesce(sum(n.unitario * s.ya), 0)
        into v_todo, v_sel, v_facturado_antes
        from neta n left join sale s on s.id_detalle = n.id;

      if v_sel <= 0 then raise exception 'Los despachos elegidos no tienen valor que facturar.'; end if;
      if cta.por_facturar <= 0 then raise exception 'El pedido ya esta facturado por completo.'; end if;

      v_total := round(least(cta.por_facturar,
                   cta.por_facturar * v_sel / greatest(v_todo - v_facturado_antes, v_sel)), v_dec);
      v_neto := round(v_total / (1 + v_tasa), v_dec);
      -- Neto del pedido completo: reparte en las lineas tambien la comision, si la hay.
      v_neto_pedido := cta.total / (1 + v_tasa);

      with linea as (
        select d.id, d.sku, d.descripcion, d.orden,
               d.unidades * d.valor_unitario as bruto, d.unidades,
               coalesce(pr.grupo_descuento, fa.grupo, 'Productos') as grupo
          from pedido_detalle d
          left join productos pr on pr.id = d.id_producto
          left join familias fa on fa.id_pais = pr.id_pais and fa.nombre = pr.familia
         where d.id_pedido = p_pedido
      ), sale as (
        select x.id_detalle, sum(x.cantidad) as cantidad
          from pedido_despacho_detalle x where x.id_despacho = any(p_despachos)
         group by x.id_detalle
      ), valor as (
        select l.id, l.sku, l.descripcion, l.orden, s.cantidad,
               round(v_neto_pedido / v_todo * s.cantidad *
                 case when l.unidades = 0 then 0 else
                   (l.bruto - case l.grupo
                      when 'Productos' then coalesce(cta.descuento_monto, 0) * l.bruto / nullif(cta.base_productos, 0)
                      when 'Flete' then coalesce(cta.descuento2_monto, 0) * l.bruto / nullif(cta.base_flete, 0)
                      when 'Instalaciones' then coalesce(cta.descuento3_monto, 0) * l.bruto / nullif(cta.base_instalaciones, 0)
                      else 0 end) / l.unidades
                 end, v_dec) as neto
          from linea l join sale s on s.id_detalle = l.id
      )
      select jsonb_agg(jsonb_build_object('sku', sku, 'descripcion', descripcion, 'cantidad', cantidad, 'neto', neto)
                       order by orden, id),
             sum(neto)
        into v_lineas, v_suma
        from valor;

      v_anticipo := v_suma - v_neto;
      -- Unos pocos pesos o centimos son redondeo, no anticipo: van en la ultima linea.
      if abs(v_anticipo) <= jsonb_array_length(v_lineas) * power(10::numeric, -v_dec) then
        v_lineas := jsonb_set(v_lineas, array[(jsonb_array_length(v_lineas) - 1)::text, 'neto'],
                      to_jsonb((v_lineas -> -1 ->> 'neto')::numeric - v_anticipo));
        v_anticipo := 0;
      end if;

      return jsonb_build_object('total', v_total, 'neto', v_neto, 'iva', v_total - v_neto,
                                'anticipo', v_anticipo, 'lineas', v_lineas);
    end $f$;

    create or replace function #.facturar_despachos(
      p_pedido bigint, p_despachos bigint[], p_numero text, p_fecha date,
      p_tipo text default 'Factura', p_entrega date default null)
    returns bigint language plpgsql security definer set search_path to '#', 'public' as $f$
    declare v_monto numeric; v_id bigint;
    begin
      if mi_id_vendedor() is null then raise exception 'Sin sesion.' using errcode = '42501'; end if;
      if not puede_crear() then raise exception 'Su perfil no permite facturar.' using errcode = '42501'; end if;
      if p_tipo not in ('Factura', 'Boleta') then raise exception 'Un despacho se factura con factura o boleta.'; end if;
      perform 1 from pedidos where id = p_pedido and estado <> 'Anulado' for update;
      if not found then raise exception 'El pedido no existe o esta anulado.'; end if;
      v_monto := (cuenta_despachos(p_pedido, p_despachos) ->> 'total')::numeric;
      v_id := facturar_pedido(p_pedido, p_numero, p_fecha, mi_id_vendedor(), v_monto, p_tipo, p_entrega);
      update pedido_despachos set id_factura = v_id where id = any(p_despachos);
      return v_id;
    end $f$;

    create or replace function #.pedido_anular_despacho(p_despacho bigint)
    returns void language plpgsql security definer set search_path to '#', 'pg_catalog' as $f$
    declare d #.pedido_despachos;
    begin
      select * into d from #.pedido_despachos where id = p_despacho;
      if not found or not #.ve_pedido(d.id_pedido) then raise exception 'El despacho no existe.'; end if;
      if not (#.es_admin() or d.id_vendedor = #.mi_id_vendedor()) then
        raise exception 'Solo quien lo registro o un administrador puede anular el despacho.' using errcode = '42501'; end if;
      perform 1 from #.pedidos where id = d.id_pedido for update;
      if exists (select 1 from #.pedido_despachos where id = p_despacho and id_factura is not null) then
        raise exception 'El despacho esta facturado: anule antes la factura.'; end if;
      delete from #.pedido_despachos where id = p_despacho;
      perform #._pedido_sincronizar_despacho(d.id_pedido);
    end $f$;

    revoke all on function #.cuenta_despachos(bigint, bigint[]) from public, anon;
    revoke all on function #.facturar_despachos(bigint, bigint[], text, date, text, date) from public, anon;
    grant execute on function #.cuenta_despachos(bigint, bigint[]) to authenticated;
    grant execute on function #.facturar_despachos(bigint, bigint[], text, date, text, date) to authenticated;
  $q$, '#', s);
end $mig$;
