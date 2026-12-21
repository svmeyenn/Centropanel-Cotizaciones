import { canalesDeServidorActivos, despacharPendientes } from "@/lib/omni/despacho";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Lo llama el cron de Supabase cada minuto (pg_net, con el secreto en Vault). Despacha lo que
// esta en cola en los canales de servidor. Sin CRON_SECRET correcto no hace nada; con todos los
// canales de servidor apagados tampoco.
async function tick(pedido: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || pedido.headers.get("authorization") !== `Bearer ${secreto}`)
    return new Response("No autorizado", { status: 401 });
  try {
    if (!(await canalesDeServidorActivos())) return Response.json({ activo: false });
    return Response.json({ activo: true, ...(await despacharPendientes(25)) });
  } catch (e) {
    console.error("omni tick", e);
    return Response.json({ error: e instanceof Error ? e.message : "Error" }, { status: 500 });
  }
}

export const GET = tick;
export const POST = tick;
