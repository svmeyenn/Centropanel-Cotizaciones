// WP-C7 (parte de codigo): WhatsApp Cloud API. Solo servidor. No necesita nada mas que las variables
// de entorno WA_CLOUD_TOKEN, WA_CLOUD_PHONE_ID, WA_CLOUD_WABA_ID y META_GRAPH_VERSION; sin ellas
// cada funcion falla con un mensaje claro y no sale nada. Los tramites con Meta (numero, verificacion,
// plantillas) estan fuera de este archivo.

export class ErrorMeta extends Error {
  readonly status: number;
  readonly codigo?: number;
  constructor(mensaje: string, status: number, codigo?: number) {
    super(mensaje);
    this.name = "ErrorMeta";
    this.status = status;
    this.codigo = codigo;
  }
}

function config() {
  const token = process.env.WA_CLOUD_TOKEN;
  const phone = process.env.WA_CLOUD_PHONE_ID;
  if (!token || !phone) throw new ErrorMeta("WhatsApp oficial sin configurar (faltan WA_CLOUD_TOKEN o WA_CLOUD_PHONE_ID).", 0);
  const version = process.env.META_GRAPH_VERSION || "v23.0";
  return { token, phone, waba: process.env.WA_CLOUD_WABA_ID, base: `https://graph.facebook.com/${version}` };
}

async function llamar<T>(url: string, init: RequestInit & { token: string }): Promise<T> {
  const { token, ...resto } = init;
  const r = await fetch(url, { ...resto, headers: { Authorization: `Bearer ${token}`, ...(resto.headers ?? {}) }, cache: "no-store" });
  if (!r.ok) {
    let detalle: { error?: { message?: string; code?: number; error_data?: { details?: string } } } = {};
    try { detalle = await r.json(); } catch { /* respuesta sin cuerpo */ }
    const e = detalle.error;
    throw new ErrorMeta(e?.error_data?.details || e?.message || `Meta respondio ${r.status}`, r.status, e?.code);
  }
  return r.json() as Promise<T>;
}

async function enviar(body: Record<string, unknown>): Promise<{ wamid: string }> {
  const c = config();
  const r = await llamar<{ messages?: { id: string }[] }>(`${c.base}/${c.phone}/messages`, {
    token: c.token,
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", ...body }),
  });
  const wamid = r.messages?.[0]?.id;
  if (!wamid) throw new ErrorMeta("Meta no devolvio el id del mensaje.", 502);
  return { wamid };
}

export const enviarTexto = (para: string, texto: string) =>
  enviar({ to: para, type: "text", text: { body: texto, preview_url: false } });

export const enviarDocumento = (para: string, url: string, nombre: string, leyenda?: string) =>
  enviar({ to: para, type: "document", document: { link: url, filename: nombre, ...(leyenda ? { caption: leyenda } : {}) } });

export const enviarImagen = (para: string, url: string, leyenda?: string) =>
  enviar({ to: para, type: "image", image: { link: url, ...(leyenda ? { caption: leyenda } : {}) } });

export function enviarPlantilla(
  para: string,
  nombre: string,
  idioma: "es" | "es_CL",
  variables: string[],
  documento?: { url: string; nombre: string },
) {
  const componentes: unknown[] = [];
  if (documento) componentes.push({ type: "header", parameters: [{ type: "document", document: { link: documento.url, filename: documento.nombre } }] });
  if (variables.length) componentes.push({ type: "body", parameters: variables.map((t) => ({ type: "text", text: t })) });
  return enviar({ to: para, type: "template", template: { name: nombre, language: { code: idioma }, ...(componentes.length ? { components: componentes } : {}) } });
}

export async function descargarMedio(idMedio: string): Promise<{ bytes: Buffer; mime: string }> {
  const c = config();
  const m = await llamar<{ url: string; mime_type: string }>(`${c.base}/${encodeURIComponent(idMedio)}`, { token: c.token });
  const r = await fetch(m.url, { headers: { Authorization: `Bearer ${c.token}` }, cache: "no-store" });
  if (!r.ok) throw new ErrorMeta(`No se pudo descargar el medio (${r.status}).`, r.status);
  return { bytes: Buffer.from(await r.arrayBuffer()), mime: m.mime_type };
}

export type PlantillaOficial = {
  nombre: string;
  idioma: string;
  categoria: "MARKETING" | "UTILITY" | "AUTHENTICATION";
  estado: string;
  variables: number;
};

export async function sincronizarPlantillas(): Promise<PlantillaOficial[]> {
  const c = config();
  if (!c.waba) throw new ErrorMeta("Falta WA_CLOUD_WABA_ID.", 0);
  const r = await llamar<{
    data?: { name: string; language: string; category: PlantillaOficial["categoria"]; status: string; components?: { type: string; text?: string }[] }[];
  }>(`${c.base}/${c.waba}/message_templates?fields=name,language,category,status,components&limit=100`, { token: c.token });
  return (r.data ?? []).map((t) => {
    const cuerpo = t.components?.find((x) => x.type === "BODY")?.text ?? "";
    const nums = [...cuerpo.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    return { nombre: t.name, idioma: t.language, categoria: t.category, estado: t.status, variables: nums.length ? Math.max(...nums) : 0 };
  });
}
