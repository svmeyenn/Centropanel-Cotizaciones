import { requerirVendedor } from "@/lib/sesion";
import { leerGuiaDoc } from "@/lib/guiaDoc";
import { archivoGuiaDespachoPdf } from "@/lib/pdf/GuiaDespachoPdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; idDespacho: string }> }
) {
  await requerirVendedor();
  const { id, idDespacho } = await params;
  const idPedido = Number(id);
  const idDesp = Number(idDespacho);
  if (!Number.isFinite(idPedido) || !Number.isFinite(idDesp)) return new Response("No encontrado", { status: 404 });

  const doc = await leerGuiaDoc(idPedido, idDesp);
  if (!doc) return new Response("No encontrado", { status: 404 });

  const datos = await archivoGuiaDespachoPdf(doc.d, doc.p);
  // El numero de guia lo escribe una persona: fuera todo lo que rompa la cabecera.
  const nombre = `Guia ${doc.d.numero}.pdf`.replace(/[^\w .-]/g, "-");

  return new Response(new Uint8Array(datos), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${nombre}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
