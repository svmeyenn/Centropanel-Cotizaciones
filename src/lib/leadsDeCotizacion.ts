import type { createClient } from "@/lib/supabase/server";

// De que lead viene una cotizacion. Es la inversa de clientify_cotizaciones_de,
// que arma la lista de cotizaciones de la ficha de un lead, y usa las mismas dos
// vias para que la ida y la vuelta nunca digan cosas distintas:
//   - "manual": alguien la vinculo (o quedo vinculada al crearla), y eso manda;
//   - "oportunidad": si no, la oportunidad del CRM nombra el folio.
// La cotizacion es de un lead y no del cliente: compartir la ficha no basta.
//
// Todo se lee con los permisos de quien mira, sin funciones definer: cada
// persona ve solo los leads que ya podia ver, y un lead de otro mercado no
// aparece aunque exista la relacion.

type Supa = Awaited<ReturnType<typeof createClient>>;

export type LeadDeCotizacion = {
  id_clientify: number;
  nombre: string;
  estado: string;
  propietario: string | null;
  id_pais: number;
  via: "manual" | "oportunidad";
  // El nombre de la oportunidad que menciona la cotizacion, si fue por esa via.
  oportunidad: string | null;
};

export async function leadsDeCotizacion(
  supabase: Supa,
  cot: { id?: number; num_cotizacion: string | null }
): Promise<LeadDeCotizacion[]> {
  const [porOportunidad, porManual] = await Promise.all([
    cot.num_cotizacion
      ? supabase
          .from("clientify_oportunidades")
          .select("id_contacto, nombre")
          .contains("cotizaciones", [cot.num_cotizacion])
      : Promise.resolve({ data: [] as { id_contacto: number | null; nombre: string | null }[] }),
    cot.id != null
      ? supabase.from("cotizacion_lead_manual").select("id_clientify").eq("id_cotizacion", cot.id).maybeSingle()
      : Promise.resolve({ data: null as { id_clientify: number } | null }),
  ]);

  const oportunidad = new Map<number, string | null>();
  for (const o of porOportunidad.data ?? []) {
    if (o.id_contacto != null && !oportunidad.has(Number(o.id_contacto))) {
      oportunidad.set(Number(o.id_contacto), o.nombre ?? null);
    }
  }
  const manual = porManual.data?.id_clientify != null ? Number(porManual.data.id_clientify) : null;
  const ids = manual != null ? [manual] : [...oportunidad.keys()];
  if (ids.length === 0) return [];

  // v_leads aplica el acceso por pais de quien consulta: lo que no puede ver no vuelve.
  const { data } = await supabase
    .from("v_leads")
    .select("id_clientify, nombre_completo, estado_efectivo, propietario, id_pais")
    .in("id_clientify", ids);

  return (data ?? [])
    .map((l): LeadDeCotizacion => {
      const id = Number(l.id_clientify);
      const aMano = id === manual;
      return {
        id_clientify: id,
        nombre: (l.nombre_completo as string | null)?.trim() || "(sin nombre)",
        estado: (l.estado_efectivo as string | null) ?? "",
        propietario: (l.propietario as string | null) ?? null,
        id_pais: Number(l.id_pais),
        via: aMano ? "manual" : "oportunidad",
        oportunidad: aMano ? null : (oportunidad.get(id) ?? null),
      };
    })
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}
