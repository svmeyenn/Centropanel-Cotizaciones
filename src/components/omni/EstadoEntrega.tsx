"use client";

import { ETIQUETA_ENTREGA, type MensajeVista } from "@/lib/omni/tipos";

// Estado de un mensaje nuestro, con sus botones cuando algo salio mal.
export default function EstadoEntrega({
  m,
  ocupado,
  onReintentar,
  onCancelar,
}: {
  m: Pick<MensajeVista, "id" | "estado" | "error" | "direccion">;
  ocupado: boolean;
  onReintentar: (id: string) => void;
  onCancelar: (id: string) => void;
}) {
  // Siempre va sobre la burbuja verde de lo que enviamos.
  if (m.direccion !== "saliente") return null;
  const texto = ETIQUETA_ENTREGA[m.estado];
  if (!texto) return null;
  const mal = m.estado === "fallido" || m.estado === "desconocido";
  return (
    <span className="inline-flex items-center gap-2 text-[11px]">
      <span
        title={m.error ?? undefined}
        className={mal ? "text-red-700 font-semibold" : m.estado === "leido" ? "text-white font-bold" : "text-white/80"}
      >
        {texto}
      </span>
      {mal && (
        <button type="button" disabled={ocupado} onClick={() => onReintentar(m.id)} className="underline text-red-700 font-semibold disabled:opacity-50">
          Reintentar
        </button>
      )}
      {m.estado === "en_cola" && (
        <button type="button" disabled={ocupado} onClick={() => onCancelar(m.id)} className="underline text-white font-semibold disabled:opacity-50">
          Cancelar
        </button>
      )}
    </span>
  );
}
