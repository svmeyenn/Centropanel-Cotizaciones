"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { conPais, contextoMercado, requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { hoyISO } from "@/lib/formato";
import { registrarConversacionLead } from "@/app/leads/actividad-lead";
import { extracto } from "@/lib/omni/normalizar";
import type {
  AdjuntoPedido, CanalBaja, CanalTipo, DetalleConversacion, EstadoConversacion, FilaBandeja,
  MensajeVista, OmniAdjunto, OmniMensaje,
} from "@/lib/omni/tipos";

// Acciones de la bandeja omnicanal. Todo pasa por las funciones omni_* de la
// base: ellas comprueban permiso, mercado, bajas y ventana de respuesta, y sus
// mensajes de error ya vienen en espanol. Las tablas omni_* solo se leen.

type Res = { ok: boolean; mensaje?: string };
type Falla = { ok: false; mensaje: string };

// Las tablas omni_* no estan en los tipos generados de la base.
async function db(): Promise<SupabaseClient> {
  return (await createClient()) as unknown as SupabaseClient;
}

const POR_PAGINA = 40;
const POR_HILO = 50;

function refrescar(idLead?: number | null) {
  revalidatePath("/bandeja");
  if (idLead != null) revalidatePath(`/leads/${idLead}`);
}

const limpiar = (s: string) => s.replace(/[,()%*]/g, " ").trim();
const consentDe = (t: CanalTipo): CanalBaja =>
  t === "correo" ? "correo" : t === "messenger" ? "messenger" : t === "instagram" ? "instagram" : "whatsapp";

export async function listarConversaciones(f: {
  vista: "mias" | "sin_asignar" | "todas";
  estado?: EstadoConversacion;
  canal?: CanalTipo;
  q?: string;
  antesDe?: string;
}): Promise<{ ok: true; filas: FilaBandeja[]; hayMas: boolean } | Falla> {
  const v = await requerirVendedor();
  const ctx = await contextoMercado(v);
  const sb = await db();

  const vista = f.vista === "todas" && !tienePerfilAdmin(v) ? "mias" : f.vista;
  let q = sb
    .from("omni_conversaciones")
    .select(
      "id, id_canal, id_identidad, id_clientify, estado, id_asignado, no_leidos, ultimo_mensaje_en, omni_canales!inner(tipo, nombre), omni_identidades(valor, nombre_visible)"
    )
    .order("ultimo_mensaje_en", { ascending: false, nullsFirst: false })
    .limit(POR_PAGINA + 1);
  q = conPais(q, ctx.idPaisActivo);
  if (vista === "mias") q = q.eq("id_asignado", v.id);
  if (vista === "sin_asignar") q = q.is("id_asignado", null);
  if (f.estado) q = q.eq("estado", f.estado);
  if (f.canal) q = q.eq("omni_canales.tipo", f.canal);
  if (f.antesDe) q = q.lt("ultimo_mensaje_en", f.antesDe);

  const busca = limpiar(f.q ?? "");
  if (busca) {
    const [{ data: leads }, { data: idens }] = await Promise.all([
      sb.from("clientify_contactos").select("id_clientify").ilike("nombre_completo", `%${busca}%`).limit(50),
      sb.from("omni_identidades").select("id").or(`valor.ilike.%${busca}%,nombre_visible.ilike.%${busca}%`).limit(50),
    ]);
    const idsLead = (leads ?? []).map((l: { id_clientify: number }) => l.id_clientify);
    const idsIden = (idens ?? []).map((i: { id: string }) => i.id);
    const partes = [
      idsLead.length ? `id_clientify.in.(${idsLead.join(",")})` : "",
      idsIden.length ? `id_identidad.in.(${idsIden.join(",")})` : "",
    ].filter(Boolean);
    if (partes.length === 0) return { ok: true, filas: [], hayMas: false };
    q = q.or(partes.join(","));
  }

  const { data, error } = await q;
  if (error) return { ok: false, mensaje: error.message };
  type Cruda = {
    id: string; id_clientify: number | null; estado: EstadoConversacion; id_asignado: number | null;
    no_leidos: number; ultimo_mensaje_en: string | null;
    omni_canales: { tipo: CanalTipo; nombre: string } | { tipo: CanalTipo; nombre: string }[];
    omni_identidades: { valor: string; nombre_visible: string | null } | { valor: string; nombre_visible: string | null }[] | null;
  };
  const uno = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);
  const crudas = (data ?? []) as unknown as Cruda[];
  const hayMas = crudas.length > POR_PAGINA;
  const pagina = crudas.slice(0, POR_PAGINA);
  const ids = pagina.map((c) => c.id);
  const idsLead = [...new Set(pagina.map((c) => c.id_clientify).filter((x): x is number => x != null))];

  const [{ data: leads }, { data: msgs }] = await Promise.all([
    idsLead.length
      ? sb.from("clientify_contactos").select("id_clientify, nombre_completo, empresa").in("id_clientify", idsLead)
      : Promise.resolve({ data: [] as { id_clientify: number; nombre_completo: string | null; empresa: string | null }[] }),
    ids.length
      ? sb.from("omni_mensajes").select("id_conversacion, cuerpo, tipo, ocurrido_en").in("id_conversacion", ids)
          .neq("estado", "borrador").order("ocurrido_en", { ascending: false }).limit(ids.length * 8)
      : Promise.resolve({ data: [] as { id_conversacion: string; cuerpo: string | null; tipo: string; ocurrido_en: string }[] }),
  ]);
  const porLead = new Map((leads ?? []).map((l) => [l.id_clientify, l]));
  const ultimo = new Map<string, { cuerpo: string | null; tipo: string }>();
  for (const m of msgs ?? []) if (!ultimo.has(m.id_conversacion)) ultimo.set(m.id_conversacion, m);

  const filas: FilaBandeja[] = pagina.map((c) => {
    const canal = uno(c.omni_canales)!;
    const iden = uno(c.omni_identidades);
    const lead = c.id_clientify != null ? porLead.get(c.id_clientify) : null;
    const um = ultimo.get(c.id);
    return {
      id: c.id,
      canal: canal.tipo,
      nombreCanal: canal.nombre,
      contacto: lead?.nombre_completo?.trim() || iden?.nombre_visible || iden?.valor || "Sin nombre",
      idLead: c.id_clientify,
      empresa: lead?.empresa ?? null,
      estado: c.estado,
      idAsignado: c.id_asignado,
      noLeidos: c.no_leidos,
      extracto: um ? extracto(um.cuerpo || `(${um.tipo})`) : "",
      ultimoEn: c.ultimo_mensaje_en,
    };
  });
  return { ok: true, filas, hayMas };
}

export async function abrirConversacion(
  id: string,
  antesDe?: string
): Promise<{ ok: true; conversacion: DetalleConversacion; mensajes: MensajeVista[]; hayMas: boolean } | Falla> {
  await requerirVendedor();
  const sb = await db();
  const { data: c, error } = await sb
    .from("omni_conversaciones")
    .select("*, omni_canales(id, tipo, nombre, id_vendedor_dueno, compartido, id_agente), omni_identidades(id, tipo, valor, estado, candidatos, nombre_visible)")
    .eq("id", id)
    .maybeSingle();
  if (error) return { ok: false, mensaje: error.message };
  if (!c) return { ok: false, mensaje: "Esa conversación no existe o no la puede ver." };

  const canal = Array.isArray(c.omni_canales) ? c.omni_canales[0] : c.omni_canales;
  const iden = Array.isArray(c.omni_identidades) ? c.omni_identidades[0] : c.omni_identidades;

  let nombreLead: string | null = null;
  if (c.id_clientify != null) {
    const { data: l } = await sb.from("clientify_contactos").select("nombre_completo").eq("id_clientify", c.id_clientify).maybeSingle();
    nombreLead = l?.nombre_completo?.trim() || null;
  }

  // Baja vigente: el ultimo registro de consentimiento manda.
  const consent = consentDe(canal.tipo);
  const filtro = [`id_identidad.eq.${iden.id}`, c.id_clientify != null ? `id_clientify.eq.${c.id_clientify}` : ""].filter(Boolean).join(",");
  const { data: cons } = await sb
    .from("omni_consentimientos").select("canal, estado, registrado_en")
    .or(filtro).in("canal", [consent, "todos"]).order("registrado_en", { ascending: false }).limit(1);
  const baja = cons && cons[0] && cons[0].estado === "optout" ? { canal: cons[0].canal as CanalBaja, desde: cons[0].registrado_en as string } : null;

  let agente: { equipo: string; ultimoLatido: string } | null = null;
  if (canal.id_agente) {
    const { data: a } = await sb.from("omni_agentes").select("equipo, ultimo_latido").eq("id", canal.id_agente).maybeSingle();
    if (a) agente = { equipo: a.equipo, ultimoLatido: a.ultimo_latido };
  }

  let qm = sb.from("omni_mensajes").select("*").eq("id_conversacion", id).neq("estado", "borrador")
    .order("ocurrido_en", { ascending: false }).limit(POR_HILO + 1);
  if (antesDe) qm = qm.lt("ocurrido_en", antesDe);
  const { data: ms, error: e2 } = await qm;
  if (e2) return { ok: false, mensaje: e2.message };
  const filas = (ms ?? []) as OmniMensaje[];
  const hayMas = filas.length > POR_HILO;
  const pagina = filas.slice(0, POR_HILO).reverse();
  const adj = new Map<string, OmniAdjunto[]>();
  if (pagina.length) {
    const { data: as } = await sb.from("omni_adjuntos").select("*").in("id_mensaje", pagina.map((m) => m.id));
    for (const a of (as ?? []) as OmniAdjunto[]) adj.set(a.id_mensaje, [...(adj.get(a.id_mensaje) ?? []), a]);
  }

  const { omni_canales: _c, omni_identidades: _i, ...base } = c;
  void _c; void _i;
  return {
    ok: true,
    conversacion: { ...base, canal, identidad: iden, contacto: nombreLead || iden.nombre_visible || iden.valor, baja, agente } as DetalleConversacion,
    mensajes: pagina.map((m) => ({ ...m, adjuntos: adj.get(m.id) ?? [] })),
    hayMas,
  };
}

export async function enviarMensaje(d: {
  idConversacion: string;
  clave: string;
  cuerpo: string;
  adjuntos: AdjuntoPedido[];
  plantilla?: string;
  idsCotizacion?: number[];
  programadoPara?: string;
}): Promise<Res & { idMensaje?: string }> {
  const v = await requerirVendedor();
  if (!v.puede_editar) return { ok: false, mensaje: "Su perfil no permite escribir en esta conversación." };
  const cuerpo = d.cuerpo.trim();
  if (!cuerpo && d.adjuntos.length === 0) return { ok: false, mensaje: "Escribe un mensaje o adjunta algo." };
  if (!d.clave) return { ok: false, mensaje: "Falta la clave del envío." };

  const sb = await db();
  const { data: conv } = await sb
    .from("omni_conversaciones").select("id_clientify, omni_canales(tipo, id_agente, nombre)")
    .eq("id", d.idConversacion).maybeSingle();
  if (!conv) return { ok: false, mensaje: "Esa conversación no existe o no la puede ver." };
  const canal = (Array.isArray(conv.omni_canales) ? conv.omni_canales[0] : conv.omni_canales) as { tipo: CanalTipo; id_agente: string | null; nombre: string };

  const ids = [...new Set([...(d.idsCotizacion ?? []), ...d.adjuntos.filter((a) => a.origen === "cotizacion" && a.idOrigen).map((a) => a.idOrigen!)])];
  if (ids.length > 0) {
    if (conv.id_clientify == null) return { ok: false, mensaje: "Hay una cotizacion que no es de este lead." };
    const { data: delLead } = await sb.rpc("clientify_cotizaciones_de", { p_contacto: conv.id_clientify });
    const permitidas = new Set(((delLead ?? []) as { id_cotizacion: number }[]).map((c) => Number(c.id_cotizacion)));
    if (ids.some((i) => !permitidas.has(i))) return { ok: false, mensaje: "Hay una cotizacion que no es de este lead." };
  }

  const { data, error } = await sb.rpc("omni_encolar", {
    p_conversacion: d.idConversacion,
    p_clave: d.clave,
    p_cuerpo: cuerpo,
    p_tipo: d.plantilla ? "plantilla" : "texto",
    p_adjuntos: d.adjuntos.map((a) => ({ origen: a.origen, id_origen: a.idOrigen ?? null, nombre: a.nombre, mime: a.mime, bucket: a.bucket, ruta: a.ruta })),
    p_plantilla: d.plantilla ?? null,
    p_ids_cotizacion: ids,
    ...(d.programadoPara ? { p_no_antes_de: new Date(d.programadoPara).toISOString() } : {}),
  });
  if (error) return { ok: false, mensaje: error.message };

  // Un WhatsApp de escritorio solo sale con el equipo encendido.
  let aviso: string | undefined;
  if (canal.tipo === "whatsapp_escritorio" && canal.id_agente) {
    const { data: a } = await sb.from("omni_agentes").select("equipo, ultimo_latido").eq("id", canal.id_agente).maybeSingle();
    if (!a || Date.now() - Date.parse(a.ultimo_latido) > 120_000)
      aviso = `Quedó en cola: el equipo de ${a?.equipo ?? canal.nombre} está apagado y saldrá cuando se encienda.`;
  }
  refrescar(conv.id_clientify);
  return { ok: true, mensaje: aviso, idMensaje: data as string };
}

async function rpcSimple(nombre: string, args: Record<string, unknown>, idLead?: number | null): Promise<Res> {
  await requerirVendedor();
  const sb = await db();
  const { error } = await sb.rpc(nombre, args);
  if (error) return { ok: false, mensaje: error.message };
  refrescar(idLead);
  return { ok: true };
}

export async function cambiarEstadoConversacion(id: string, estado: EstadoConversacion, hasta?: string): Promise<Res> {
  return rpcSimple("omni_cambiar_estado", { p_conv: id, p_estado: estado, p_hasta: hasta ? new Date(hasta).toISOString() : null });
}
export async function asignarConversacion(id: string, idVendedor: number): Promise<Res> {
  return rpcSimple("omni_asignar", { p_conv: id, p_vendedor: idVendedor });
}
export async function marcarLeida(id: string): Promise<Res> {
  return rpcSimple("omni_marcar_leida", { p_conv: id });
}
export async function reintentarMensaje(idMensaje: string): Promise<Res> {
  return rpcSimple("omni_reintentar", { p_mensaje: idMensaje });
}
export async function cancelarMensaje(idMensaje: string): Promise<Res> {
  return rpcSimple("omni_cancelar", { p_mensaje: idMensaje });
}
export async function aprobarBorrador(idMensaje: string, cuerpo?: string): Promise<Res> {
  return rpcSimple("omni_aprobar_borrador", { p_mensaje: idMensaje, p_cuerpo: cuerpo ?? null });
}
export async function decidirContacto(idIdentidad: string, idLead: number): Promise<Res> {
  return rpcSimple("omni_decidir_identidad", { p_identidad: idIdentidad, p_lead: idLead }, idLead);
}

export async function registrarNotaOLlamada(d: {
  idLead: number;
  tipo: "nota" | "llamada";
  texto: string;
  duracionMin?: number;
  resultado?: "contesto" | "no_contesto" | "buzon";
  proximaAccion?: string;
  proximaFecha?: string;
}): Promise<Res> {
  const v = await requerirVendedor();
  if (!v.puede_editar) return { ok: false, mensaje: "Su perfil no permite escribir conversaciones." };
  const texto = d.texto.trim();
  if (!texto) return { ok: false, mensaje: "Escribe qué pasó." };
  const legible = { contesto: "contestó", no_contesto: "no contestó", buzon: "buzón de voz" } as const;
  const cuerpo =
    d.tipo === "llamada"
      ? `Llamada (${d.resultado ? legible[d.resultado] : "sin resultado"}${d.duracionMin ? `, ${d.duracionMin} min` : ""}): ${texto}`
      : texto;

  const sb = await db();
  const { error } = await sb.rpc("omni_registrar_manual", {
    p_lead: d.idLead, p_tipo: d.tipo, p_texto: cuerpo, p_meta: { resultado: d.resultado ?? null, duracion_min: d.duracionMin ?? null },
  });
  if (error) return { ok: false, mensaje: error.message };

  // El compromiso sigue viviendo en lead_actividad: se reutiliza su logica.
  if (d.proximaAccion?.trim() && d.proximaFecha) {
    const f = new FormData();
    f.set("id_clientify", String(d.idLead));
    f.set("comentario", cuerpo);
    f.set("fecha_hecho", hoyISO());
    f.set("proxima_accion", d.proximaAccion.trim());
    f.set("proxima_fecha", d.proximaFecha);
    const r = await registrarConversacionLead(null, f);
    if (!r.ok) return { ok: false, mensaje: `Se guardó la ${d.tipo}, pero no el compromiso: ${r.mensaje ?? ""}`.trim() };
  }
  refrescar(d.idLead);
  return { ok: true };
}

export async function darDeBaja(d: {
  idIdentidad?: string;
  idLead?: number;
  canal: CanalBaja;
  estado: "optin" | "optout";
  motivo: string;
}): Promise<Res> {
  if (!d.idIdentidad && d.idLead == null) return { ok: false, mensaje: "Falta indicar el contacto." };
  return rpcSimple(
    "omni_baja",
    { p_identidad: d.idIdentidad ?? null, p_lead: d.idLead ?? null, p_canal: d.canal, p_estado: d.estado, p_evidencia: d.motivo },
    d.idLead
  );
}

// Ficha 360 (WP-C5): abre o crea la conversacion de un lead en un canal y devuelve su id.
export async function iniciarConversacion(idLead: number, idCanal: string): Promise<(Res & { idConversacion?: string })> {
  const v = await requerirVendedor();
  if (!v.puede_editar) return { ok: false, mensaje: "Su perfil no permite escribir a los leads." };
  const sb = await db();
  const { data, error } = await sb.rpc("omni_iniciar", { p_lead: idLead, p_canal: idCanal });
  if (error) return { ok: false, mensaje: error.message };
  refrescar(idLead);
  return { ok: true, idConversacion: data as string };
}
