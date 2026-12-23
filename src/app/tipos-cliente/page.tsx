import { redirect } from "next/navigation";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import GestorTiposCliente from "@/components/GestorTiposCliente";
import { puedeVerRuta } from "@/lib/menu";
import { requerirVendedor } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Tipos de cliente" };
export const dynamic = "force-dynamic";

export default async function Pagina() {
  const v = await requerirVendedor();
  if (!puedeVerRuta(v, "/tipos-cliente")) redirect("/");

  const supabase = await createClient();
  const { data } = await supabase.from("tipos_cliente").select("id, nombre, activo").order("nombre");

  return (
    <div className="min-h-screen">
      <Cabecera titulo="TIPOS DE CLIENTE" subtitulo="Las marcas que se le pueden poner a un cliente" />
      <div className="max-w-3xl mx-auto p-4 space-y-3">
        <BarraNavegacion />
        <GestorTiposCliente tipos={(data ?? []).map((t) => ({ ...t, id: Number(t.id) }))} />
      </div>
    </div>
  );
}
