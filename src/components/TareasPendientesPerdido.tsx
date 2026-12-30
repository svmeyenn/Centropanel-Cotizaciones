"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { cerrarTareas } from "@/app/leads/cierre-lead";

// Aviso en la ficha de un lead perdido que quedo con compromisos abiertos (se
// respondio que no, o entro por una importacion). Pregunta antes de cerrarlos.
export default function TareasPendientesPerdido({ idLead, n }: { idLead: number; n: number }) {
  const router = useRouter();
  const [preguntando, setPreguntando] = useState(false);
  const [error, setError] = useState("");
  const [pendiente, comenzar] = useTransition();

  function confirmar() {
    setError("");
    comenzar(async () => {
      const r = await cerrarTareas([idLead]);
      if ("error" in r) return setError(r.error);
      router.refresh();
    });
  }

  return (
    <div className="rounded border border-dorado-osc bg-crema px-3 py-2 text-xs space-y-1.5">
      <p>
        Este lead esta perdido y tiene <b>{n}</b> compromiso(s) abierto(s).{" "}
        {!preguntando && (
          <button type="button" onClick={() => setPreguntando(true)} className="text-verde underline">
            Cerrarlos
          </button>
        )}
      </p>
      {preguntando && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">¿Seguro que quiere cerrarlos?</span>
          <button
            type="button"
            onClick={confirmar}
            disabled={pendiente}
            className="bg-verde text-white font-semibold px-2.5 py-0.5 rounded disabled:opacity-50"
          >
            {pendiente ? "Cerrando..." : "Sí, cerrarlos"}
          </button>
          <button
            type="button"
            onClick={() => setPreguntando(false)}
            disabled={pendiente}
            className="text-gray-600 underline"
          >
            No
          </button>
        </div>
      )}
      {error && <p className="text-red-600" role="alert">{error}</p>}
    </div>
  );
}
