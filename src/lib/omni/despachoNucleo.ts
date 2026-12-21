// WP-C6: decide como sale cada mensaje de los canales de servidor y como se clasifica un error.
// Sin dependencias del servidor (ni alias "@/"): se prueba con node:test y un fetch simulado.
import { ErrorMeta, enviarDocumento, enviarImagen, enviarPlantilla, enviarTexto } from "./whatsappCloud.ts";

export type AdjuntoSalida = { id: string; nombre: string; mime: string; bucket: string | null; ruta: string | null };

export type FilaSalida = {
  id_salida: string;
  id_mensaje: string;
  id_canal: string;
  tipo_canal: "whatsapp_cloud" | "messenger" | "instagram" | "correo";
  externo: Record<string, unknown>;
  destino: string;
  tipo: string;
  cuerpo: string | null;
  plantilla: string | null;
  adjuntos: AdjuntoSalida[];
  meta: Record<string, unknown>;
  ids_cotizacion: number[];
  intentos: number;
};

export type ResultadoEnvio =
  | { estado: "enviado"; idExterno: string; partes: string[] }
  | { estado: "reintentar" | "fallido"; error: string };

export type DepsEnvio = {
  urlFirmada: (bucket: string, ruta: string) => Promise<string>;
  tokenPagina: (idPagina: string) => Promise<string | null>;
  graphVersion: string;
};

// Codigos de politica de Meta que no se arreglan reintentando.
const FUERA_DE_VENTANA = 131047;
const LIMITES_TEMPORALES = new Set([4, 17, 32, 613, 80007, 130429, 131048, 131056]);

export function clasificarError(e: unknown): { estado: "reintentar" | "fallido"; error: string } {
  if (e instanceof ErrorMeta) {
    if (e.codigo === FUERA_DE_VENTANA) return { estado: "fallido", error: "Fuera de la ventana de 24 horas: usa una plantilla." };
    if (e.status === 0) return { estado: "fallido", error: e.message };
    if (e.status >= 500 || e.status === 429 || (e.codigo != null && LIMITES_TEMPORALES.has(e.codigo)))
      return { estado: "reintentar", error: e.message };
    return { estado: "fallido", error: e.message };
  }
  // Error de red, sin respuesta de Meta: se reintenta.
  return { estado: "reintentar", error: e instanceof Error ? e.message : "No se pudo conectar con el proveedor." };
}

const esImagen = (mime: string) => mime.startsWith("image/");

async function enviarWhatsapp(f: FilaSalida, d: DepsEnvio): Promise<ResultadoEnvio> {
  const partes: string[] = [];
  if (f.tipo === "plantilla") {
    if (!f.plantilla) return { estado: "fallido", error: "Falta el nombre de la plantilla." };
    const vars = Array.isArray(f.meta.variables) ? (f.meta.variables as unknown[]).map(String) : [];
    const idioma = f.meta.idioma === "es" ? "es" : "es_CL";
    partes.push((await enviarPlantilla(f.destino, f.plantilla, idioma, vars)).wamid);
  } else {
    const texto = (f.cuerpo ?? "").trim();
    const adj = f.adjuntos;
    if (adj.some((a) => !a.bucket || !a.ruta)) return { estado: "fallido", error: "Un adjunto todavía no se subió; vuelve a intentarlo." };
    if (texto && adj.length === 0) partes.push((await enviarTexto(f.destino, texto)).wamid);
    for (let i = 0; i < adj.length; i++) {
      const a = adj[i];
      const url = await d.urlFirmada(a.bucket!, a.ruta!);
      const leyenda = i === 0 && texto ? texto : undefined;
      partes.push((esImagen(a.mime) ? await enviarImagen(f.destino, url, leyenda) : await enviarDocumento(f.destino, url, a.nombre, leyenda)).wamid);
    }
    if (partes.length === 0) return { estado: "fallido", error: "El mensaje está vacío." };
  }
  return { estado: "enviado", idExterno: partes[0], partes };
}

async function enviarMeta(f: FilaSalida, d: DepsEnvio): Promise<ResultadoEnvio> {
  const idPagina = String(f.externo.page_id ?? f.externo.pagina_id ?? "");
  if (!idPagina) return { estado: "fallido", error: "El canal no tiene id de página." };
  const token = await d.tokenPagina(idPagina);
  if (!token) return { estado: "fallido", error: "No hay permiso de Meta para esta página." };
  const partes: string[] = [];
  const mensajes: Record<string, unknown>[] = [];
  const texto = (f.cuerpo ?? "").trim();
  if (texto) mensajes.push({ text: texto });
  for (const a of f.adjuntos) {
    if (!a.bucket || !a.ruta) return { estado: "fallido", error: "Un adjunto todavía no se subió; vuelve a intentarlo." };
    mensajes.push({ attachment: { type: esImagen(a.mime) ? "image" : "file", payload: { url: await d.urlFirmada(a.bucket, a.ruta), is_reusable: false } } });
  }
  if (mensajes.length === 0) return { estado: "fallido", error: "El mensaje está vacío." };
  const etiqueta = typeof f.meta.etiqueta_meta === "string" ? f.meta.etiqueta_meta : undefined;
  for (const message of mensajes) {
    const r = await fetch(`https://graph.facebook.com/${d.graphVersion}/${idPagina}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        recipient: { id: f.destino },
        messaging_type: etiqueta ? "MESSAGE_TAG" : "RESPONSE",
        ...(etiqueta ? { tag: etiqueta } : {}),
        message,
      }),
      cache: "no-store",
    });
    if (!r.ok) {
      let e: { error?: { message?: string; code?: number } } = {};
      try { e = await r.json(); } catch { /* sin cuerpo */ }
      throw new ErrorMeta(e.error?.message || `Meta respondio ${r.status}`, r.status, e.error?.code);
    }
    const j = (await r.json()) as { message_id?: string };
    partes.push(j.message_id ?? "");
  }
  return { estado: "enviado", idExterno: partes[0], partes: partes.filter(Boolean) };
}

export async function enviarFila(f: FilaSalida, d: DepsEnvio): Promise<ResultadoEnvio> {
  try {
    if (f.tipo_canal === "whatsapp_cloud") return await enviarWhatsapp(f, d);
    if (f.tipo_canal === "messenger" || f.tipo_canal === "instagram") return await enviarMeta(f, d);
    // Correo: llega con WP-C8 (generalizar enviarGmail). Hasta entonces no sale nada por aqui.
    return { estado: "fallido", error: "El envío por correo desde la bandeja todavía no está habilitado." };
  } catch (e) {
    return clasificarError(e);
  }
}
