import { avisoDeFormulario, ingresar, paginas, paisDe, todos, type LeadFormulario } from "@/lib/metaIngreso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// Tarea diaria (vercel.json): vuelve a pedir los formularios de los ultimos tres
// dias por si algun aviso no llego. Lo que ya entro no se repite. Los mensajes
// no se pueden recuperar asi.
export async function GET(pedido: Request) {
  const secreto = process.env.CRON_SECRET;
  if (!secreto || pedido.headers.get("authorization") !== `Bearer ${secreto}`)
    return new Response("No autorizado", { status: 401 });
  if (!process.env.META_ACCESS_TOKEN) return Response.json({ sinConfigurar: true });

  const desde = Math.floor(Date.now() / 1000) - 3 * 86400;
  const filtro = encodeURIComponent(JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: desde }]));
  const cuenta: Record<string, number> = {};
  const fallos: string[] = [];

  for (const p of await paginas()) {
    try {
      const formularios = await todos<{ id: string; name?: string }>(
        `${p.id}/leadgen_forms?fields=id,name&limit=100`,
        p.access_token
      );
      for (const f of formularios) {
        const leads = await todos<LeadFormulario>(
          `${f.id}/leads?fields=id,created_time,platform,field_data&filtering=${filtro}&limit=100`,
          p.access_token
        );
        for (const l of leads) {
          const r = await ingresar(avisoDeFormulario(l, f.name, paisDe(p.id)));
          cuenta[r] = (cuenta[r] ?? 0) + 1;
        }
      }
    } catch (e) {
      // Una pagina sin permiso no detiene a las demas.
      console.error("meta respaldo", p.id, e);
      fallos.push(p.id);
    }
  }
  return Response.json({ ...cuenta, fallos }, { status: fallos.length ? 500 : 200 });
}
