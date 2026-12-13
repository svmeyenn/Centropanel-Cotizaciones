"use server";

import { createClient } from "@/lib/supabase/server";
import { conPais, contextoMercado, requerirVendedor } from "@/lib/sesion";
import { aplicarFiltrosLeads, type FiltroLeads } from "@/lib/filtrosLeads";
import { estadosParaFiltros } from "@/lib/catalogoEstados";
import { catalogoEstados } from "@/lib/leerCatalogoEstados";

// Lo que WhatsApp Scheduler admite de una vez.
const TOPE = 500;

interface FilaLead {
  id_clientify: number;
  nombre: string | null;
  apellido: string | null;
  nombre_completo: string | null;
  telefono: string | null;
  empresa: string | null;
}

// Los leads con telefono, como la lista que entiende WhatsApp Scheduler: los marcados en la pagina o,
// si no hay ninguno, los del filtro que se esta mirando. Solo lee.
export async function listaParaScheduler(
  alcance: { ids: number[] } | { filtro: FiltroLeads }
): Promise<{ ok: true; texto: string; cantidad: number; recortada: boolean } | { ok: false; mensaje: string }> {
  const v = await requerirVendedor();
  const supabase = await createClient();
  const { idPaisActivo } = await contextoMercado(v);

  let consulta = conPais(
    supabase.from("v_leads").select("id_clientify, nombre, apellido, nombre_completo, telefono, empresa"),
    idPaisActivo
  );
  if ("ids" in alcance) consulta = consulta.in("id_clientify", alcance.ids.filter((n) => Number.isInteger(n)));
  else consulta = aplicarFiltrosLeads(consulta, alcance.filtro, estadosParaFiltros(await catalogoEstados()));

  const { data, error } = await consulta
    .not("telefono", "is", null)
    .order("creado_clientify", { ascending: false, nullsFirst: false })
    .limit(TOPE + 1);
  if (error) return { ok: false, mensaje: error.message };

  const filas = (data ?? []) as FilaLead[];
  const leads = filas.slice(0, TOPE);
  if (leads.length === 0) return { ok: false, mensaje: "Ninguno de esos leads tiene telefono." };

  // El genero fijado en la ficha manda sobre el que la aplicacion deduce del nombre.
  const generos = new Map<number, string>();
  for (let i = 0; i < leads.length; i += 20) {
    await Promise.all(
      leads.slice(i, i + 20).map(async (l) => {
        const { data: g } = await supabase.rpc("lead_genero", { p_lead: l.id_clientify });
        if (g === "F" || g === "M") generos.set(l.id_clientify, g);
      })
    );
  }

  const limpio = (s: string | null) => (s ?? "").replace(/[\t\r\n;]+/g, " ").trim();
  const texto = [
    "telefono\tnombre\tapellido\tempresa\tgenero",
    ...leads.map((l) =>
      [
        limpio(l.telefono),
        limpio(l.nombre) || limpio(l.nombre_completo),
        limpio(l.apellido),
        limpio(l.empresa),
        generos.get(l.id_clientify) ?? "",
      ].join("\t")
    ),
  ].join("\n");
  return { ok: true, texto, cantidad: leads.length, recortada: filas.length > TOPE };
}
