import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import MaestraProveedor, {
  type Candidato,
  type ItemMaestra,
} from "@/components/MaestraProveedor";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { uno } from "@/lib/relaciones";

export const dynamic = "force-dynamic";

export default async function Pagina({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) redirect("/");

  const { id: idTexto } = await params;
  const id = Number(idTexto);
  if (!Number.isFinite(id)) notFound();

  const supabase = await createClient();
  const [{ data: prov }, { data: items }, { data: materias }, { data: productos }] =
    await Promise.all([
      supabase.from("entidades").select("*, paises(etiqueta_id, moneda_base)").eq("id_entidad", id).single(),
      supabase
        .from("proveedor_items")
        .select(
          "id, codigo, costo, activo, moneda, es_preferente, id_materia_prima, id_producto, materias_primas(nombre, tipo, sku), productos(descripcion, familia, sku)"
        )
        .eq("id_proveedor", id),
      supabase
        .from("materias_primas")
        .select("id, nombre, tipo, sku")
        .eq("activo", true)
        .order("tipo")
        .order("nombre"),
      // Los paneles no se compran: se fabrican con las materias primas de
      // arriba; un producto de reventa se compra como la materia prima que lo
      // origina. A un proveedor solo se le pide lo que efectivamente vende.
      supabase
        .from("productos")
        .select("id, descripcion, familia, sku")
        .eq("activo", true)
        .neq("tipo", "Panel SIP")
        .neq("tipo", "Reventa")
        .neq("familia", "Servicios")
        .order("familia")
        .order("descripcion"),
    ]);

  if (!prov) notFound();

  const monedaMercado = uno<{ moneda_base: string }>(prov.paises)?.moneda_base ?? "CLP";

  // Los demas proveedores de lo mismo, para ver lado a lado quien es el preferente
  // y cuanto cobra cada uno.
  const idsMp = (items ?? []).map((it) => it.id_materia_prima as number | null).filter((x): x is number => x != null);
  const idsProd = (items ?? []).map((it) => it.id_producto as number | null).filter((x): x is number => x != null);
  type Otro = {
    id_materia_prima: number | null;
    id_producto: number | null;
    costo: number;
    moneda: string | null;
    es_preferente: boolean;
    entidades: { razon_social: string } | { razon_social: string }[] | null;
  };
  const [{ data: otrosMp }, { data: otrosProd }] = await Promise.all([
    idsMp.length
      ? supabase
          .from("proveedor_items")
          .select("id_materia_prima, id_producto, costo, moneda, es_preferente, entidades(razon_social)")
          .in("id_materia_prima", idsMp)
          .neq("id_proveedor", id)
      : Promise.resolve({ data: [] as Otro[] }),
    idsProd.length
      ? supabase
          .from("proveedor_items")
          .select("id_materia_prima, id_producto, costo, moneda, es_preferente, entidades(razon_social)")
          .in("id_producto", idsProd)
          .neq("id_proveedor", id)
      : Promise.resolve({ data: [] as Otro[] }),
  ]);
  const otros = [...((otrosMp ?? []) as unknown as Otro[]), ...((otrosProd ?? []) as unknown as Otro[])];

  const filas: ItemMaestra[] = (items ?? []).map((it) => {
    const mp = uno<{ nombre: string; tipo: string; sku: string | null }>(it.materias_primas);
    const pr = uno<{ descripcion: string; familia: string | null; sku: string | null }>(it.productos);
    return {
      id: Number(it.id),
      sku: mp?.sku ?? pr?.sku ?? null,
      descripcion: mp?.nombre ?? pr?.descripcion ?? "",
      grupo: mp ? `Materia prima - ${mp.tipo}` : (pr?.familia ?? "Productos"),
      codigo: it.codigo as string | null,
      costo: Number(it.costo),
      activo: Boolean(it.activo),
      moneda: (it.moneda as string | null) ?? null,
      preferente: Boolean(it.es_preferente),
      otros: otros
        .filter((o) =>
          it.id_materia_prima != null
            ? o.id_materia_prima === it.id_materia_prima
            : o.id_producto === it.id_producto
        )
        .map((o) => ({
          proveedor: uno<{ razon_social: string }>(o.entidades)?.razon_social ?? "",
          costo: Number(o.costo),
          moneda: o.moneda ?? monedaMercado,
          preferente: Boolean(o.es_preferente),
        })),
    };
  });

  const yaEsta = new Set(
    (items ?? []).map((it) =>
      it.id_materia_prima ? `mp:${it.id_materia_prima}` : `prod:${it.id_producto}`
    )
  );

  const candidatos: Candidato[] = [
    ...(materias ?? []).map((m) => ({
      clave: `mp:${m.id}`,
      etiqueta: m.sku ? `${m.sku} · ${m.nombre}` : (m.nombre as string),
      grupo: `Materia prima - ${m.tipo}`,
    })),
    ...(productos ?? []).map((p) => ({
      clave: `prod:${p.id}`,
      etiqueta: p.sku ? `${p.sku} · ${p.descripcion}` : (p.descripcion as string),
      grupo: (p.familia as string | null) ?? "Productos",
    })),
  ].filter((c) => !yaEsta.has(c.clave));

  return (
    <div className="min-h-screen">
      <Cabecera
        titulo={prov.razon_social as string}
        subtitulo="Maestra del proveedor: que vende y a que costo"
      />
      <div className="max-w-screen-2xl mx-auto p-6 space-y-4">
        <BarraNavegacion volverA="/proveedores">
          <Link
            href="/proveedores"
            className="border border-verde bg-white text-verde text-xs font-semibold px-2.5 py-1 rounded"
          >
            Todos los proveedores
          </Link>
          <Link
            href={`/proveedores/${id}/costos`}
            className="bg-dorado-osc text-white text-xs font-semibold px-2.5 py-1 rounded"
          >
            Actualizar costos
          </Link>
          <Link
            href={`/proveedores/${id}/solicitud-costos`}
            className="bg-white border border-gray-300 text-gray-800 text-xs font-semibold px-2.5 py-1 rounded"
          >
            Solicitar actualizacion de costos
          </Link>
          <Link
            href={`/proveedores/${id}/calculo`}
            className="bg-white border border-gray-300 text-gray-800 text-xs font-semibold px-2.5 py-1 rounded"
          >
            Cálculo del costo (m³ / SKU)
          </Link>
        </BarraNavegacion>

        <div className="bg-white border border-gray-200 rounded p-4 text-sm grid md:grid-cols-4 gap-3">
          <Dato
            titulo={uno<{ etiqueta_id: string }>(prov.paises)?.etiqueta_id ?? "RUT"}
            valor={(prov.rut as string) ?? "--"}
          />
          <Dato titulo="Contacto" valor={(prov.contacto as string) ?? "--"} />
          <Dato titulo="Correo" valor={(prov.email as string) ?? "--"} />
          <Dato titulo="Teléfono" valor={(prov.telefono as string) ?? "--"} />
        </div>

        <MaestraProveedor
          idProveedor={id}
          monedaMercado={monedaMercado}
          items={filas}
          candidatos={candidatos}
        />
      </div>
    </div>
  );
}

function Dato({ titulo, valor }: { titulo: string; valor: string }) {
  return (
    <div className="bg-gray-50 rounded p-3">
      <div className="text-xs text-gray-500">{titulo}</div>
      <div className="font-semibold text-gray-800">{valor}</div>
    </div>
  );
}
