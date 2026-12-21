"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { iniciarConversacion, registrarNotaOLlamada } from "@/app/bandeja/acciones";

export type CanalElegible = { id: string; etiqueta: string };

// Botones de la ficha 360: escribir por un canal, registrar una llamada o agregar una nota.
export default function AccionesLead360({
  idLead,
  canales,
  puedeEscribir,
  salidaWeb,
}: {
  idLead: number;
  canales: CanalElegible[];
  puedeEscribir: boolean;
  salidaWeb: boolean;
}) {
  const router = useRouter();
  const [canal, setCanal] = useState(canales[0]?.id ?? "");
  const [panel, setPanel] = useState<"nota" | "llamada" | null>(null);
  const [texto, setTexto] = useState("");
  const [resultado, setResultado] = useState<"contesto" | "no_contesto" | "buzon">("contesto");
  const [error, setError] = useState<string | null>(null);
  const [ocupado, empezar] = useTransition();

  if (!puedeEscribir) return null;

  function escribir() {
    setError(null);
    empezar(async () => {
      const r = await iniciarConversacion(idLead, canal);
      if (!r.ok || !r.idConversacion) return setError(r.mensaje ?? "No se pudo abrir la conversación.");
      router.push(`/bandeja?c=${r.idConversacion}`);
    });
  }

  function guardar() {
    if (!panel) return;
    setError(null);
    empezar(async () => {
      const r = await registrarNotaOLlamada({ idLead, tipo: panel, texto, ...(panel === "llamada" ? { resultado } : {}) });
      if (!r.ok) return setError(r.mensaje ?? "No se pudo guardar.");
      setTexto("");
      setPanel(null);
      router.refresh();
    });
  }

  const boton = "px-2.5 py-1 rounded border text-xs font-medium disabled:opacity-50";
  return (
    <div className="px-3 py-2 border-b border-gray-100 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {salidaWeb && canales.length > 0 && (
          <>
            <label className="sr-only" htmlFor="canal-lead">Canal</label>
            <select
              id="canal-lead"
              value={canal}
              onChange={(e) => setCanal(e.target.value)}
              className="border border-gray-300 rounded px-2 py-1 text-xs bg-white"
            >
              {canales.map((c) => <option key={c.id} value={c.id}>{c.etiqueta}</option>)}
            </select>
            <button type="button" onClick={escribir} disabled={ocupado || !canal} className={`${boton} bg-verde text-white border-verde`}>
              Escribir
            </button>
          </>
        )}
        <button type="button" onClick={() => setPanel(panel === "llamada" ? null : "llamada")} className={`${boton} border-gray-300 bg-white`}>
          Registrar llamada
        </button>
        <button type="button" onClick={() => setPanel(panel === "nota" ? null : "nota")} className={`${boton} border-gray-300 bg-white`}>
          Agregar nota
        </button>
      </div>
      {panel && (
        <div className="space-y-2">
          {panel === "llamada" && (
            <select value={resultado} onChange={(e) => setResultado(e.target.value as typeof resultado)} className="border border-gray-300 rounded px-2 py-1 text-xs bg-white">
              <option value="contesto">Contestó</option>
              <option value="no_contesto">No contestó</option>
              <option value="buzon">Buzón de voz</option>
            </select>
          )}
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder={panel === "llamada" ? "¿Qué se habló?" : "Escribe la nota"}
            className="w-full border border-gray-300 rounded px-2 py-1 text-xs"
          />
          <button type="button" onClick={guardar} disabled={ocupado || !texto.trim()} className={`${boton} bg-verde text-white border-verde`}>
            {ocupado ? "Guardando…" : "Guardar"}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}
