import { createClient } from "@/lib/supabase/server";
import { uno } from "@/lib/relaciones";

// Lo que se le puede pedir a un proveedor en una solicitud de actualizacion de costos: su maestra y,
// ademas, lo que se compra y todavia no esta en ella (para pedirle precio). Lo usan la pantalla y el PDF.

export interface ItemSolicitud {
  clave: string; // "mp:12" o "prod:45"
  sku: string | null;
  codigo: string | null; // el del proveedor
  descripcion: string;
  categoria: string;
  familia: string;
  espesor: number | null;
  unidad: string;
  enMaestra: boolean;
  preferente: boolean;
  costo: number | null;
  moneda: string;
}

export async function leerItemsSolicitud(idProveedor: number) {
  const supabase = await createClient();
  const { data: prov } = await supabase
    .from("entidades")
    .select("*, paises(etiqueta_id, moneda_base)")
    .eq("id_entidad", idProveedor)
    .single();
  if (!prov) return null;
  const pais = uno<{ etiqueta_id: string; moneda_base: string }>(prov.paises);
  const monedaMercado = pais?.moneda_base ?? "CLP";
  const idPais = Number(prov.id_pais ?? 1);

  const [{ data: maestra }, { data: materias }, { data: productos }] = await Promise.all([
    supabase
      .from("proveedor_items")
      .select("codigo, costo, moneda, es_preferente, id_materia_prima, id_producto")
      .eq("id_proveedor", idProveedor),
    supabase.from("materias_primas").select("id, nombre, tipo, familia, sku, espesor_mm, unidad, activo, id_pais"),
    supabase.from("productos").select("id, descripcion, tipo, familia, subfamilia, sku, activo, id_pais"),
  ]);

  const propios = new Map(
    (maestra ?? []).map((it) => [it.id_materia_prima ? `mp:${it.id_materia_prima}` : `prod:${it.id_producto}`, it])
  );
  const armar = (base: Pick<ItemSolicitud, "clave" | "sku" | "descripcion" | "categoria" | "familia" | "espesor" | "unidad">): ItemSolicitud => {
    const it = propios.get(base.clave);
    return {
      ...base,
      codigo: (it?.codigo as string | null) ?? null,
      enMaestra: Boolean(it),
      preferente: Boolean(it?.es_preferente),
      costo: it && Number(it.costo) > 0 ? Number(it.costo) : null,
      moneda: (it?.moneda as string | null) ?? monedaMercado,
    };
  };

  // Lo de la maestra sale siempre. Fuera de ella solo se ofrece lo activo de su pais, con el mismo criterio
  // que la maestra: los paneles se fabrican, no se compran.
  const mps = (materias ?? []).filter((m) => propios.has(`mp:${m.id}`) || (m.activo && Number(m.id_pais) === idPais));
  const prods = (productos ?? []).filter(
    (p) =>
      propios.has(`prod:${p.id}`) ||
      (p.activo && Number(p.id_pais) === idPais && p.tipo !== "Panel SIP" && p.tipo !== "Reventa" && p.familia !== "Servicios")
  );

  const items = [
    ...mps.map((m) =>
      armar({
        clave: `mp:${m.id}`,
        sku: m.sku as string | null,
        descripcion: m.nombre as string,
        categoria: (m.tipo as string | null) ?? "Otros",
        familia: (m.familia as string | null) ?? "",
        espesor: m.espesor_mm ? Number(m.espesor_mm) : null,
        unidad: (m.unidad as string | null) ?? "Uni",
      })
    ),
    ...prods.map((p) =>
      armar({
        clave: `prod:${p.id}`,
        sku: p.sku as string | null,
        descripcion: p.descripcion as string,
        categoria: (p.familia as string | null) ?? "Productos",
        familia: (p.subfamilia as string | null) ?? "",
        espesor: null,
        unidad: "Uni",
      })
    ),
  ].sort((a, b) => a.categoria.localeCompare(b.categoria, "es") || a.descripcion.localeCompare(b.descripcion, "es", { numeric: true }));

  return { prov, idPais, etiquetaId: pais?.etiqueta_id ?? "RUT", items };
}
