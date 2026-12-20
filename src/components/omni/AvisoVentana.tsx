"use client";

import { minutosRestantesVentana, ventanaAbierta } from "@/lib/omni/normalizar";
import type { CanalTipo } from "@/lib/omni/tipos";

// Avisos de la ventana de respuesta: WhatsApp oficial pide plantilla pasadas 24 h;
// Messenger e Instagram dejan responder hasta 7 dias marcando la atencion como
// de una persona.
export default function AvisoVentana({
  canal,
  ultimoEntrante,
  onElegirPlantilla,
}: {
  canal: CanalTipo;
  ultimoEntrante: string | null;
  onElegirPlantilla: () => void;
}) {
  if (canal === "whatsapp_cloud") {
    if (!ventanaAbierta(ultimoEntrante)) {
      return (
        <div role="status" className="bg-celeste border border-celeste-borde text-negro text-xs rounded px-3 py-2 flex flex-wrap items-center gap-3">
          <span>Pasaron más de 24 horas desde el último mensaje del cliente. WhatsApp solo permite enviar una plantilla aprobada.</span>
          <button type="button" onClick={onElegirPlantilla} className="bg-verde text-white font-semibold px-2.5 py-1 rounded">
            Elegir plantilla
          </button>
        </div>
      );
    }
    const min = minutosRestantesVentana(ultimoEntrante);
    if (min > 0 && min < 120)
      return (
        <p role="status" className="text-xs text-dorado-osc font-semibold">
          La ventana de respuesta se cierra en {min} min.
        </p>
      );
    return null;
  }
  if ((canal === "messenger" || canal === "instagram") && !ventanaAbierta(ultimoEntrante) && ventanaAbierta(ultimoEntrante, Date.now(), 24 * 7)) {
    return (
      <p role="status" className="text-xs text-dorado-osc font-semibold">
        Respuesta fuera de las 24 horas: se enviará marcada como atención de una persona (Meta lo permite hasta 7 días).
      </p>
    );
  }
  return null;
}
