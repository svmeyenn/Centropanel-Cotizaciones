"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ESQUEMA } from "@/lib/supabase/esquema";

export type EventoOmni = {
  evento: "mensaje_entrante" | "mensaje_nuevo" | "mensaje_estado" | "conversacion" | "salida";
  conv?: string;
  msg?: string;
  estado?: string;
};

// Aviso en vivo de la bandeja: un canal privado de Supabase Realtime por
// vendedor. El aviso no lleva el contenido del mensaje, solo cual cambio; quien
// lo recibe lo lee con sus propios permisos.
export function useOmniEnVivo(idVendedor: number, alEvento: (e: EventoOmni) => void): { conectado: boolean } {
  const [conectado, setConectado] = useState(false);
  const cb = useRef(alEvento);
  cb.current = alEvento;

  useEffect(() => {
    const sb = createClient();
    let cerrado = false;
    const canal = sb.channel(`omni:${ESQUEMA}:v:${idVendedor}`, { config: { private: true } });
    (async () => {
      await sb.realtime.setAuth();
      if (cerrado) return;
      canal
        .on("broadcast", { event: "*" }, ({ event, payload }) => cb.current({ evento: event as EventoOmni["evento"], ...(payload as object) }))
        .subscribe((status) => setConectado(status === "SUBSCRIBED"));
    })();
    return () => {
      cerrado = true;
      void sb.removeChannel(canal);
    };
  }, [idVendedor]);

  return { conectado };
}
