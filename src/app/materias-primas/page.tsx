import { redirect } from "next/navigation";
import AccesoCostosProveedor from "@/components/AccesoCostosProveedor";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import GestorMateriasPrimas from "@/components/GestorMateriasPrimas";
import { conPais, contextoMercado, requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import type { ProveedorDeItem } from "@/components/ProveedoresDelItem";
import type { ReglaM3 } from "@/components/CamposMateria";

export default async function Pagina() {
  const v = await requerirVendedor();
  // Pantalla de administracion: contiene los costos de cada insumo. El RLS ya
  // lo impide a nivel de datos, pero se corta antes para no mostrar una tabla
  // vacia sin explicacion.
  if (!tienePerfilAdmin(v)) redirect("/");

  const supabase = await createClient();
  const { paises, esAdminGeneral, idPaisActivo } = await contextoMercado(v);
  const { data: materias } = await conPais(
    supabase.from("materias_primas").select("*"),
    idPaisActivo
  )
    .order("tipo")
    .order("nombre");

  // Etiquetas ya en uso, para sugerirlas al dar de alta: la etiqueta es la que
  // despues aparece en el nombre de cada panel, asi que dos variantes de la
  // misma dejarian nombres incoherentes.
  const etiquetas = [
    ...new Set(
      (materias ?? []).map((m) => (m.etiqueta as string | null) ?? "").filter(Boolean)
    ),
  ].sort();

  // Listas configurables del mercado activo. Si se mira "Todos" se juntan las
  // de los mercados visibles.
  const { data: listas } = await conPais(
    supabase.from("parametros_materia").select("clase, nombre"),
    idPaisActivo
  ).order("nombre");
  const de = (clase: string) => [
    ...new Set(
      (listas ?? []).filter((x) => x.clase === clase).map((x) => x.nombre as string)
    ),
  ].sort();

  // Proveedor preferente de cada insumo: el que define su costo.
  const { data: pref } = await supabase.rpc("preferentes_costos");
  const preferentes: Record<number, { proveedor: string; costo: number }> = {};
  for (const x of (pref ?? []) as { id_materia_prima: number | null; proveedor: string; costo: number | null }[]) {
    if (x.id_materia_prima != null && x.costo != null)
      preferentes[Number(x.id_materia_prima)] = { proveedor: x.proveedor, costo: Number(x.costo) };
  }

  // Los proveedores de cada insumo, para elegir el preferente con un check en la ficha.
  const { data: provItems } = await supabase
    .from("proveedor_items")
    .select("id, id_proveedor, id_materia_prima, costo, moneda, activo, es_preferente, entidades(razon_social)")
    .not("id_materia_prima", "is", null)
    .order("id");
  const proveedoresDe: Record<number, ProveedorDeItem[]> = {};
  for (const x of provItems ?? []) {
    const pr = Array.isArray(x.entidades) ? x.entidades[0] : x.entidades;
    const k = Number(x.id_materia_prima);
    (proveedoresDe[k] ??= []).push({
      id: Number(x.id),
      id_proveedor: Number(x.id_proveedor),
      proveedor: (pr as { razon_social?: string } | null)?.razon_social ?? "",
      costo: Number(x.costo),
      moneda: (x.moneda as string | null) ?? null,
      activo: Boolean(x.activo),
      preferente: Boolean(x.es_preferente),
    });
  }

  // Peso con que se cotiza el flete de cada insumo: el de la ficha o el calculado con la densidad.
  const pesoUsado: Record<number, { peso: number | null; origen: string }> = {};
  const { data: calc } = await supabase.rpc("logistica_catalogo");
  for (const c of (calc ?? []) as { clase: string; id: number; peso_kg: number | null; origen: string }[]) {
    if (c.clase === "materia") pesoUsado[Number(c.id)] = { peso: c.peso_kg == null ? null : Number(c.peso_kg), origen: c.origen };
  }

  // Reglas por m3 de los proveedores (de familia o de todo el proveedor): sugieren el valor del metro cubico.
  const { data: reglas } = await supabase
    .from("proveedor_reglas_costo")
    .select("id_proveedor, alcance, familia, valor_m3, entidades(nombre_referencia, id_pais)")
    .eq("metodo", "m3")
    .in("alcance", ["Proveedor", "Familia"]);
  const reglasM3: ReglaM3[] = (reglas ?? []).map((r) => {
    const e = (Array.isArray(r.entidades) ? r.entidades[0] : r.entidades) as { nombre_referencia?: string; id_pais?: number } | null;
    return {
      id_proveedor: Number(r.id_proveedor),
      proveedor: e?.nombre_referencia ?? "",
      alcance: r.alcance as ReglaM3["alcance"],
      familia: (r.familia as string | null) ?? null,
      valor_m3: Number(r.valor_m3),
      id_pais: e?.id_pais ?? null,
    };
  });

  // Proveedores activos para vincular un insumo nuevo desde su creacion.
  const { data: provs } = await supabase
    .from("entidades")
    .select("id_entidad, razon_social, nombre_referencia, id_pais, entidad_tipos!inner(tipo)")
    .eq("entidad_tipos.tipo", "proveedor")
    .eq("activo", true)
    .order("razon_social");
  const proveedoresLista = (provs ?? []).map((p) => ({
    id: Number(p.id_entidad),
    nombre: (p.nombre_referencia as string | null) || (p.razon_social as string),
    id_pais: (p.id_pais as number | null) ?? null,
  }));

  const { data: tipos } = await supabase
    .from("tipos_materia")
    .select("id, nombre, es_nucleo, es_cara, orden, activo")
    .eq("activo", true)
    .order("orden");

  return (
    <div className="min-h-screen">
      <Cabecera
        titulo="Materias primas"
        subtitulo="Insumos y sus costos netos; de aqui sale el costo de cada panel"
      />
      <div className="max-w-[120rem] mx-auto p-6 space-y-4">
        <BarraNavegacion>
          <AccesoCostosProveedor
            proveedores={idPaisActivo ? proveedoresLista.filter((p) => p.id_pais === idPaisActivo) : proveedoresLista}
          />
        </BarraNavegacion>
        <GestorMateriasPrimas
          materias={materias ?? []}
          etiquetas={de("Etiqueta").length ? de("Etiqueta") : etiquetas}
          familias={de("Familia")}
          unidades={de("Unidad")}
          tipos={tipos ?? []}
          paises={paises}
          esAdminGeneral={esAdminGeneral}
          preferentes={preferentes}
          proveedoresDe={proveedoresDe}
          pesoUsado={pesoUsado}
          reglasM3={reglasM3}
          proveedoresLista={proveedoresLista}
        />
      </div>
    </div>
  );
}
