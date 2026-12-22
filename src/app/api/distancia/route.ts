import { requerirVendedor, contextoMercado } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { distanciaDesdeBodega } from "@/lib/distancia";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Consultas por persona y por minuto. Vive en la memoria de cada instancia: es
// un freno contra un campo que consulta sin parar; el tope real es la cuota
// que se fija en Google Cloud.
const POR_MINUTO = 30;
const recientes = new Map<number, number[]>();

function demasiadas(id: number): boolean {
  const ahora = Date.now();
  const lista = (recientes.get(id) ?? []).filter((t) => ahora - t < 60_000);
  lista.push(ahora);
  recientes.set(id, lista);
  return lista.length > POR_MINUTO;
}

// POST { destino, idPais } -> { estado, km?, minutos? }
// El origen no viene del navegador: es la bodega del pais, en Parametros.
export async function POST(pedido: Request) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !v.puede_editar)
    return Response.json({ estado: "error", mensaje: "Sin permiso." }, { status: 403 });

  let cuerpo: { destino?: unknown; idPais?: unknown };
  try {
    cuerpo = await pedido.json();
  } catch {
    return Response.json({ estado: "error" }, { status: 400 });
  }
  const destino = typeof cuerpo.destino === "string" ? cuerpo.destino.trim() : "";
  const idPais = Number(cuerpo.idPais);
  if (destino.length < 3 || destino.length > 200 || (idPais !== 1 && idPais !== 2))
    return Response.json({ estado: "error" }, { status: 400 });

  // Solo los mercados que la persona alcanza.
  const { accesibles } = await contextoMercado(v);
  if (!accesibles.some((p) => p.id === idPais))
    return Response.json({ estado: "error" }, { status: 403 });

  if (demasiadas(v.id)) return Response.json({ estado: "cuota" }, { status: 429 });

  const supabase = await createClient();
  const { data } = await supabase
    .from("parametros")
    .select("valor_texto")
    .eq("clave", "BodegaDireccion")
    .eq("id_pais", idPais)
    .maybeSingle();
  const origen = (data?.valor_texto as string | null) ?? "";

  const r = await distanciaDesdeBodega(origen, destino, idPais);
  return Response.json({ ...r, origen });
}
