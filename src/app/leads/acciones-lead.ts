"use server";

import { createClient } from "@/lib/supabase/server";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";

export interface ResultadoCotizar {
  ok?: boolean;
  id_entidad?: number;
  mensaje?: string;
  error?: string;
}

const digitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
// Los telefonos llegan con y sin +56: se comparan por los ultimos nueve digitos.
const cola = (s: string | null | undefined) => digitos(s).slice(-9);

// Deja listo al cliente para cotizarle. Si el lead ya esta enlazado con una
// ficha, se usa esa. Si no, se busca una que ya sea la misma persona --por
// correo o telefono-- para no repetirla, y solo si no hay se crea. El lead queda
// enlazado, y asi sus cotizaciones aparecen en su historial.
export async function prepararCotizacionDesdeLead(idLead: number): Promise<ResultadoCotizar> {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v))
    return { error: "Su perfil no permite crear cotizaciones." };

  const supabase = await createClient();
  const { data: lead } = await supabase
    .from("v_leads")
    .select(
      "id_clientify, nombre_completo, email, telefono, empresa, direccion, comuna, ciudad, region, id_entidad, id_pais"
    )
    .eq("id_clientify", idLead)
    .maybeSingle();
  if (!lead) return { error: "No se encontro el lead." };

  // Ya enlazado y la ficha sigue vigente.
  if (lead.id_entidad) {
    const { data: ficha } = await supabase
      .from("entidades")
      .select("id_entidad, activo")
      .eq("id_entidad", lead.id_entidad)
      .maybeSingle();
    if (ficha?.activo) return { ok: true, id_entidad: ficha.id_entidad };
  }

  // Una ficha que ya sea esta persona --del mismo pais: un numero de Peru no
  // es el de un cliente de Chile aunque terminen igual--.
  // Solo clientes: un proveedor con el mismo correo o telefono no sirve para cotizarle.
  const { data: fichas } = await supabase
    .from("clientes")
    .select("id, email, telefono")
    .eq("activo", true)
    .eq("id_pais", lead.id_pais);
  const correo = (lead.email ?? "").trim().toLowerCase();
  const tel = cola(lead.telefono);
  const igual = (fichas ?? []).find(
    (f) =>
      (correo && (f.email ?? "").trim().toLowerCase() === correo) ||
      (tel.length >= 8 && cola(f.telefono) === tel)
  );
  if (igual) {
    const { error } = await supabase.rpc("vincular_lead_ficha", { p_lead: idLead, p_entidad: igual.id });
    if (error) return { error: error.message };
    return {
      ok: true,
      id_entidad: Number(igual.id),
      mensaje: "Se uso la ficha de cliente que ya existia.",
    };
  }

  // Si no hay, se crea con lo que se sabe del lead. Lo hace la base en un solo paso --ficha, tipo cliente y
  // enlace--: quien no maneja finanzas no puede ver una ficha de cliente recien creada hasta que tenga su
  // tipo, y crearla desde aqui, paso a paso, le fallaba con "viola la politica de seguridad".
  const { data: idEntidad, error: errCrear } = await supabase.rpc("lead_crear_ficha_cliente", { p_lead: idLead });
  if (errCrear || idEntidad == null) return { error: errCrear?.message ?? "No se pudo crear la ficha del cliente." };
  return { ok: true, id_entidad: Number(idEntidad), mensaje: "Se creo la ficha del cliente con los datos del lead." };
}
