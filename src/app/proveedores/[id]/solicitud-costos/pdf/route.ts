import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { leerParametros } from "@/lib/parametros";
import { leerItemsSolicitud } from "@/lib/solicitudCostos";
import { archivoSolicitudCostosPdf } from "@/lib/pdf/ComprasPdf";

// El PDF que se le manda al proveedor para que actualice sus costos. La pantalla solo envia las claves
// elegidas: descripciones y costos se leen de la base.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) return new Response("No autorizado", { status: 403 });
  const { id } = await params;
  const datos = await leerItemsSolicitud(Number(id));
  if (!datos) return new Response("No encontrado", { status: 404 });

  const form = await req.formData();
  const claves = new Set(form.getAll("item").map(String));
  const items = datos.items.filter((i) => claves.has(i.clave));
  if (!items.length) return new Response("No hay items elegidos", { status: 400 });

  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: "America/Santiago" });
  const folio = `SAC-${id}-${hoy.replaceAll("-", "")}`;
  const { prov } = datos;
  const pdf = await archivoSolicitudCostosPdf(
    {
      folio,
      fecha: hoy,
      etiquetaId: datos.etiquetaId,
      proveedor: {
        nombre: prov.razon_social as string,
        rut: prov.rut as string | null,
        contacto: prov.contacto as string | null,
        email: prov.email as string | null,
        telefono: prov.telefono as string | null,
        direccion: prov.direccion as string | null,
      },
      emisor: { nombre: v.nombre, cargo: v.cargo, email: v.email, telefono: v.telefono },
      conCosto: form.get("conCosto") === "on",
      plazo: String(form.get("plazo") ?? "") || null,
      notas: String(form.get("notas") ?? "").trim() || null,
      items,
    },
    await leerParametros(datos.idPais)
  );
  const nombre = (prov.razon_social as string)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
  const archivo = `Actualiz_Costo_${nombre}_${hoy.split("-").reverse().join("-")}.pdf`;
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${archivo}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
