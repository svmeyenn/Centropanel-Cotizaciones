import { leerMedidas } from "@/lib/medidas";
import { createClient } from "@/lib/supabase/server";
import { leerParametros, type Parametros } from "@/lib/parametros";
import type { GuiaDoc } from "@/lib/pdf/GuiaDespachoPdf";

// Datos de la guia de un despacho, con la sesion de quien la pide.
export async function leerGuiaDoc(idPedido: number, idDespacho: number): Promise<{
  d: GuiaDoc;
  p: Parametros;
} | null> {
  const supabase = await createClient();

  const [{ data: ped }, { data: desp }, { data: items }] = await Promise.all([
    supabase
      .from("pedidos")
      .select(
        "num_pedido, id_pais, direccion_despacho, modalidad_despacho, id_transportista, clientes:entidades!pedidos_entidad_fk(razon_social, rut, contacto, email, telefono), vendedores(nombre, cargo, email, telefono)"
      )
      .eq("id", idPedido)
      .single(),
    // Todos los del pedido, en orden: lo pendiente es a la fecha de esta guia.
    supabase
      .from("pedido_despachos")
      .select("id, fecha, guia, notas, pedido_despacho_detalle(id_detalle, cantidad)")
      .eq("id_pedido", idPedido)
      .order("fecha")
      .order("id"),
    supabase.from("pedido_detalle").select("id, id_producto, sku, descripcion, unidades").eq("id_pedido", idPedido).order("orden"),
  ]);

  const posicion = (desp ?? []).findIndex((x) => Number(x.id) === idDespacho);
  if (!ped || posicion < 0) return null;
  const este = (desp ?? [])[posicion];

  const cantidades = (x: unknown) => (x ?? []) as { id_detalle: number; cantidad: number }[];
  const sale = new Map(cantidades(este.pedido_despacho_detalle).map((l) => [Number(l.id_detalle), Number(l.cantidad)]));
  const acumulado = new Map<number, number>();
  for (const x of (desp ?? []).slice(0, posicion + 1)) {
    for (const l of cantidades(x.pedido_despacho_detalle)) {
      acumulado.set(Number(l.id_detalle), (acumulado.get(Number(l.id_detalle)) ?? 0) + Number(l.cantidad));
    }
  }

  const lineas = (items ?? []).filter((it) => sale.has(Number(it.id)));
  const [med, p, { data: tra }] = await Promise.all([
    leerMedidas(supabase, lineas.map((it) => it.id_producto as number | null)),
    leerParametros(Number(ped.id_pais)),
    ped.id_transportista == null
      ? Promise.resolve({ data: null })
      : supabase.from("entidades").select("razon_social").eq("id_entidad", ped.id_transportista).maybeSingle(),
  ]);

  type Rel = Record<string, string | null>;
  const uno = (x: unknown): Rel | null =>
    Array.isArray(x) ? ((x[0] as Rel) ?? null) : ((x as Rel) ?? null);

  const d: GuiaDoc = {
    // Sin numero de guia anotado, se identifica por pedido y tanda.
    numero: (este.guia as string | null)?.trim() || `${ped.num_pedido}-D${posicion + 1}`,
    num_pedido: ped.num_pedido as string,
    fecha: (este.fecha as string).slice(0, 10),
    cliente: uno(ped.clientes),
    vendedor: uno(ped.vendedores),
    direccion_despacho: ped.direccion_despacho as string | null,
    modalidad: ped.modalidad_despacho as string | null,
    transportista: (tra?.razon_social as string | undefined) ?? null,
    notas: este.notas as string | null,
    items: lineas.map((it) => ({
      sku: (it.sku as string | null) ?? null,
      descripcion: it.descripcion as string,
      largo_max: med[Number(it.id_producto)]?.largo ?? null,
      ancho_max: med[Number(it.id_producto)]?.ancho ?? null,
      pedidas: Number(it.unidades),
      despachadas: sale.get(Number(it.id)) ?? 0,
      pendientes: Math.max(Number(it.unidades) - (acumulado.get(Number(it.id)) ?? 0), 0),
    })),
  };

  return { d, p };
}
