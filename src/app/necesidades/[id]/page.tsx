import { notFound } from "next/navigation";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import CoberturaPedido from "@/components/CoberturaPedido";
import FichaNecesidad, { type Detalle } from "@/components/FichaNecesidad";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { monedaDelPais } from "@/lib/formato";
import { etiquetaProyecto } from "@/lib/compras";

export const dynamic = "force-dynamic";

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const v = await requerirVendedor();
  const id = Number((await params).id);
  if (!Number.isFinite(id)) notFound();
  const supabase = await createClient();

  // Todo el detalle --items, proveedores, precios y solicitudes-- llega en una sola consulta.
  const { data, error } = await supabase.rpc("nm_detalle", { p_nm: id });
  if (error || !data) notFound();
  const detalle = data as Detalle;

  const { data: provs } = await supabase
    .from("entidades")
    .select("id_entidad, nombre_referencia, entidad_tipos!inner(tipo)")
    .eq("entidad_tipos.tipo", "proveedor")
    .eq("activo", true)
    .eq("id_pais", detalle.nm.id_pais)
    .order("nombre_referencia");


  // Familia de cada producto de la necesidad, para agrupar al elegir proveedores.
  type Fam = { familia: string | null } | { familia: string | null }[] | null;
  const { data: famRows } = await supabase.from("necesidad_items").select("id, materias_primas(familia), productos(familia)").eq("id_necesidad", id);
  const unoFam = (f: Fam) => (Array.isArray(f) ? f[0]?.familia : f?.familia) ?? null;
  const familias: Record<number, string> = {};
  for (const r of (famRows ?? []) as unknown as { id: number; materias_primas: Fam; productos: Fam }[]) {
    const f = unoFam(r.productos) ?? unoFam(r.materias_primas);
    if (f) familias[Number(r.id)] = f;
  }

  // El ultimo envio vigente de la solicitud a cada proveedor.
  const { data: enviosDb } = await supabase
    .from("nm_envios")
    .select("id_participante, id_sc, canal, creado")
    .eq("id_necesidad", id)
    .eq("tipo", "SC")
    .is("reversado_en", null)
    .is("anulado_en", null)
    .order("creado", { ascending: true });
  const envios: Record<number, string> = {};
  for (const e of enviosDb ?? []) {
    const cuando = new Date(e.creado as string).toLocaleString("es-CL", { timeZone: "America/Santiago", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    envios[Number(e.id_participante)] = `${e.canal === "email" ? "Correo" : "WhatsApp"} ${cuando}`;
  }

  return (
    <div className="min-h-screen">
      <Cabecera proceso={{ tipo: "compras", etapa: "necesidad", enlaces: { necesidad: { ref: detalle.nm.folio }, solicitud: (detalle.solicitudes ?? []).find((s) => s.estado !== "Abierta" && s.estado !== "Anulada") ? { href: `/necesidades/${detalle.nm.id}/solicitud/${(detalle.solicitudes ?? []).find((s) => s.estado !== "Abierta" && s.estado !== "Anulada")!.id}`, ref: (detalle.solicitudes ?? []).find((s) => s.estado !== "Abierta" && s.estado !== "Anulada")!.folio } : undefined } }} titulo={[detalle.nm.folio, etiquetaProyecto(detalle.nm.proyecto, (detalle.nm as { proyecto_cliente?: string | null }).proyecto_cliente)].filter(Boolean).join(" · ")} subtitulo="Necesidad de material" />
      <div className="max-w-[120rem] mx-auto p-6 space-y-4">
        <BarraNavegacion volverA="/necesidades" />
        <CoberturaPedido idNm={id} />
        <FichaNecesidad
          detalle={detalle}
          esAdmin={tienePerfilAdmin(v)}
          moneda={monedaDelPais(Number(detalle.nm.id_pais))}
          familias={familias}
          envios={envios}
          enviadas={(enviosDb ?? []).map((e) => Number(e.id_sc))}
          proveedoresDisponibles={(provs ?? []).map((p) => ({ id: Number(p.id_entidad), nombre: p.nombre_referencia as string }))}
        />
      </div>
    </div>
  );
}
