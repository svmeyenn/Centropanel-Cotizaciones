"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Ventana from "@/components/Ventana";

const ROTULO = "block text-[11px] font-semibold text-dorado-osc uppercase tracking-wide mb-0.5";
const CAMPO = "border border-gray-300 rounded px-2 py-1 text-xs w-full bg-white focus-visible:ring-2 focus-visible:ring-verde";
const BTN = "border border-gray-300 bg-white text-gray-800 text-[11px] font-semibold px-3 py-1 rounded min-h-[44px] disabled:opacity-40";
const BTN_ROJO = "border border-red-300 bg-white text-red-700 text-[11px] font-semibold px-3 py-1 rounded min-h-[44px] disabled:opacity-40";

// Confirmacion de quitar un proveedor de una necesidad o de una sola solicitud: pide el motivo,
// avisa que no se puede deshacer y deja el error de la base visible sin cerrar la ventana.
export default function VentanaQuitarProveedor({
  proveedor,
  donde,
  nPrecios = 0,
  onCerrar,
  onConfirmar,
}: {
  proveedor: string;
  donde: string; // "NM-00008" o "SC-00003"
  nPrecios?: number;
  onCerrar: () => void;
  onConfirmar: (motivo: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  const origen = useRef<Element | null>(null);

  // El foco vuelve al boton que abrio la ventana.
  useEffect(() => {
    origen.current = document.activeElement;
    return () => {
      if (origen.current instanceof HTMLElement) origen.current.focus();
    };
  }, []);

  const valido = motivo.trim().length >= 5;

  return (
    <Ventana titulo={`Quitar ${proveedor} de ${donde}`} onCerrar={onCerrar} ancho="max-w-lg">
      <div className="space-y-3 text-xs">
        <p className="text-gray-700">
          Se borra la invitacion y lo que se le asigno en {donde}. No se puede deshacer.
          {nPrecios > 0 && (
            <strong className="block mt-1 text-red-700">
              Ya cotizo: se borran sus {nPrecios} precios cotizados (quedan guardados en la bitacora).
            </strong>
          )}
        </p>
        <div>
          <label htmlFor="quitar-motivo" className={ROTULO}>Motivo (obligatorio)</label>
          <textarea
            id="quitar-motivo"
            className={CAMPO}
            rows={3}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            aria-describedby={error ? "quitar-error" : undefined}
            autoFocus
          />
          <p className="text-[11px] text-gray-600 mt-0.5">Al menos 5 caracteres.</p>
        </div>
        <div className="flex flex-wrap items-center gap-3 pt-1">
          <button type="button" className={BTN} onClick={onCerrar}>Cancelar</button>
          <button
            type="button"
            className={BTN_ROJO}
            disabled={pendiente || !valido}
            onClick={() => {
              setError(null);
              empezar(async () => {
                const r = await onConfirmar(motivo.trim());
                if (!r.ok) setError(r.error ?? "No se pudo quitar.");
              });
            }}
          >
            {pendiente ? "Quitando..." : "Quitar proveedor"}
          </button>
        </div>
        {error && (
          <p id="quitar-error" role="alert" className="text-red-700 font-semibold">{error}</p>
        )}
      </div>
    </Ventana>
  );
}
