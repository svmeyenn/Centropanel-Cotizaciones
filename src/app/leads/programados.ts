"use server";

import { revalidatePath } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { salidaWebActiva } from "@/lib/omni/flags";
import { adjuntosDeProgramado, elegirCanalWhatsapp } from "@/lib/omni/programar";
import { requerirVendedor } from "@/lib/sesion";
import { puedeEscribirLeads } from "@/lib/leads";
import type { Resultado } from "@/app/leads/actividad-lead";

export type DatosProgramado = {
  idLead: number;
  canal: "email" | "whatsapp";
  programadoPara: string;
  destino: string;
  asunto: string;
  cuerpo: string;
  plantilla: string;
  idsCotizacion: number[];
  idsArchivo: number[];
  // Documentos de la biblioteca: van despues de los archivos del lead en nombresAdjuntos.
  idsDocumento?: number[];
  nombresAdjuntos: string[];
  // El correo ya esta en la bandeja de salida de Outlook; el WhatsApp espera su hora aqui.
  estado: "Programado" | "En bandeja de salida";
};

// Deja anotado un mensaje para mas tarde. Lo ve su autor en la ficha del lead y, si es un
// WhatsApp, en "Mi gestion" cuando llega la hora.
export async function programarMensaje(d: DatosProgramado): Promise<Resultado & { id?: number }> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { ok: false, mensaje: "Su perfil no permite escribirle a los leads." };
  if (d.canal !== "email" && d.canal !== "whatsapp") return { ok: false, mensaje: "Ese canal no existe." };
  const cuando = new Date(d.programadoPara);
  if (Number.isNaN(cuando.getTime())) return { ok: false, mensaje: "La fecha no es valida." };
  if (!d.destino.trim() || !d.cuerpo.trim()) return { ok: false, mensaje: "Falta el destinatario o el texto." };

  const supabase = await createClient();

  // Con la salida web encendida, un WhatsApp programado entra primero a la cola de la bandeja
  // (omni_iniciar + omni_encolar con su hora) y recien despues se anota aqui, ya vinculado:
  // asi el equipo de escritorio nunca ve el programado sin vinculo ni lo importa como campaña.
  // Si no hay interruptor, ni canal, todo sigue como antes.
  let idMensajeOmni: string | null = null;
  if (d.canal === "whatsapp" && (await salidaWebActiva())) {
    const sb = supabase as unknown as SupabaseClient;
    const { data: canales } = await sb
      .from("omni_canales")
      .select("id, tipo, compartido, id_vendedor_dueno")
      .eq("activo", true)
      .in("tipo", ["whatsapp_cloud", "whatsapp_escritorio"]);
    const canal = elegirCanalWhatsapp((canales ?? []) as Parameters<typeof elegirCanalWhatsapp>[0], v.id);
    if (canal) {
      const { data: idConv, error: eIni } = await sb.rpc("omni_iniciar", { p_lead: d.idLead, p_canal: canal.id });
      if (eIni) return { ok: false, mensaje: eIni.message };
      const { data: idMsg, error: eEnc } = await sb.rpc("omni_encolar", {
        p_conversacion: idConv,
        p_clave: `prog:${crypto.randomUUID()}`,
        p_cuerpo: d.cuerpo,
        p_tipo: d.plantilla ? "plantilla" : "texto",
        p_adjuntos: adjuntosDeProgramado(d),
        p_plantilla: d.plantilla || null,
        p_ids_cotizacion: d.idsCotizacion,
        p_no_antes_de: cuando.toISOString(),
      });
      if (eEnc) return { ok: false, mensaje: eEnc.message };
      idMensajeOmni = idMsg as string;
    }
  }

  const fila = {
    id_clientify: d.idLead,
    canal: d.canal,
    programado_para: cuando.toISOString(),
    destino: d.destino.trim(),
    asunto: d.canal === "email" ? d.asunto.trim() || null : null,
    cuerpo: d.cuerpo,
    plantilla: d.plantilla || null,
    ids_cotizacion: d.idsCotizacion,
    ids_archivo: d.idsArchivo,
    ids_documento: d.idsDocumento ?? [],
    nombres_adjuntos: d.nombresAdjuntos,
    estado: d.estado,
    id_vendedor: v.id,
    ...(idMensajeOmni ? { id_mensaje_omni: idMensajeOmni } : {}),
  };
  const { data, error } = await supabase.from("mensajes_programados").insert(fila).select("id").single();
  if (error) {
    // Si el programado no quedo anotado, el mensaje encolado no debe salir solo.
    if (idMensajeOmni) await (supabase as unknown as SupabaseClient).rpc("omni_cancelar", { p_mensaje: idMensajeOmni });
    return { ok: false, mensaje: error.message };
  }

  revalidatePath(`/leads/${d.idLead}`);
  revalidatePath("/");
  return { ok: true, id: Number(data.id) };
}

// Pasa un mensaje programado a Enviado o Cancelado.
export async function cerrarProgramado(id: number, idLead: number, estado: "Enviado" | "Cancelado"): Promise<Resultado> {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase
    .from("mensajes_programados")
    .update({ estado, resuelto_en: new Date().toISOString() })
    .eq("id", id)
    .in("estado", ["Programado", "En bandeja de salida"]);
  if (error) return { ok: false, mensaje: error.message };
  revalidatePath(`/leads/${idLead}`);
  revalidatePath("/");
  return { ok: true };
}
