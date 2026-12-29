import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import SolicitudCostos from "@/components/SolicitudCostos";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { leerItemsSolicitud } from "@/lib/solicitudCostos";

export const metadata = { title: "Solicitar actualizacion de costos" };
export const dynamic = "force-dynamic";

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) redirect("/");

  const id = Number((await params).id);
  if (!Number.isFinite(id)) notFound();
  const datos = await leerItemsSolicitud(id);
  if (!datos) notFound();

  return (
    <div className="min-h-screen">
      <Cabecera titulo={datos.prov.razon_social as string} subtitulo="Solicitar actualizacion de costos al proveedor" />
      <div className="max-w-screen-2xl mx-auto p-6 space-y-4">
        <BarraNavegacion volverA={`/proveedores/${id}`}>
          <Link href={`/proveedores/${id}`} className="border border-verde bg-white text-verde text-xs font-semibold px-2.5 py-1 rounded">
            Maestra del proveedor
          </Link>
          <Link href={`/proveedores/${id}/costos`} className="bg-dorado-osc text-white text-xs font-semibold px-2.5 py-1 rounded">
            Actualizar costos
          </Link>
        </BarraNavegacion>
        <SolicitudCostos idProveedor={id} items={datos.items} />
      </div>
    </div>
  );
}
