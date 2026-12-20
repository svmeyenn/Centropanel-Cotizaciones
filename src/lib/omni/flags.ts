import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

// Interruptores de la bandeja omnicanal (tabla omni_config). Un interruptor
// apagado --o una base que todavia no tiene las tablas-- deja el sistema
// exactamente como estaba: por eso cualquier error se lee como "apagado".
export const leerFlag = cache(async function leerFlag(clave: string): Promise<boolean> {
  try {
    const sb = await createClient();
    const { data, error } = await (sb as unknown as {
      from(t: string): { select(c: string): { eq(c: string, v: string): { maybeSingle(): Promise<{ data: { valor: unknown } | null; error: unknown }> } } };
    })
      .from("omni_config")
      .select("valor")
      .eq("clave", clave)
      .maybeSingle();
    if (error) return false;
    return data?.valor === true;
  } catch {
    return false;
  }
});

export const bandejaActiva = () => leerFlag("flag.bandeja_web");
export const salidaWebActiva = () => leerFlag("flag.salida_web");
