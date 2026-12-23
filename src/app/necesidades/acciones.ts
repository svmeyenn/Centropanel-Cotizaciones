"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requerirVendedor } from "@/lib/sesion";
import { BUCKET_COTIZACIONES_PROV } from "@/lib/compras";

// Todo lo que cambia una necesidad de material lo hace la base de datos en un solo paso --crear, abrir una
// solicitud, adjudicar, generar la orden--: aqui solo se piden y se devuelve el mensaje si la base lo rechaza.
// Los permisos y las reglas --un item en una sola solicitud, una orden por solicitud-- los exige la base.

export type Resultado = { ok: boolean; error?: string; id?: number };

type Cliente = Awaited<ReturnType<typeof createClient>>;

function refrescar(idNm?: number) {
  revalidatePath("/necesidades");
  if (idNm) revalidatePath(`/necesidades/${idNm}`);
}

async function llamar(f: (s: Cliente) => PromiseLike<{ data: unknown; error: { message: string } | null }>, idNm?: number): Promise<Resultado> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await f(supabase);
  if (error) return { ok: false, error: error.message };
  refrescar(idNm);
  const id = typeof data === "number" || typeof data === "string" ? Number(data) : undefined;
  return { ok: true, id: Number.isFinite(id) ? id : undefined };
}

export interface ItemNuevo {
  id_materia_prima?: number | null;
  id_producto?: number | null;
  descripcion?: string;
  unidad?: string;
  cantidad: number;
  id_partida?: number | null;
  nota?: string;
}

export async function crearNecesidad(d: { id_proyecto: number | null; id_pedido: number | null; fecha: string; direccion?: string; modalidad?: "Despacho" | "Retiro"; notas: string; items: ItemNuevo[] }) {
  const r = await llamar((s) =>
    s.rpc("nm_crear", { p_proyecto: d.id_proyecto, p_pedido: d.id_pedido, p_fecha: d.fecha || null, p_notas: d.notas, p_items: d.items })
  );
  // La bodega de Centro Panel entra sola como destino; si quien crea pide retiro, o cambio la direccion, se guarda eso.
  if (r.ok && r.id && (d.modalidad === "Retiro" || d.direccion?.trim())) {
    await llamar((s) => s.rpc("nm_definir_entrega", { p_nm: r.id!, p_modalidad: d.modalidad ?? "Despacho", p_direccion: d.direccion ?? "" }), r.id);
  }
  return r;
}

// Desde un pedido: sus insumos pasan solos, con la misma regla del pie de siempre.
export async function crearNecesidadDesdePedido(idPedido: number) {
  const r = await llamar((s) => s.rpc("nm_crear_desde_pedido", { p_pedido: idPedido }));
  if (r.ok) revalidatePath(`/pedidos/${idPedido}`);
  return r;
}

export interface ContactoDestino {
  contacto: string;
  telefono: string;
  email: string;
}

export async function actualizarCabeceraNecesidad(idNm: number, fecha: string, direccion: string, notas: string, c: ContactoDestino, modalidad?: "Despacho" | "Retiro") {
  return llamar(
    (s) => s.rpc("nm_actualizar_cabecera", { p_nm: idNm, p_fecha: fecha || null, p_direccion: direccion, p_notas: notas, p_contacto: c.contacto, p_telefono: c.telefono, p_email: c.email, p_modalidad: modalidad ?? null }),
    idNm
  );
}

// Fecha de entrega, direccion y notas propias de una solicitud; vacias, valen las de la necesidad.
export async function actualizarCabeceraSolicitud(idNm: number, idSc: number, fecha: string, direccion: string, notas: string) {
  return llamar((s) => s.rpc("sc_actualizar_cabecera", { p_sc: idSc, p_fecha: fecha || null, p_direccion: direccion, p_notas: notas }), idNm);
}

export async function agregarItems(idNm: number, items: ItemNuevo[]) {
  return llamar((s) => s.rpc("nm_agregar_items", { p_nm: idNm, p_items: items }), idNm);
}

// Agrega materias primas o productos directo a una solicitud en borrador o en cotizacion (entran tambien a la
// necesidad). enMaestraDe: invitados (participantes) a cuya maestra entran los items.
export async function agregarItemsSolicitud(idNm: number, idSc: number, items: ItemNuevo[], enMaestraDe: number[]) {
  const r = await llamar((s) => s.rpc("sc_agregar_items", { p_sc: idSc, p_items: items, p_maestra: enMaestraDe.length ? enMaestraDe : null }), idNm);
  if (r.ok && enMaestraDe.length) revalidatePath("/proveedores");
  return r;
}

export async function quitarItem(idNm: number, idItem: number) {
  return llamar((s) => s.rpc("nm_quitar_item", { p_item: idItem }), idNm);
}

export async function crearSolicitud(idNm: number, items: number[] | null) {
  return llamar((s) => s.rpc("sc_crear", { p_nm: idNm, p_items: items }), idNm);
}

// Saca items de la solicitud de un proveedor --o los vuelve a incluir--: el documento que se le envia lleva el resto.
export async function excluirItemsProveedor(idNm: number, idParticipante: number, items: number[], excluir: boolean) {
  return llamar((s) => s.rpc("nm_excluir", { p_part: idParticipante, p_items: items, p_excluir: excluir }), idNm);
}

// Incluye en la solicitud de un proveedor items que no tiene en su maestra --salen sin precio--, o deja de incluirlos.
export async function incluirItemsManual(idNm: number, idParticipante: number, items: number[], incluir: boolean) {
  return llamar((s) => s.rpc("nm_incluir_manual", { p_part: idParticipante, p_items: items, p_incluir: incluir }), idNm);
}

// Quita items de la solicitud para todos los proveedores: quedan sin solicitud en la necesidad.
export async function quitarItemsSolicitud(idNm: number, idSc: number, items: number[]) {
  return llamar((s) => s.rpc("sc_quitar_items", { p_sc: idSc, p_items: items }), idNm);
}

// Deja el item en la maestra del proveedor, con costo cero: el costo lo fija su cotizacion.
export async function asignarMaestraProveedor(idNm: number, idParticipante: number, items: number[]) {
  const r = await llamar((s) => s.rpc("nm_asignar_maestra", { p_part: idParticipante, p_items: items }), idNm);
  if (r.ok) revalidatePath("/proveedores");
  return r;
}

// Agrega a la solicitud un item que el proveedor no tenia: queda en su maestra.
export async function agregarAMaestra(idNm: number, idParticipante: number, idItem: number) {
  const r = await llamar((s) => s.rpc("nm_agregar_a_maestra", { p_part: idParticipante, p_item: idItem }), idNm);
  if (r.ok) {
    revalidatePath("/proveedores");
    revalidatePath(`/necesidades/${idNm}`, "layout");
  }
  return r;
}

export async function invitarProveedor(idNm: number, idProveedor: number) {
  return llamar((s) => s.rpc("nm_invitar", { p_nm: idNm, p_proveedor: idProveedor }), idNm);
}

// Quita al proveedor de toda la necesidad; la base exige motivo, deja bitacora y bloquea envios, OC y adjudicaciones.
export async function quitarProveedor(idNm: number, idParticipante: number, motivo: string) {
  return llamar((s) => s.rpc("nm_quitar_proveedor", { p_part: idParticipante, p_motivo: motivo }), idNm);
}

// Lo saca de una sola solicitud; sigue invitado a las demas.
export async function sacarProveedorDeSolicitud(idNm: number, idSc: number, idParticipante: number, motivo: string) {
  return llamar((s) => s.rpc("sc_quitar_proveedor", { p_sc: idSc, p_part: idParticipante, p_motivo: motivo }), idNm);
}

export interface Sugerencia {
  id_item: number;
  id_proveedor: number;
  proveedor: string;
  es_preferente: boolean;
  costo: number | null;
  moneda: string | null;
  invitado: number | null;
}

export async function sugerenciasProveedores(idNm: number): Promise<{ ok: boolean; error?: string; datos?: Sugerencia[] }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("nm_sugerencias", { p_nm: idNm });
  if (error) return { ok: false, error: error.message };
  return { ok: true, datos: ((data ?? []) as Sugerencia[]).map((x) => ({ ...x, id_item: Number(x.id_item), id_proveedor: Number(x.id_proveedor) })) };
}

export async function invitarConProductos(idNm: number, idProveedor: number, items: number[]) {
  const r = await llamar((s) => s.rpc("nm_invitar_items", { p_nm: idNm, p_proveedor: idProveedor, p_items: items }), idNm);
  if (r.ok) revalidatePath("/bandeja-compras");
  return r;
}

export async function declinarProveedor(idNm: number, idParticipante: number) {
  return llamar((s) => s.rpc("nm_declinar", { p_part: idParticipante }), idNm);
}

export interface CabeceraCotizacion {
  moneda?: string;
  plazo_dias?: string;
  condiciones_pago?: string;
  validez?: string;
  descuento_pct?: string;
  cargo_descripcion?: string;
  cargo_monto?: string;
  notas?: string;
  archivo_ruta?: string | null;
  archivo_nombre?: string | null;
}

export async function registrarCotizacion(idNm: number, idParticipante: number, cab: CabeceraCotizacion, precios: { id_item: number; precio: number | null }[]) {
  return llamar((s) => s.rpc("nm_registrar_cotizacion", { p_part: idParticipante, p_cab: cab, p_precios: precios }), idNm);
}

// Sube el PDF de la cotizacion del proveedor y lo deja anotado en su ficha.
export async function subirCotizacionPdf(idNm: number, idParticipante: number, datos: FormData): Promise<Resultado> {
  await requerirVendedor();
  const archivo = datos.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) return { ok: false, error: "Elija el archivo." };
  if (archivo.size > 4 * 1024 * 1024) return { ok: false, error: "El archivo pesa mas de 4 MB: comprimalo antes de subirlo." };
  const limpio = archivo.name.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-80);
  const ruta = `${idNm}/${crypto.randomUUID()}-${limpio}`;
  const supabase = await createClient();
  const { error: eSubida } = await supabase.storage.from(BUCKET_COTIZACIONES_PROV).upload(ruta, archivo, { contentType: archivo.type || undefined });
  if (eSubida) return { ok: false, error: `No se pudo subir el archivo: ${eSubida.message}` };
  const { error } = await supabase.rpc("nm_registrar_cotizacion", {
    p_part: idParticipante,
    p_cab: { archivo_ruta: ruta, archivo_nombre: archivo.name },
    p_precios: [],
  });
  if (error) {
    await supabase.storage.from(BUCKET_COTIZACIONES_PROV).remove([ruta]);
    return { ok: false, error: error.message };
  }
  refrescar(idNm);
  return { ok: true };
}

export async function enlaceCotizacionPdf(ruta: string): Promise<{ url?: string; error?: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from(BUCKET_COTIZACIONES_PROV).createSignedUrl(ruta, 600);
  if (error || !data) return { error: error?.message ?? "No se pudo abrir el archivo." };
  return { url: data.signedUrl };
}

export async function enviarSolicitud(idNm: number, idSc: number) {
  return llamar((s) => s.rpc("sc_enviar", { p_sc: idSc }), idNm);
}

// Vuelve a borrador una solicitud enviada a cotizar, mientras ningun proveedor haya puesto precios.
export async function reversarEnvioSolicitud(idNm: number, idSc: number) {
  return llamar((s) => s.rpc("sc_reversar_envio", { p_sc: idSc }), idNm);
}

export async function abrirSolicitud(idNm: number, idSc: number, grupos: (number | { item: number; cantidad: number })[][]) {
  return llamar((s) => s.rpc("sc_abrir", { p_sc: idSc, p_grupos: grupos }), idNm);
}

export async function editarCantidadesSolicitud(idNm: number, idSc: number, items: { id_item: number; cantidad: number }[]) {
  const r = await llamar((s) => s.rpc("sc_editar_cantidades", { p_sc: idSc, p_items: items }), idNm);
  if (r.ok) revalidatePath(`/necesidades/${idNm}`, "layout");
  return r;
}

// Deja cantidades pendientes en una solicitud hermana, con la misma cotizacion, para generar otra orden de compra.
export async function dividirSolicitud(idNm: number, idSc: number, pendientes: { id_item: number; cantidad: number }[]) {
  const r = await llamar((s) => s.rpc("sc_dividir", { p_sc: idSc, p_items: pendientes }), idNm);
  if (r.ok) {
    revalidatePath(`/necesidades/${idNm}`, "layout");
    revalidatePath("/compras", "layout");
  }
  return r;
}

export async function editarSolicitud(
  idNm: number,
  idSc: number,
  d: { fecha: string; direccion: string; notas: string; cantidades: { id_item: number; cantidad: number }[]; quitar: number[]; agregar: ItemNuevo[]; maestra: number[] }
) {
  const r = await llamar(
    (s) => s.rpc("sc_editar", { p_sc: idSc, p_fecha: d.fecha || null, p_direccion: d.direccion, p_notas: d.notas, p_cantidades: d.cantidades, p_quitar: d.quitar.length ? d.quitar : null, p_agregar: d.agregar, p_maestra: d.maestra.length ? d.maestra : null }),
    idNm
  );
  if (r.ok) {
    revalidatePath(`/necesidades/${idNm}`, "layout");
    if (d.maestra.length) revalidatePath("/proveedores");
  }
  return r;
}

export async function editarSolicitudProveedor(
  idNm: number,
  idSc: number,
  idPart: number,
  d: { cantidades: { id_item: number; cantidad: number }[]; quitar: number[]; agregar: ItemNuevo[] }
) {
  const r = await llamar(
    (s) => s.rpc("sc_editar_proveedor", { p_sc: idSc, p_part: idPart, p_cantidades: d.cantidades, p_quitar: d.quitar.length ? d.quitar : null, p_agregar: d.agregar }),
    idNm
  );
  if (r.ok) {
    revalidatePath(`/necesidades/${idNm}`, "layout");
    if (d.agregar.length) revalidatePath("/proveedores");
  }
  return r;
}

export async function adjudicarSolicitud(idNm: number, idSc: number, idParticipante: number) {
  return llamar((s) => s.rpc("sc_adjudicar", { p_sc: idSc, p_part: idParticipante }), idNm);
}

export async function revocarAdjudicacion(idNm: number, idSc: number) {
  return llamar((s) => s.rpc("sc_revocar_adjudicacion", { p_sc: idSc }), idNm);
}

export async function generarOC(idNm: number, idSc: number) {
  const r = await llamar((s) => s.rpc("sc_generar_oc", { p_sc: idSc }), idNm);
  if (r.ok) revalidatePath("/compras");
  return r;
}

// Adjudica por producto y genera las ordenes de compra en un solo paso.
export async function adjudicarYGenerar(idNm: number, asignaciones: { id_item: number; id_part: number }[]) {
  const r = await llamar((s) => s.rpc("nm_adjudicar_generar", { p_nm: idNm, p_asig: asignaciones }), idNm);
  if (r.ok) revalidatePath("/compras");
  return r;
}

export async function anularSolicitud(idNm: number, idSc: number) {
  return llamar((s) => s.rpc("sc_anular", { p_sc: idSc }), idNm);
}

// Borra la solicitud del todo. Solo si no tiene documentos posteriores: orden de compra, solicitudes abiertas a partir de
// ella o envios a proveedores. La base lo exige y deja el registro en la bitacora.
export async function borrarSolicitud(idNm: number, idSc: number) {
  const r = await llamar((s) => s.rpc("sc_borrar", { p_sc: idSc }), idNm);
  if (r.ok) revalidatePath("/compras");
  return r;
}

// Anula la solicitud con lo que salio de ella: su orden de compra y, si se abrio en varias, las hijas. Solo Administrador.
export async function anularSolicitudCascada(idNm: number, idSc: number, motivo: string) {
  const r = await llamar((s) => s.rpc("sc_anular_cascada", { p_sc: idSc, p_motivo: motivo }), idNm);
  if (r.ok) revalidatePath("/compras");
  return r;
}

export async function anularNecesidad(idNm: number) {
  return llamar((s) => s.rpc("nm_anular", { p_nm: idNm }), idNm);
}

export interface ItemBuscado {
  tipo: "materia_prima" | "producto";
  id: number;
  descripcion: string;
  unidad: string | null;
  sku: string | null;
}

export async function buscarItemsCompra(q: string, idPais: number): Promise<ItemBuscado[]> {
  await requerirVendedor();
  if (q.trim().length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase.rpc("compras_buscar_items", { p_q: q, p_pais: idPais, p_limite: 25 });
  return ((data ?? []) as ItemBuscado[]).map((x) => ({ ...x, id: Number(x.id) }));
}

export interface ListasMateria {
  tipos: string[];
  unidades: string[];
  familias: string[];
  etiquetas: string[];
}

// Lo que ofrece la ventana de nueva materia prima: los tipos, unidades, familias y etiquetas que ya existen.
export async function listasMateria(idPais: number): Promise<ListasMateria | null> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data } = await supabase.rpc("compras_listas_materia", { p_pais: idPais });
  return (data as ListasMateria | null) ?? null;
}

// Agrega un tipo nuevo a la lista de tipos de materia prima (vale para todos los mercados).
export async function crearTipoDesdeNecesidad(nombre: string): Promise<{ ok: boolean; error?: string; tipo?: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("compras_crear_tipo_materia", { p_nombre: nombre });
  if (error) return { ok: false, error: error.message };
  return { ok: true, tipo: data as string };
}

// Crea la materia prima --con costo cero: el costo lo fija la cotizacion o quien administra la maestra-- y la
// devuelve lista para agregarla a la necesidad.
export async function crearMateriaDesdeNecesidad(d: {
  id_pais: number;
  nombre: string;
  tipo: string;
  unidad: string;
  familia: string;
  etiqueta: string;
}): Promise<{ ok: boolean; error?: string; item?: ItemBuscado }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("compras_crear_materia", {
    p_pais: d.id_pais,
    p_nombre: d.nombre,
    p_tipo: d.tipo,
    p_unidad: d.unidad,
    p_familia: d.familia,
    p_etiqueta: d.etiqueta,
  });
  if (error) return { ok: false, error: error.message };
  const m = data as { id: number; nombre: string; unidad: string | null; sku: string | null };
  return { ok: true, item: { tipo: "materia_prima", id: Number(m.id), descripcion: m.nombre, unidad: m.unidad, sku: m.sku } };
}

export interface DiferenciaCosto {
  id_item: number;
  descripcion: string;
  sku: string | null;
  costo_actual: number;
  precio: number;
  moneda: string;
  misma_moneda: boolean;
  es_preferente: boolean;
}

// Lo cotizado que no coincide con el costo que el proveedor tiene en su maestra.
export async function diferenciasCosto(idPart: number): Promise<DiferenciaCosto[]> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data } = await supabase.rpc("nm_diferencias_costo", { p_part: idPart });
  return ((data ?? []) as DiferenciaCosto[]).map((x) => ({ ...x, costo_actual: Number(x.costo_actual), precio: Number(x.precio) }));
}

// Deja en la maestra del proveedor, como costo, el precio que cotizo en los items elegidos.
export async function actualizarCostos(idNm: number, idPart: number, items: number[]) {
  const r = await llamar((s) => s.rpc("nm_actualizar_costos", { p_part: idPart, p_items: items }), idNm);
  if (r.ok) {
    revalidatePath("/proveedores");
    revalidatePath("/materias-primas");
    revalidatePath("/productos");
  }
  return r;
}
