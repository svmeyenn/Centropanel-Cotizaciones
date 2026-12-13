// Ingreso automatico desde Meta: formularios (Lead Ads) y mensajes de
// Messenger, Instagram y WhatsApp. Solo corre en el servidor. Clientify sigue
// recibiendo lo suyo: aqui solo se lee de Meta, nada se marca ni se responde.

import { createClient } from "@supabase/supabase-js";

const GRAPH = "https://graph.facebook.com";

export interface AvisoMeta {
  externo: string;
  nombre?: string;
  email?: string;
  telefono?: string;
  whatsapp?: string;
  fecha?: string;
  origen?: string;
  formulario?: string;
  canal?: string;
  mensaje?: string;
  pais?: "PE" | "CL";
}

export interface Pagina {
  id: string;
  access_token: string;
  instagram_business_account?: { id: string };
}

export interface LeadFormulario {
  id: string;
  created_time?: string;
  platform?: string;
  field_data?: { name: string; values: string[] }[];
}

export async function graph<T>(ruta: string, token: string): Promise<T> {
  const url = ruta.startsWith("http") ? ruta : `${GRAPH}/${ruta}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
  if (!r.ok) throw new Error(`Meta respondio ${r.status}: ${(await r.text()).slice(0, 300)}`);
  return r.json() as Promise<T>;
}

export async function todos<T>(ruta: string, token: string): Promise<T[]> {
  const salida: T[] = [];
  let siguiente: string | undefined = ruta;
  while (siguiente) {
    const r: { data?: T[]; paging?: { next?: string } } = await graph(siguiente, token);
    salida.push(...(r.data ?? []));
    siguiente = r.paging?.next;
  }
  return salida;
}

export function paginas(): Promise<Pagina[]> {
  return todos<Pagina>(
    "me/accounts?fields=id,access_token,instagram_business_account&limit=100",
    process.env.META_ACCESS_TOKEN!
  );
}

// META_PAGINAS_PE: identificadores (pagina, cuenta de Instagram o numero de
// WhatsApp) que son de Peru. El resto es Chile. Un telefono +51 o +56 manda.
export function paisDe(...ids: (string | undefined)[]): "PE" | "CL" {
  const peru = (process.env.META_PAGINAS_PE ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  return ids.some((id) => id && peru.includes(id)) ? "PE" : "CL";
}

export function avisoDeFormulario(l: LeadFormulario, formulario: string | undefined, pais: "PE" | "CL"): AvisoMeta {
  const aviso: AvisoMeta = {
    externo: `form:${l.id}`,
    fecha: l.created_time,
    origen: l.platform === "ig" ? "instagram" : l.platform === "fb" ? "facebook" : l.platform,
    formulario,
    canal: "Formulario",
    pais,
  };
  let nombre = "";
  let apellido = "";
  const otros: string[] = [];
  for (const c of l.field_data ?? []) {
    const clave = c.name.toLowerCase();
    const valor = (c.values ?? []).join(", ").trim();
    if (!valor) continue;
    if (/whatsapp/.test(clave) && !aviso.whatsapp) aviso.whatsapp = valor;
    else if (/phone|tel[eé]fono|celular/.test(clave) && !aviso.telefono) aviso.telefono = valor;
    else if (/e-?mail|correo/.test(clave) && !aviso.email) aviso.email = valor;
    else if (clave === "full_name" || clave === "nombre_completo") aviso.nombre = valor;
    else if (clave === "first_name" || clave === "nombre") nombre = valor;
    else if (clave === "last_name" || clave === "apellido") apellido = valor;
    else otros.push(`${c.name.replace(/_/g, " ")}: ${valor}`);
  }
  aviso.nombre ??= `${nombre} ${apellido}`.trim() || undefined;
  if (otros.length) aviso.mensaje = otros.join("\n");
  return aviso;
}

export async function ingresar(aviso: AvisoMeta): Promise<string> {
  const base = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    db: { schema: process.env.NEXT_PUBLIC_DB_SCHEMA ?? "public" },
  });
  const { data, error } = await base.rpc("meta_ingresar", { p: aviso });
  if (error) throw new Error(error.message);
  return String(data);
}
