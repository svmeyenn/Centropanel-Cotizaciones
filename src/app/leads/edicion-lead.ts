"use server";

import { ofrecidos } from "@/lib/catalogoEstados";
import { cierraLead } from "@/lib/cierreLead";
import { cerrarTareas } from "@/app/leads/cierre-lead";
import { catalogoEstados } from "@/lib/leerCatalogoEstados";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requerirVendedor } from "@/lib/sesion";
import { telefonoValido } from "@/lib/formato";
import { normalizarRegion, reconocerRegion } from "@/lib/regiones";
import {
  BUCKET_LEADS,
  EXTENSIONES_PROHIBIDAS,
  TOPE_ARCHIVO_LEAD,
  puedeEscribirLeads,
} from "@/lib/leads";
import type { Resultado } from "@/app/leads/actividad-lead";
import { anotarEstado, exigirMotivo, type ExtraEstado } from "@/lib/motivosEstado";

// Editar un lead: sus datos, su estado, su linea, y --en las casas-- el proyecto
// con sus archivos. Lo corregido a mano queda aparte de lo que trae Clientify:
// una carga nueva no lo pisa, y cada cambio deja quien lo hizo y cuando.

export interface DatosLead {
  nombre: string;
  apellido: string;
  empresa: string;
  cargo: string;
  // "F", "M" o vacio: vacio, el genero se infiere del nombre.
  genero: string;
  emails: string;
  telefonos: string;
  direccion: string;
  comuna: string;
  ciudad: string;
  region: string;
  origen: string;
  campana: string;
  // Email del propietario; vacio, sin propietario.
  propietario: string;
  id_pais: number | null;
}

const CAMPOS_TEXTO = [
  "nombre",
  "apellido",
  "empresa",
  "cargo",
  "direccion",
  "comuna",
  "ciudad",
  "region",
  "origen",
  "campana",
] as const;

const ROTULOS: Record<string, string> = {
  nombre: "El nombre",
  apellido: "El apellido",
  empresa: "La empresa",
  cargo: "El cargo",
  direccion: "La direccion",
  comuna: "La comuna",
  ciudad: "La ciudad",
  region: "La region",
  origen: "El origen",
  campana: "La campana",
};

const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const soloDigitos = (s: string) => s.replace(/\D/g, "");

interface Actual {
  nombre: string | null;
  apellido: string | null;
  empresa: string | null;
  cargo: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  region: string | null;
  origen: string | null;
  campana: string | null;
  propietario_email: string | null;
  emails: { email?: string }[] | null;
  telefonos: { phone?: string; whatsapp?: boolean }[] | null;
  id_pais: number;
}

export async function guardarDatosLead(idLead: number, d: DatosLead): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite editar leads." };
  if (!Number.isInteger(idLead)) return { ok: false, mensaje: "Falta el lead." };

  const supabase = await createClient();
  const { data } = await supabase
    .from("v_leads")
    .select(
      "nombre, apellido, empresa, cargo, direccion, comuna, ciudad, region, origen, campana, emails, telefonos, id_pais, propietario_email"
    )
    .eq("id_clientify", idLead)
    .maybeSingle();
  if (!data) return { ok: false, mensaje: "No se encontro el lead." };
  const actual = data as Actual;

  // Solo viaja lo que cambio: lo que no se toco sigue siguiendo a Clientify.
  const cambios: Record<string, unknown> = {};

  for (const k of CAMPOS_TEXTO) {
    let nuevo = (d[k] ?? "").trim();
    if (nuevo.length > (k === "nombre" || k === "apellido" ? 120 : 200))
      return { ok: false, mensaje: `${ROTULOS[k]} es demasiado largo.` };
    if (k === "region") {
      // Se compara ya normalizado: guardar otro dato no debe volver manual una
      // region que solo estaba escrita distinto (y dejaria de seguir a Clientify).
      const previa = normalizarRegion(actual.region) ?? "";
      nuevo = normalizarRegion(nuevo) ?? "";
      if (nuevo === previa) continue;
      // Un valor fuera de la lista solo se acepta si es el que ya estaba.
      if (nuevo && !reconocerRegion(nuevo) && nuevo !== (actual.region ?? "").trim())
        return { ok: false, mensaje: "Elija la region o el departamento de la lista." };
      cambios[k] = nuevo;
      continue;
    }
    if (nuevo !== (actual[k] ?? "")) cambios[k] = nuevo;
  }

  const nombreFinal = `${"nombre" in cambios ? cambios.nombre : (actual.nombre ?? "")}${
    "apellido" in cambios ? cambios.apellido : (actual.apellido ?? "")
  }`.trim();
  const empresaFinal = "empresa" in cambios ? String(cambios.empresa) : (actual.empresa ?? "");
  if (!nombreFinal && !empresaFinal)
    return { ok: false, mensaje: "El lead necesita al menos un nombre o una empresa." };

  // Emails: uno por linea.
  const emailsNuevos = [
    ...new Set(
      (d.emails ?? "")
        .split(/[\n,;]+/)
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
  const emailsActuales = [
    ...new Set((actual.emails ?? []).map((e) => (e.email ?? "").trim().toLowerCase()).filter(Boolean)),
  ];
  // Solo se revisa el formato de los que se escriben ahora: uno que ya venia de
  // Clientify no puede impedir corregir otro dato.
  const malo = emailsNuevos.find((e) => !emailsActuales.includes(e) && !CORREO.test(e));
  if (malo) return { ok: false, mensaje: `"${malo}" no parece un email.` };
  if (emailsNuevos.length > 10) return { ok: false, mensaje: "Son demasiados emails (maximo 10)." };
  if (emailsNuevos.join("|") !== emailsActuales.join("|")) {
    const previos = new Map((actual.emails ?? []).map((e) => [(e.email ?? "").trim().toLowerCase(), e]));
    cambios.emails = emailsNuevos.map((email) => ({ ...(previos.get(email) ?? {}), email }));
  }

  // Telefonos: uno por linea, con el codigo del pais (+56 Chile, +51 Peru).
  const previos = new Map((actual.telefonos ?? []).map((t) => [soloDigitos(t.phone ?? ""), t]));
  const lineas = (d.telefonos ?? "")
    .split(/[\n;]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const telefonosNuevos: string[] = [];
  for (const t of lineas) {
    const limpio = t.replace(/[^\d+]/g, "");
    const previo = previos.get(soloDigitos(limpio));
    // Uno que ya estaba se deja como esta; solo se exige el codigo de pais a los
    // que se escriben ahora.
    const phone = previo?.phone ?? limpio;
    if (!previo && !telefonoValido(limpio))
      return {
        ok: false,
        mensaje: `El telefono "${t}" necesita el codigo de pais, por ejemplo +56 9 1234 5678 (Chile) o +51 987 654 321 (Peru).`,
      };
    if (!telefonosNuevos.includes(phone)) telefonosNuevos.push(phone);
  }
  if (telefonosNuevos.length > 10) return { ok: false, mensaje: "Son demasiados telefonos (maximo 10)." };
  const telefonosActuales = [
    ...new Set((actual.telefonos ?? []).map((t) => soloDigitos(t.phone ?? "")).filter(Boolean)),
  ];
  if (telefonosNuevos.map(soloDigitos).join("|") !== telefonosActuales.join("|")) {
    cambios.telefonos = telefonosNuevos.map((phone) => ({
      ...(previos.get(soloDigitos(phone)) ?? {}),
      phone,
    }));
  }

  // El genero fijado a mano: F o M; vacio lo deja a la inferencia por el nombre.
  const generoNuevo = (d.genero ?? "").trim();
  if (generoNuevo !== "" && generoNuevo !== "F" && generoNuevo !== "M")
    return { ok: false, mensaje: "El genero no es valido." };
  const { data: generoActual } = await supabase.rpc("lead_genero", { p_lead: idLead });
  if (generoNuevo !== ((generoActual as string | null) ?? "")) cambios.genero = generoNuevo;

  // El propietario se elige de una lista; la base valida que sea uno de ella.
  const propNuevo = (d.propietario ?? "").trim().toLowerCase();
  if (propNuevo !== (actual.propietario_email ?? "").toLowerCase()) cambios.propietario = propNuevo;

  const cambiaPais = d.id_pais != null && d.id_pais !== actual.id_pais;
  if (Object.keys(cambios).length === 0 && !cambiaPais)
    return { ok: true, mensaje: "No hay cambios que guardar." };

  const { data: msg, error } = await supabase.rpc("lead_guardar_datos", {
    p_lead: idLead,
    p_campos: cambios,
    p_id_pais: cambiaPais ? d.id_pais : null,
  });
  if (error) return { ok: false, mensaje: error.message };

  revalidatePath(`/leads/${idLead}`);
  revalidatePath("/leads");
  return { ok: true, mensaje: (msg as string) ?? "Datos actualizados." };
}

// Cambiar el estado del lead. Nulo: que vuelva a calcularse solo --el de
// Clientify, o Oportunidad si tiene una cotizacion enviada--.
export async function fijarEstadoLead(
  idLead: number,
  estado: string | null,
  extra?: ExtraEstado
): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v))
    return { ok: false, mensaje: "Su perfil no permite cambiar el estado de un lead." };
  const cat = await catalogoEstados();
  if (estado !== null) {
    // Resolver las cotizaciones pendientes vale tambien con un estado ya desactivado.
    if (!extra?.cierre && !ofrecidos(cat.lead).some((x) => x.codigo === estado))
      return { ok: false, mensaje: "Ese estado no es valido." };
  }

  const supabase = await createClient();
  // El motivo y el comentario solo valen con un estado elegido; el modo automatico no los lleva.
  if (estado !== null) {
    const falta = await exigirMotivo(supabase, "lead", estado, extra);
    if (falta) return { ok: false, mensaje: falta };
  }
  // Un estado de cierre resuelve tambien las cotizaciones, en un solo paso.
  const cierra = estado !== null && cierraLead(cat.lead, estado);
  const { data, error } = cierra
    ? await supabase.rpc("lead_cerrar", {
        p_lead: idLead,
        p_estado: estado,
        p_aceptada: extra?.cierre?.aceptada ?? null,
        p_motivo: extra?.cierre?.motivo ?? null,
        p_comentario: extra?.comentario ?? "",
        p_rechazar_aceptadas: extra?.cierre?.rechazarAceptadas ?? false,
      })
    : await supabase.rpc("lead_fijar_estado", { p_lead: idLead, p_estado: estado });
  if (error) return { ok: false, mensaje: error.message };
  if (estado !== null) {
    const sinAnotar = await anotarEstado(supabase, "lead", idLead, estado, extra);
    if (sinAnotar) return { ok: false, mensaje: `El estado cambio, pero no se pudo guardar el motivo: ${sinAnotar}` };
  }

  let aviso = "";
  if (extra?.cerrarTareas) {
    const r = await cerrarTareas([idLead]);
    aviso = "error" in r ? ` No se pudieron cerrar los compromisos: ${r.error}` : ` Compromisos cerrados: ${r.n}.`;
  }

  revalidatePath(`/leads/${idLead}`);
  revalidatePath("/leads");
  if (cierra) revalidatePath("/cotizaciones", "layout");
  return { ok: true, mensaje: `${(data as string) ?? "Estado actualizado."}${aviso}` };
}

export async function fijarLineaLead(
  idLead: number,
  linea: "paneles" | "casas" | null
): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite editar leads." };
  if (linea !== null && linea !== "paneles" && linea !== "casas")
    return { ok: false, mensaje: "Esa linea no es valida." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lead_fijar_linea", { p_lead: idLead, p_linea: linea });
  if (error) return { ok: false, mensaje: error.message };

  revalidatePath(`/leads/${idLead}`);
  revalidatePath("/leads");
  return { ok: true, mensaje: (data as string) ?? "Linea actualizada." };
}

// --- Proyecto de casa -------------------------------------------------------

export interface DatosCasa {
  metros2: string;
  uf: string;
  clp: string;
  usd: string;
  pen: string;
}

// Los campos numericos llegan como los entrega el navegador: punto decimal y sin
// separador de miles. Vacio es "sin dato".
function numero(s: string, rotulo: string, tope: number): number | null | "error" | string {
  const t = (s ?? "").trim();
  if (t === "") return null;
  const n = Number(t.includes(".") ? t : t.replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return `${rotulo} no es un numero valido.`;
  if (n > tope) return `${rotulo} es demasiado grande.`;
  return n;
}

// Guarda el proyecto con todas sus valorizaciones: la lista que llega reemplaza a la anterior.
export interface FilaValorizacion {
  descripcion: string;
  uf: string;
  clp: string;
  usd: string;
  pen: string;
}

export async function guardarProyectoValorizado(
  idLead: number,
  metros2: string,
  filas: FilaValorizacion[]
): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite editar leads." };
  if (!Array.isArray(filas) || filas.length > 30) return { ok: false, mensaje: "Son demasiadas valorizaciones (maximo 30)." };

  const m = numero(metros2, "Los metros cuadrados", 1_000_000);
  if (typeof m === "string") return { ok: false, mensaje: m };

  const limpias: Record<string, string | number | null>[] = [];
  for (const [i, f] of filas.entries()) {
    const campos = [
      numero(f.uf, `El valor en UF de la valorizacion ${i + 1}`, 10_000_000),
      numero(f.clp, `El valor en pesos de la valorizacion ${i + 1}`, 1e13),
      numero(f.usd, `El valor en dolares de la valorizacion ${i + 1}`, 1e10),
      numero(f.pen, `El valor en soles de la valorizacion ${i + 1}`, 1e11),
    ];
    const error = campos.find((c) => typeof c === "string");
    if (error) return { ok: false, mensaje: error as string };
    const [uf, clp, usd, pen] = campos as (number | null)[];
    limpias.push({ descripcion: (f.descripcion ?? "").trim(), uf, clp, usd, pen });
  }

  const supabase = await createClient();
  const { data, error: errRpc } = await supabase.rpc("lead_guardar_proyecto", {
    p_lead: idLead,
    p_metros2: m,
    p_filas: limpias,
  });
  if (errRpc) return { ok: false, mensaje: errRpc.message };

  revalidatePath(`/leads/${idLead}`);
  return { ok: true, mensaje: (data as string) ?? "Datos del proyecto guardados." };
}

// --- Archivos del proyecto --------------------------------------------------
// El navegador sube el archivo directo al deposito --un plano pesa mas de lo que
// admite una peticion al servidor-- y despues pide que se anote aqui.

export async function registrarArchivoLead(
  idLead: number,
  ruta: string,
  nombre: string,
  tipo: string,
  tamano: number
): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite subir archivos." };

  const supabase = await createClient();
  const carpeta = `${idLead}/`;
  const quitar = () => supabase.storage.from(BUCKET_LEADS).remove([ruta]);

  if (!ruta.startsWith(carpeta) || ruta.includes("..")) {
    return { ok: false, mensaje: "La ruta del archivo no es valida." };
  }
  if (!nombre.trim() || EXTENSIONES_PROHIBIDAS.test(nombre)) {
    await quitar();
    return { ok: false, mensaje: "Ese tipo de archivo no se puede subir." };
  }
  if (tamano > TOPE_ARCHIVO_LEAD) {
    await quitar();
    return { ok: false, mensaje: "El archivo pesa mas de 25 MB." };
  }

  // Que lo que se anota exista de verdad en el deposito.
  const { data: presentes } = await supabase.storage
    .from(BUCKET_LEADS)
    .list(String(idLead), { search: ruta.slice(carpeta.length) });
  const existe = (presentes ?? []).some((f) => `${carpeta}${f.name}` === ruta);
  if (!existe) return { ok: false, mensaje: "El archivo no llego al deposito. Intente de nuevo." };

  const { error } = await supabase.from("lead_archivos").insert({
    id_clientify: idLead,
    nombre: nombre.trim().slice(0, 200),
    ruta,
    tipo_mime: tipo || null,
    tamano,
    id_vendedor: v.id,
  });
  if (error) {
    await quitar();
    return { ok: false, mensaje: error.message };
  }

  revalidatePath(`/leads/${idLead}`);
  return { ok: true, mensaje: "Archivo subido." };
}

export async function quitarArchivoLead(idArchivo: number, idLead: number): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite quitar archivos." };

  const supabase = await createClient();
  // Primero la fila --la base decide si es de quien lo subio o de quien
  // administra--, y solo si se borro se saca el archivo del deposito.
  const { data, error } = await supabase
    .from("lead_archivos")
    .delete()
    .eq("id", idArchivo)
    .eq("id_clientify", idLead)
    .select("ruta");
  if (error) return { ok: false, mensaje: error.message };
  if (!data?.length) return { ok: false, mensaje: "Solo quien lo subio, o quien administra, puede quitarlo." };

  await supabase.storage.from(BUCKET_LEADS).remove([data[0].ruta as string]);
  revalidatePath(`/leads/${idLead}`);
  return { ok: true, mensaje: "Archivo quitado." };
}

// El deposito es privado: para abrir un archivo se pide un enlace que dura diez
// minutos.
export async function urlArchivoLead(
  idArchivo: number
): Promise<{ url?: string; error?: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data: fila } = await supabase
    .from("lead_archivos")
    .select("ruta")
    .eq("id", idArchivo)
    .maybeSingle();
  if (!fila) return { error: "No se encontro el archivo." };

  const { data, error } = await supabase.storage
    .from(BUCKET_LEADS)
    .createSignedUrl(fila.ruta as string, 60 * 10);
  if (error || !data) return { error: error?.message ?? "No se pudo abrir el archivo." };
  return { url: data.signedUrl };
}

// Poner o sacar la estrella de "alto interes": el lead se sigue de cerca y se filtra en la lista.
// Cualquiera que pueda editar leads; la base lo vuelve a exigir.
export async function marcarAltoInteres(idLead: number, activo: boolean): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite editar leads." };
  if (!Number.isInteger(idLead)) return { ok: false, mensaje: "Falta el lead." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lead_alto_interes_marcar", { p_lead: idLead, p_activo: activo });
  if (error) return { ok: false, mensaje: error.message };

  revalidatePath(`/leads/${idLead}`);
  revalidatePath("/leads");
  return { ok: true, mensaje: (data as string) ?? "Listo." };
}

// Poner o sacar la marca de "trabajo previo": el lead necesita desarrollo, investigacion o calculos
// mas sofisticados antes de responder. Cualquiera que pueda editar leads; la base lo vuelve a exigir.
export async function marcarTrabajoPrevio(idLead: number, activo: boolean, nota: string): Promise<Resultado> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite editar leads." };
  if (!Number.isInteger(idLead)) return { ok: false, mensaje: "Falta el lead." };
  if (nota.trim().length > 300) return { ok: false, mensaje: "La nota es demasiado larga (maximo 300 caracteres)." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lead_trabajo_previo_marcar", {
    p_lead: idLead,
    p_activo: activo,
    p_nota: nota.trim() || null,
  });
  if (error) return { ok: false, mensaje: error.message };

  revalidatePath(`/leads/${idLead}`);
  revalidatePath("/leads");
  revalidatePath("/");
  return { ok: true, mensaje: (data as string) ?? "Listo." };
}
