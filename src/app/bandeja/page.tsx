import { redirect } from "next/navigation";
import Cabecera from "@/components/Cabecera";
import Bandeja from "@/components/omni/Bandeja";
import { puedeVerRuta } from "@/lib/menu";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { bandejaActiva, salidaWebActiva } from "@/lib/omni/flags";
import { listarConversaciones } from "./acciones";

export const metadata = { title: "Bandeja" };
export const dynamic = "force-dynamic";

// Todas las conversaciones con los leads, de todos los canales, en un solo lugar.
// Mientras el interruptor no este encendido, la pantalla no existe.
export default async function Pagina() {
  const v = await requerirVendedor();
  if (!puedeVerRuta(v, "/bandeja") || !(await bandejaActiva())) redirect("/");

  const [lista, salidaWeb, { data: vend }] = await Promise.all([
    listarConversaciones({ vista: "mias", estado: "abierta" }),
    salidaWebActiva(),
    (await createClient()).from("vendedores").select("id, nombre").eq("activo", true).order("nombre"),
  ]);

  return (
    <div className="min-h-screen">
      <Cabecera titulo="BANDEJA" subtitulo="Conversaciones con los leads, de todos los canales" />
      <div className="max-w-[120rem] mx-auto p-4">
        <Bandeja
          yo={{ id: v.id, nombre: v.nombre, cargo: v.cargo ?? null, email: v.email ?? "", telefono: v.telefono ?? null }}
          puedeVerTodas={tienePerfilAdmin(v)}
          salidaWeb={salidaWeb}
          vendedores={(vend ?? []) as { id: number; nombre: string }[]}
          filasIniciales={lista.ok ? lista.filas : []}
          hayMasInicial={lista.ok ? lista.hayMas : false}
        />
        {!lista.ok && <p role="alert" className="mt-3 text-sm text-red-700">{lista.mensaje}</p>}
      </div>
    </div>
  );
}
