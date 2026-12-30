"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requerirVendedor } from "@/lib/sesion";
import { puedeEscribirLeads } from "@/lib/leads";
import type { CotizacionCierre } from "@/lib/cierreLead";

// Las cotizaciones del lead, para preguntar antes de cerrarlo.
export async function cotizacionesCierre(
  idLead: number
): Promise<{ cotizaciones: CotizacionCierre[] } | { error: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lead_cierre_cotizaciones", { p_lead: idLead });
  if (error) return { error: error.message };
  return { cotizaciones: (data ?? []) as CotizacionCierre[] };
}

// Cuantos compromisos abiertos tiene el lead, para preguntar si se cierran.
export async function tareasAbiertas(idLead: number): Promise<{ n: number } | { error: string }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("leads_tareas_abiertas", { p_ids: [idLead] });
  if (error) return { error: error.message };
  return { n: Number(data ?? 0) };
}

// Los cierra; solo despues de que quien cambia el estado dijo que si.
export async function cerrarTareas(ids: number[]): Promise<{ n: number } | { error: string }> {
  const v = await requerirVendedor();
  if (!puedeEscribirLeads(v)) return { error: "Su perfil no permite cerrar compromisos." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("leads_cerrar_tareas", { p_ids: ids });
  if (error) return { error: error.message };
  revalidatePath("/leads", "layout");
  revalidatePath("/");
  return { n: Number(data ?? 0) };
}
