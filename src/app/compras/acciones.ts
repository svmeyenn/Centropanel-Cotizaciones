"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requerirVendedor } from "@/lib/sesion";
import { BUCKET_OC, nombreSeguro } from "@/lib/finanzas/almacen";
import type { ItemBuscado } from "@/app/necesidades/acciones";
import { reversarEgreso, borrarEgreso } from "@/app/egresos/acciones";

function refrescar(id?: number) {
  revalidatePath("/compras");
  if (id) revalidatePath(`/compras/${id}`);
}

export async function crearOC(d: {
  id_proyecto: number;
  id_partida: number | null;
  id_proveedor: number | null;
  id_solicitud: number | null;
}) {
  await requerirVendedor();
  const supabase = await createClient();
  if (d.id_solicitud) {
    const { data, error } = await supabase.rpc("oc_desde_solicitud", {
      p_solicitud: d.id_solicitud,
      p_proyecto: d.id_proyecto,
      p_partida: d.id_partida,
    });
    if (error) return { error: error.message };
    refrescar();
    return { ok: true, id: Number(data) };
  }
  if (!d.id_proveedor) return { error: "Elija el proveedor." };
  const { data: py } = await supabase
    .from("proyectos")
    .select("id_pais, paises(moneda_base)")
    .eq("id_proyecto", d.id_proyecto)
    .single();
  if (!py) return { error: "El proyecto no existe." };
  const pais = (Array.isArray(py.paises) ? py.paises[0] : py.paises) as { moneda_base: string } | null;
  const { data, error } = await supabase
    .from("ordenes_compra")
    .insert({
      id_pais: py.id_pais,
      id_proyecto: d.id_proyecto,
      id_partida: d.id_partida,
      id_proveedor: d.id_proveedor,
      moneda: pais?.moneda_base ?? "CLP",
    })
    .select("id")
    .single();
  if (error) return { error: error.message };
  refrescar();
  return { ok: true, id: Number(data.id) };
}

export async function guardarCabeceraOC(
  id: number,
  d: {
    id_partida: number | null;
    fecha_entrega: string;
    direccion_entrega: string;
    contacto_entrega: string;
    telefono_entrega: string;
    email_entrega: string;
    modalidad_entrega: "Despacho" | "Retiro";
    condiciones_pago: string;
    // Porcentaje de la orden que se paga por adelantado al aprobarla.
    anticipo_pct: number;
    anticipo_monto: number;
    notas: string;
    descuento_tipo: "pct" | "monto";
    descuento_valor: number;
  }
) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase
    .from("ordenes_compra")
    .update({
      id_partida: d.id_partida,
      fecha_entrega: d.fecha_entrega || null,
      direccion_entrega: d.direccion_entrega.trim() || null,
      contacto_entrega: d.contacto_entrega.trim() || null,
      telefono_entrega: d.telefono_entrega.trim() || null,
      email_entrega: d.email_entrega.trim() || null,
      modalidad_entrega: d.modalidad_entrega,
      condiciones_pago: d.condiciones_pago.trim() || null,
      anticipo_pct: Number(d.anticipo_monto) > 0 ? 0 : Math.min(100, Math.max(0, Number(d.anticipo_pct) || 0)),
      anticipo_monto: Number(d.anticipo_monto) > 0 ? Number(d.anticipo_monto) : null,
      descuento_tipo: d.descuento_tipo,
      descuento_valor: Math.max(0, Number(d.descuento_valor) || 0),
      notas: d.notas.trim() || null,
    })
    .eq("id", id);
  if (error) return { error: error.message };
  refrescar(id);
  return { ok: true };
}

export async function guardarLineaOC(
  idOc: number,
  idLinea: number | null,
  d: { descripcion: string; unidades: number; costo_unitario: number }
) {
  await requerirVendedor();
  if (!d.descripcion.trim()) return { error: "Indique la descripcion." };
  if (!(d.unidades > 0)) return { error: "Las unidades deben ser mayores que cero." };
  if (!(d.costo_unitario >= 0)) return { error: "El costo no puede ser negativo." };
  const supabase = await createClient();
  const fila = { descripcion: d.descripcion.trim(), unidades: d.unidades, costo_unitario: d.costo_unitario };
  if (idLinea) {
    const { error } = await supabase.from("oc_detalle").update(fila).eq("id", idLinea);
    if (error) return { error: error.message };
  } else {
    const { count } = await supabase
      .from("oc_detalle")
      .select("id", { count: "exact", head: true })
      .eq("id_oc", idOc);
    const { error } = await supabase.from("oc_detalle").insert({ ...fila, id_oc: idOc, orden: (count ?? 0) + 1 });
    if (error) return { error: error.message };
  }
  refrescar(idOc);
  return { ok: true };
}

// Agrega a la orden una materia prima o producto de la maestra; si el proveedor no lo tiene asignado, lo deja
// en su maestra (costo cero, inactivo). Sin costo, usa el que el proveedor ya tiene.
export async function agregarItemOC(
  idOc: number,
  item: { tipo: "materia_prima" | "producto"; id: number },
  d: { unidades: number; costo_unitario: number | null }
) {
  await requerirVendedor();
  if (!(d.unidades > 0)) return { error: "Las unidades deben ser mayores que cero." };
  if (d.costo_unitario != null && !(d.costo_unitario >= 0)) return { error: "El costo no puede ser negativo." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("oc_agregar_item", {
    p_oc: idOc,
    p_mp: item.tipo === "materia_prima" ? item.id : null,
    p_prod: item.tipo === "producto" ? item.id : null,
    p_unidades: d.unidades,
    p_costo: d.costo_unitario,
  });
  if (error) return { error: error.message };
  refrescar(idOc);
  revalidatePath("/proveedores");
  return { ok: true };
}

export type ItemOC = ItemBuscado & { costo: number; en_maestra: boolean; costo_ref: number };

// Busca en la maestra del mercado de la orden; trae primero lo que el proveedor ya tiene, con su costo.
export async function buscarItemsOC(idOc: number, q: string): Promise<ItemOC[]> {
  await requerirVendedor();
  if (q.trim().length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc("oc_buscar_items", { p_oc: idOc, p_q: q, p_limite: 25 });
  return ((data ?? []) as ItemOC[]).map((x) => ({ ...x, id: Number(x.id), costo: Number(x.costo ?? 0), costo_ref: Number(x.costo_ref ?? 0) }));
}

// Costo para la linea: el del proveedor de la orden y, si no lo tiene, el de la maestra del item (0 si no hay).
export async function costoItemOC(idOc: number, item: { tipo: "materia_prima" | "producto"; id: number }): Promise<{ costo: number; error?: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("oc_costo_item", {
    p_oc: idOc,
    p_mp: item.tipo === "materia_prima" ? item.id : null,
    p_prod: item.tipo === "producto" ? item.id : null,
  });
  if (error) return { costo: 0, error: error.message };
  return { costo: Number(data ?? 0) };
}

// Deja las lineas elegidas en la maestra del proveedor de la orden, con costo cero.
export async function asignarMaestraOC(idOc: number, lineas: number[]) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase.rpc("oc_asignar_maestra", { p_oc: idOc, p_lineas: lineas });
  if (error) return { error: error.message };
  refrescar(idOc);
  revalidatePath("/proveedores");
  return { ok: true };
}

export async function borrarLineaOC(idOc: number, idLinea: number) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase.from("oc_detalle").delete().eq("id", idLinea);
  if (error) return { error: error.message };
  refrescar(idOc);
  return { ok: true };
}

async function llamar(fn: string, args: Record<string, unknown>, idOc: number) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase.rpc(fn, args);
  if (error) return { error: error.message };
  refrescar(idOc);
  return { ok: true };
}

export async function enviarAprobacion(id: number) {
  return llamar("oc_enviar_aprobacion", { p_oc: id }, id);
}
export async function aprobarOC(id: number) {
  return llamar("oc_aprobar", { p_oc: id }, id);
}
export async function reversarAprobacionOC(id: number, motivo: string) {
  return llamar("oc_reversar_aprobacion", { p_oc: id, p_motivo: motivo }, id);
}
export async function rechazarOC(id: number, motivo: string) {
  return llamar("oc_rechazar", { p_oc: id, p_motivo: motivo }, id);
}
export async function marcarEnviadaOC(id: number) {
  return llamar("oc_marcar_enviada", { p_oc: id }, id);
}
export async function anularOC(id: number) {
  return llamar("oc_anular", { p_oc: id }, id);
}
// Anula la orden con todo lo que salio de ella (egresos pendientes, recepciones, envio). Solo Administrador.
export async function anularCascadaOC(id: number, motivo: string) {
  const r = await llamar("oc_anular_cascada", { p_oc: id, p_motivo: motivo }, id);
  if (r.ok) revalidatePath("/necesidades");
  return r;
}
export async function reversarFacturaOC(id: number, motivo: string) {
  return llamar("oc_reversar_factura", { p_oc: id, p_motivo: motivo }, id);
}
export async function reversarRecepcionesOC(id: number, motivo: string) {
  return llamar("oc_reversar_recepciones", { p_oc: id, p_motivo: motivo }, id);
}
export async function recibirOC(id: number, lineas: { id_detalle: number; cantidad: number }[], guia: string, fecha: string, notas: string) {
  return llamar("oc_recibir", { p_oc: id, p_lineas: lineas, p_guia: guia, p_fecha: fecha || null, p_notas: notas }, id);
}
export async function facturarOC(
  id: number,
  f: { numero: string; fecha: string; total: number; neto: number | null; iva: number | null; cierra: boolean; guias: number[] }
) {
  if (!f.numero.trim()) return { error: "Indique el numero de factura." };
  if (!(f.total > 0)) return { error: "Indique el total de la factura." };
  const r = await llamar(
    "oc_registrar_factura",
    { p_oc: id, p_numero: f.numero, p_fecha: f.fecha || null, p_total: f.total, p_neto: f.neto, p_iva: f.iva, p_cierra: f.cierra, p_guias: f.guias },
    id
  );
  if (r.ok) revalidatePath("/egresos");
  return r;
}
export async function reversarFacturaDocOC(idOc: number, idFactura: number, motivo: string) {
  const r = await llamar("oc_factura_reversar", { p_factura: idFactura, p_motivo: motivo }, idOc);
  if (r.ok) revalidatePath("/egresos");
  return r;
}
export async function reversarGuiaOC(idOc: number, idGuia: number, motivo: string) {
  return llamar("oc_reversar_guia", { p_guia: idGuia, p_motivo: motivo }, idOc);
}

// Pago ya hecho: vuelve a Pendiente con la regla de Egresos (solo Administrador, no conciliado, sin rendiciones).
export async function reversarPagoOC(idOc: number, idMov: number, motivo: string) {
  await requerirVendedor();
  const supabase = await createClient();
  const { data: m } = await supabase.from("movimientos").select("id_oc, estado_pago").eq("id_mov", idMov).maybeSingle();
  if (!m || Number(m.id_oc) !== idOc) return { error: "El pago no es de esta orden." };
  if (m.estado_pago !== "Pagado") return { error: "Ese pago aun no se paga: anulelo en vez de reversarlo." };
  const fd = new FormData();
  fd.set("id_mov", String(idMov));
  fd.set("motivo", motivo);
  const r = await reversarEgreso(null, fd);
  if (!r.ok) return { error: r.mensaje ?? "No se pudo reversar el pago." };
  refrescar(idOc);
  return { ok: true };
}

// Pago solicitado y aun no pagado: se borra la solicitud (misma accion de Egresos).
export async function anularPagoOC(idOc: number, idMov: number) {
  await requerirVendedor();
  const supabase = await createClient();
  const { data: m } = await supabase.from("movimientos").select("id_oc, estado_pago, fecha").eq("id_mov", idMov).maybeSingle();
  if (!m || Number(m.id_oc) !== idOc) return { error: "El pago no es de esta orden." };
  if (m.estado_pago === "Pagado" || m.fecha) return { error: "Ese pago ya se hizo: reverselo en vez de anularlo." };
  const r = await borrarEgreso(idMov);
  if (!r.ok) return { error: r.mensaje ?? "No se pudo anular el pago." };
  // borrarEgreso no avisa cuando RLS no deja borrar (0 filas): se comprueba.
  const { data: sigue } = await supabase.from("movimientos").select("id_mov").eq("id_mov", idMov).maybeSingle();
  if (sigue) return { error: "Su perfil no permite anular este pago (requiere permiso de pagar gastos)." };
  refrescar(idOc);
  revalidatePath("/egresos");
  return { ok: true };
}

// Elimina una orden en borrador; si salio de una solicitud, esta queda adjudicada y sin orden.
export async function borrarOC(id: number) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase.rpc("oc_borrar", { p_oc: id });
  if (error) return { error: error.message };
  refrescar();
  revalidatePath("/necesidades");
  return { ok: true };
}

// El pago se solicita como cualquier egreso: queda Pendiente y sale por la
// pantalla de Egresos, donde lo paga quien tiene ese permiso. La base solo
// deja ligarlo a una orden ya autorizada.
// Anticipo fuera del flujo de aprobacion: la base exige motivo, perfil Administrador o finanzas y no pasar del total.
export async function solicitarAnticipoOC(idOc: number, monto: number, motivo: string) {
  await requerirVendedor();
  if (!(monto > 0)) return { error: "Indique el monto del anticipo." };
  if (motivo.trim().length < 5) return { error: "Escriba el motivo del anticipo." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("oc_solicitar_anticipo", { p_oc: idOc, p_monto: monto, p_motivo: motivo.trim() });
  if (error) return { error: error.message };
  refrescar(idOc);
  return { ok: true };
}

export async function solicitarPagoOC(
  idOc: number,
  d: { monto: number; id_cuenta: number; id_categoria: number; documento: string; habilitado?: boolean; id_oc_factura?: number | null }
) {
  const v = await requerirVendedor();
  if (!(d.monto > 0)) return { error: "Indique el monto." };
  if (!d.id_cuenta || !d.id_categoria) return { error: "Elija la cuenta y la categoria." };
  const supabase = await createClient();
  const { data: oc } = await supabase
    .from("ordenes_compra")
    .select("id_pais, id_proyecto, id_proveedor, num_oc, entidades!ordenes_compra_id_proveedor_fkey(razon_social)")
    .eq("id", idOc)
    .single();
  if (!oc) return { error: "La orden no existe." };
  const prov = (Array.isArray(oc.entidades) ? oc.entidades[0] : oc.entidades) as { razon_social: string } | null;

  // Un pago ya solicitado cierra la solicitud: pedir otro exige habilitarlo a
  // proposito, para no duplicar el pago por un doble clic o una pantalla vieja.
  if (!d.habilitado) {
    let q = supabase
      .from("movimientos")
      .select("id_mov", { count: "exact", head: true })
      .eq("id_oc", idOc)
      .is("fecha", null);
    q = d.id_oc_factura ? q.eq("id_oc_factura", d.id_oc_factura) : q.is("id_oc_factura", null);
    const { count } = await q;
    if (count)
      return { error: "Esta orden ya tiene un pago solicitado. Habilite una nueva solicitud para pedir otro." };
  }

  const { error } = await supabase.from("movimientos").insert({
    id_pais: oc.id_pais,
    tipo: "Egreso",
    monto: d.monto,
    id_cuenta: d.id_cuenta,
    id_categoria: d.id_categoria,
    id_proyecto: oc.id_proyecto,
    id_interlocutor: oc.id_proveedor,
    origen_destino: prov?.razon_social ?? null,
    documento: d.documento.trim() || null,
    comentario: `Pago ${oc.num_oc}`,
    estado_pago: "Pendiente",
    id_vendedor: v.id,
    id_oc: idOc,
    id_oc_factura: d.id_oc_factura ?? null,
  });
  if (error) return { error: error.message };
  refrescar(idOc);
  revalidatePath("/egresos");
  return { ok: true };
}

// Cabecera de una orden ya emitida: entrega, direccion y notas.
export async function actualizarCabeceraOC(
  id: number,
  d: { fecha_entrega: string; direccion_entrega: string; notas: string; contacto_entrega: string; telefono_entrega: string; email_entrega: string; modalidad_entrega?: "Despacho" | "Retiro" }
) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase.rpc("oc_actualizar_cabecera", {
    p_oc: id,
    p_fecha: d.fecha_entrega || null,
    p_direccion: d.direccion_entrega,
    p_notas: d.notas,
    p_contacto: d.contacto_entrega,
    p_telefono: d.telefono_entrega,
    p_email: d.email_entrega,
    p_modalidad: d.modalidad_entrega ?? null,
  });
  if (error) return { error: error.message };
  refrescar(id);
  return { ok: true };
}

// Archivos de una orden (cotizacion del proveedor, guia, orden firmada...). El navegador sube el archivo directo
// al deposito privado --sin pasar por el limite de la peticion-- y aca solo se registra y se entrega un enlace
// firmado de diez minutos.
export async function registrarAdjuntoOC(
  idOc: number,
  a: { ruta: string; nombre: string; tipo_mime: string; tamano: number },
  vinculo?: { id_guia?: number; id_factura?: number }
): Promise<{ ok?: boolean; error?: string }> {
  const v = await requerirVendedor();
  if (!a.ruta.startsWith(`ordenes/${idOc}/`)) return { error: "Ruta de archivo no valida." };
  const supabase = await createClient();
  if (vinculo?.id_guia) {
    const { data } = await supabase.from("oc_guias").select("id").eq("id", vinculo.id_guia).eq("id_oc", idOc).maybeSingle();
    if (!data) {
      await supabase.storage.from(BUCKET_OC).remove([a.ruta]);
      return { error: "La guia no es de esta orden." };
    }
  }
  if (vinculo?.id_factura) {
    const { data } = await supabase.from("oc_facturas").select("id").eq("id", vinculo.id_factura).eq("id_oc", idOc).maybeSingle();
    if (!data) {
      await supabase.storage.from(BUCKET_OC).remove([a.ruta]);
      return { error: "La factura no es de esta orden." };
    }
  }
  const { error } = await supabase.from("oc_adjuntos").insert({
    id_oc: idOc,
    nombre: a.nombre,
    ruta: a.ruta,
    tipo_mime: a.tipo_mime || null,
    tamano: a.tamano,
    id_vendedor: v.id,
    id_guia: vinculo?.id_guia ?? null,
    id_factura: vinculo?.id_factura ?? null,
  });
  if (error) {
    await supabase.storage.from(BUCKET_OC).remove([a.ruta]);
    return { error: error.message };
  }
  refrescar(idOc);
  return { ok: true };
}

export async function urlAdjuntoOC(idOc: number, idAdjunto: number): Promise<{ url?: string; error?: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data } = await supabase.from("oc_adjuntos").select("ruta").eq("id", idAdjunto).eq("id_oc", idOc).maybeSingle();
  if (!data) return { error: "No existe ese archivo." };
  const { data: f, error } = await supabase.storage.from(BUCKET_OC).createSignedUrl(data.ruta as string, 60 * 10);
  if (error || !f) return { error: error?.message ?? "No se pudo abrir el archivo." };
  return { url: f.signedUrl };
}

export async function quitarAdjuntoOC(idOc: number, idAdjunto: number): Promise<{ ok?: boolean; error?: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.from("oc_adjuntos").delete().eq("id", idAdjunto).eq("id_oc", idOc).select("ruta");
  if (error) return { error: error.message };
  if (!data || data.length === 0) return { error: "No puede quitar este archivo." };
  await supabase.storage.from(BUCKET_OC).remove([data[0].ruta as string]);
  refrescar(idOc);
  return { ok: true };
}
