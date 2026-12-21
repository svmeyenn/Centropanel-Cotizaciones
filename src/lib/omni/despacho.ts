// WP-C6: despacho de los canales de servidor (WhatsApp oficial, Messenger, Instagram, correo).
// Solo servidor, con rol de servicio (igual que metaIngreso.ts). Toma trabajo con la RPC
// omni_tomar_salida_servidor (lease de 2 min) y confirma cada envio con omni_confirmar_salida.
import { createClient } from "@supabase/supabase-js";
import { ESQUEMA } from "@/lib/supabase/esquema";
import { paginas } from "@/lib/metaIngreso";
import { enviarFila, type DepsEnvio, type FilaSalida } from "./despachoNucleo.ts";

function servicio() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
    db: { schema: ESQUEMA },
  });
}

// El tick no hace nada si ninguno de los canales de servidor esta encendido.
export async function canalesDeServidorActivos(): Promise<boolean> {
  const sb = servicio();
  const { data, error } = await sb
    .from("omni_config" as never)
    .select("clave, valor")
    .in("clave", ["flag.cloud_api", "flag.meta_dm", "flag.correo_entrante"]);
  if (error) return false;
  return ((data ?? []) as unknown as { valor: unknown }[]).some((f) => f.valor === true);
}

export async function despacharPendientes(max = 25): Promise<{ enviados: number; fallidos: number; reintentos: number }> {
  const sb = servicio();
  const { data, error } = await sb.rpc("omni_tomar_salida_servidor" as never, { p_max: max } as never);
  if (error) throw new Error(error.message);
  const filas = (data ?? []) as unknown as FilaSalida[];
  const cuenta = { enviados: 0, fallidos: 0, reintentos: 0 };
  if (filas.length === 0) return cuenta;

  let tokens: Map<string, string> | null = null;
  const deps: DepsEnvio = {
    graphVersion: process.env.META_GRAPH_VERSION || "v23.0",
    urlFirmada: async (bucket, ruta) => {
      const { data: f, error: e } = await sb.storage.from(bucket).createSignedUrl(ruta, 600);
      if (e || !f) throw new Error(e?.message ?? "No se pudo firmar el adjunto.");
      return f.signedUrl;
    },
    tokenPagina: async (idPagina) => {
      if (!tokens) {
        tokens = new Map();
        for (const p of await paginas()) tokens.set(p.id, p.access_token);
      }
      return tokens.get(idPagina) ?? null;
    },
  };

  for (const fila of filas) {
    const r = await enviarFila(fila, deps);
    const args =
      r.estado === "enviado"
        ? { p_salida: fila.id_salida, p_ok: true, p_id_externo: r.idExterno, p_partes: r.partes }
        : { p_salida: fila.id_salida, p_ok: false, p_error: r.error, p_reintentar: r.estado === "reintentar" };
    const { error: ec } = await sb.rpc("omni_confirmar_salida" as never, args as never);
    if (ec) throw new Error(ec.message);
    if (r.estado === "enviado") cuenta.enviados++;
    else if (r.estado === "reintentar") cuenta.reintentos++;
    else cuenta.fallidos++;
  }
  return cuenta;
}
