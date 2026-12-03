"use server";

import { codigoDeRol, ofrecidos } from "@/lib/catalogoEstados";
import { catalogoEstados } from "@/lib/leerCatalogoEstados";
import { createClient } from "@/lib/supabase/server";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { TipoDescuento } from "@/types/database";
import { anotarEstado, exigirMotivo, type ExtraEstado } from "@/lib/motivosEstado";

export interface ItemBorrador {
  id_producto: number | null;
  // Codigo del producto (PLU). Lo pone el catalogo; si la linea no viene de
  // el, queda vacio.
  sku?: string | null;
  descripcion: string;
  unidades: number;
  // Precio neto de la linea, ya con su descuento: es lo que suman los totales.
  valor_unitario: number;
  costo_unitario: number;
  // Descuento de la linea: el precio antes del descuento y el %. Sin descuento, precio_lista va vacio.
  precio_lista?: number | null;
  descuento_pct?: number;
}

export interface DatosCotizacion {
  id_cliente: number | null;
  id_vendedor: number | null;
  id_forma_pago: number | null;
  id_medio_pago: number | null;
  fecha: string;
  validez_dias: number;
  tiempo_entrega: string;
  // Comentario corto que distingue la cotizacion; va sobre el detalle en el documento.
  distintivo?: string;
  direccion_despacho: string;
  notas: string;
  descuento_tipo: TipoDescuento;
  descuento_pct: number;
  descuento_monto: number;
  descuento2_tipo: TipoDescuento;
  descuento2_pct: number;
  descuento2_monto: number;
  descuento3_tipo: TipoDescuento;
  descuento3_pct: number;
  descuento3_monto: number;
  items: ItemBorrador[];
  // Lead desde el que se creo; solo al nacer la cotizacion.
  id_lead?: number | null;
}

// Mismas exigencias que Validar() en modBorrador.bas: sin cliente, sin vendedor,
// sin items o sin direccion de despacho no se graba.
function validar(d: DatosCotizacion): string | null {
  if (!d.id_cliente) return "Elija el cliente.";
  if (!d.id_vendedor) return "Elija el ejecutivo.";
  if (!d.items.length) return "Agregue al menos un item.";
  if (!d.direccion_despacho.trim()) return "Indique la direccion de despacho.";
  if (!d.fecha) return "Indique la fecha.";
  return null;
}

// Una linea en cero solo se admite si el producto es de precio manual: mano de
// obra, flete o descuento se pactan en cada cotizacion. Un producto al que
// simplemente no se le ha cargado el precio no puede irse cotizado en cero.
// Se comprueba aqui ademas de en pantalla: la pantalla se puede saltar.
async function precioFaltante(
  supabase: Awaited<ReturnType<typeof createClient>>,
  d: DatosCotizacion
): Promise<string | null> {
  const enCero = d.items.filter((it) => !Number(it.valor_unitario));
  if (!enCero.length) return null;

  const ids = [
    ...new Set(enCero.map((it) => it.id_producto).filter((x): x is number => !!x)),
  ];
  const manual = new Set<number>();
  if (ids.length) {
    const { data } = await supabase
      .from("v_catalogo_venta")
      .select("id, precio_manual")
      .in("id", ids);
    for (const p of data ?? []) {
      if (p.precio_manual) manual.add(Number(p.id));
    }
  }

  const malo = enCero.find(
    (it) => it.id_producto == null || !manual.has(it.id_producto)
  );
  if (!malo) return null;
  return `"${malo.descripcion}" no tiene precio de venta. Cargueselo en el catalogo o escriba el valor unitario antes de grabar.`;
}

export async function crearCotizacion(d: DatosCotizacion) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite crear cotizaciones." };
  }
  const falta = validar(d);
  if (falta) return { error: falta };

  const supabase = await createClient();

  const sinPrecio = await precioFaltante(supabase, d);
  if (sinPrecio) return { error: sinPrecio };

  // El estado en que nace una cotizacion es el que tiene ese rol: lo normal,
  // "Emitida", salvo que se le haya cambiado el nombre.
  const emitida = codigoDeRol((await catalogoEstados()).cotizacion, "emitida") ?? "Emitida";

  // El folio lo asigna el trigger trg_asignar_folio con una secuencia: nunca se
  // calcula en el cliente, asi dos personas grabando a la vez no lo repiten.
  // Nace 'Emitida' porque en web no hay borrador en la base -- el borrador vive
  // en el navegador hasta que se pulsa Grabar, igual que la regla de Access.
  const { data: cot, error: e1 } = await supabase
    .from("cotizaciones")
    .insert({
      id_cliente: d.id_cliente,
      id_vendedor: d.id_vendedor,
      id_forma_pago: d.id_forma_pago,
      id_medio_pago: d.id_medio_pago,
      fecha: d.fecha,
      validez_dias: d.validez_dias,
      tiempo_entrega: d.tiempo_entrega,
      distintivo: (d.distintivo ?? "").trim().slice(0, 200) || null,
      direccion_despacho: d.direccion_despacho,
      notas: d.notas,
      estado: emitida,
      descuento_tipo: d.descuento_tipo,
      descuento_pct: d.descuento_pct,
      descuento_monto: d.descuento_monto,
      descuento2_tipo: d.descuento2_tipo,
      descuento2_pct: d.descuento2_pct,
      descuento2_monto: d.descuento2_monto,
      descuento3_tipo: d.descuento3_tipo,
      descuento3_pct: d.descuento3_pct,
      descuento3_monto: d.descuento3_monto,
    })
    .select("id, num_cotizacion")
    .single();

  if (e1 || !cot) return { error: e1?.message ?? "No se pudo grabar." };

  const detalle = d.items.map((it, i) => ({
    id_cotizacion: cot.id,
    orden: i + 1,
    id_producto: it.id_producto,
    sku: it.sku ?? null,
    descripcion: it.descripcion,
    unidades: it.unidades,
    valor_unitario: it.valor_unitario,
    costo_unitario: it.costo_unitario,
    precio_lista: it.descuento_pct ? (it.precio_lista ?? it.valor_unitario) : null,
    descuento_pct: it.descuento_pct ?? 0,
  }));

  const { error: e2 } = await supabase.from("cotizacion_detalle").insert(detalle);
  if (e2) {
    // Sin items la cotizacion no sirve y ya consumio un folio: se revierte a
    // mano porque PostgREST no da transacciones entre dos llamadas.
    await supabase.from("cotizaciones").delete().eq("id", cot.id);
    return { error: e2.message };
  }

  // La cotizacion queda ligada a ese lead, no a todos los del cliente. Si el
  // vinculo falla la cotizacion ya existe: se liga a mano desde la ficha del lead.
  if (d.id_lead) {
    const { error } = await supabase.rpc("cotizacion_vincular_lead", { p_cot: cot.id, p_lead: d.id_lead });
    if (error) console.error("No se pudo vincular la cotizacion al lead:", error.message);
    else revalidatePath(`/leads/${d.id_lead}`);
  }

  revalidatePath("/cotizaciones");
  redirect(`/cotizaciones/${cot.id}`);
}

export async function actualizarCotizacion(id: number, d: DatosCotizacion) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar cotizaciones." };
  }
  const falta = validar(d);
  if (falta) return { error: falta };

  const supabase = await createClient();

  const sinPrecio = await precioFaltante(supabase, d);
  if (sinPrecio) return { error: sinPrecio };

  const { error: e1 } = await supabase
    .from("cotizaciones")
    .update({
      id_cliente: d.id_cliente,
      id_vendedor: d.id_vendedor,
      id_forma_pago: d.id_forma_pago,
      id_medio_pago: d.id_medio_pago,
      fecha: d.fecha,
      validez_dias: d.validez_dias,
      tiempo_entrega: d.tiempo_entrega,
      distintivo: (d.distintivo ?? "").trim().slice(0, 200) || null,
      direccion_despacho: d.direccion_despacho,
      notas: d.notas,
      descuento_tipo: d.descuento_tipo,
      descuento_pct: d.descuento_pct,
      descuento_monto: d.descuento_monto,
      descuento2_tipo: d.descuento2_tipo,
      descuento2_pct: d.descuento2_pct,
      descuento2_monto: d.descuento2_monto,
      descuento3_tipo: d.descuento3_tipo,
      descuento3_pct: d.descuento3_pct,
      descuento3_monto: d.descuento3_monto,
    })
    .eq("id", id);

  if (e1) return { error: e1.message };

  // El detalle se reemplaza completo, como hacia BorradorGrabar en Access.
  const { error: eDel } = await supabase
    .from("cotizacion_detalle")
    .delete()
    .eq("id_cotizacion", id);
  if (eDel) return { error: eDel.message };

  const detalle = d.items.map((it, i) => ({
    id_cotizacion: id,
    orden: i + 1,
    id_producto: it.id_producto,
    sku: it.sku ?? null,
    descripcion: it.descripcion,
    unidades: it.unidades,
    valor_unitario: it.valor_unitario,
    costo_unitario: it.costo_unitario,
    precio_lista: it.descuento_pct ? (it.precio_lista ?? it.valor_unitario) : null,
    descuento_pct: it.descuento_pct ?? 0,
  }));
  const { error: e2 } = await supabase.from("cotizacion_detalle").insert(detalle);
  if (e2) return { error: e2.message };

  revalidatePath(`/cotizaciones/${id}`);
  revalidatePath("/cotizaciones");
  return { ok: true };
}

// Estados: Emitida -> Enviada al mandar por correo/WhatsApp. Aceptada y
// Rechazada son manuales y no se pisan solas (misma regla que en Access).
export async function cambiarEstado(id: number, estado: string, extra?: ExtraEstado) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar cotizaciones." };
  }
  // Solo se puede pasar a un estado que se ofrece: uno desactivado no.
  const cat = await catalogoEstados();
  if (!ofrecidos(cat.cotizacion).some((x) => x.codigo === estado)) {
    return { error: "Ese estado no es valido." };
  }
  const supabase = await createClient();
  const falta = await exigirMotivo(supabase, "cotizacion", estado, extra);
  if (falta) return { error: falta };
  const { error } = await supabase
    .from("cotizaciones")
    .update({ estado })
    .eq("id", id);
  if (error) return { error: error.message };
  const sinAnotar = await anotarEstado(supabase, "cotizacion", id, estado, extra);
  if (sinAnotar) return { error: `El estado cambio, pero no se pudo guardar el motivo: ${sinAnotar}` };
  revalidatePath(`/cotizaciones/${id}`);
  revalidatePath("/cotizaciones");
  return { ok: true };
}

// Repetir una venta era volver a armarla linea por linea. Duplicar copia
// cliente, condiciones e items con sus cantidades, pero refresca el precio
// desde el catalogo: lo que se repite es lo que se vende, no lo que valia.
export async function duplicarCotizacion(id: number) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite crear cotizaciones." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicar_cotizacion", {
    p_cotizacion: id,
  });
  if (error) return { error: error.message };

  // La copia hereda el lead de la original.
  const { data: vinculo } = await supabase
    .from("v_cotizacion_lead")
    .select("id_clientify")
    .eq("id_cotizacion", id)
    .maybeSingle();
  if (vinculo) {
    const { error: e } = await supabase.rpc("cotizacion_vincular_lead", {
      p_cot: Number(data),
      p_lead: vinculo.id_clientify,
    });
    if (e) console.error("No se pudo vincular la copia al lead:", e.message);
  }

  revalidatePath("/cotizaciones");
  return { ok: true, id: Number(data) };
}

// Borrar una cotizacion emitida: para la que se cargo por error o quedo
// duplicada. La base la niega si ya genero un pedido, y el detalle se va con
// ella. No hay papelera: lo borrado no vuelve.
export async function eliminarCotizacion(id: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo el administrador puede eliminar cotizaciones." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("eliminar_cotizacion", { p_id: id });
  if (error) return { error: error.message };

  const r = (data ?? {}) as { en_uso?: boolean; pedido?: string; num?: string };
  if (r.en_uso) {
    return {
      error: `No se puede eliminar: ya genero el pedido ${r.pedido}. Elimine primero el pedido.`,
    };
  }

  revalidatePath("/cotizaciones");
  return { ok: true, num: r.num ?? "" };
}
