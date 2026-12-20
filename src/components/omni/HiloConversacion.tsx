"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { ETIQUETA_CANAL, type DetalleConversacion, type MensajeVista } from "@/lib/omni/tipos";
import EstadoEntrega from "@/components/omni/EstadoEntrega";
import { decidirContacto } from "@/app/bandeja/acciones";

const dia = (iso: string) => new Date(iso).toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" });
const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-CL", { hour: "2-digit", minute: "2-digit", hour12: false });

export default function HiloConversacion({
  conv,
  mensajes,
  hayMas,
  ocupado,
  onMas,
  onReintentar,
  onCancelar,
  onCambio,
}: {
  conv: DetalleConversacion;
  mensajes: MensajeVista[];
  hayMas: boolean;
  ocupado: boolean;
  onMas: () => void;
  onReintentar: (id: string) => void;
  onCancelar: (id: string) => void;
  onCambio: () => void;
}) {
  const fin = useRef<HTMLDivElement>(null);
  const ultimoId = mensajes[mensajes.length - 1]?.id;
  useEffect(() => {
    fin.current?.scrollIntoView({ block: "end" });
  }, [conv.id, ultimoId]);

  const [candidatos, setCandidatos] = useState<{ id: number; nombre: string }[]>([]);
  const [errAmb, setErrAmb] = useState<string | null>(null);
  const ambigua = conv.identidad.estado === "ambigua" && conv.identidad.candidatos.length > 1;
  useEffect(() => {
    if (!ambigua) return;
    createClient().from("clientify_contactos").select("id_clientify, nombre_completo").in("id_clientify", conv.identidad.candidatos).then(({ data }) =>
      setCandidatos(((data ?? []) as { id_clientify: number; nombre_completo: string | null }[]).map((c) => ({ id: c.id_clientify, nombre: c.nombre_completo || `Lead ${c.id_clientify}` })))
    );
  }, [ambigua, conv.identidad.candidatos]);

  let diaActual = "";
  return (
    <div className="flex-1 min-h-0 flex flex-col">
      {ambigua && (
        <div role="group" aria-label="Contacto ambiguo" className="bg-celeste border-b border-celeste-borde px-4 py-2 text-sm space-y-1">
          <p className="font-semibold">Este número está en {conv.identidad.candidatos.length} leads. Elige a cuál pertenece:</p>
          <ul className="space-y-1">
            {candidatos.map((c) => (
              <li key={c.id} className="flex items-center gap-2">
                <span className="text-xs">{c.nombre} <span className="text-gris">(#{c.id})</span></span>
                <button type="button" disabled={ocupado} onClick={async () => { const r = await decidirContacto(conv.identidad.id, c.id); if (!r.ok) setErrAmb(r.mensaje ?? "No se pudo."); else onCambio(); }} className="bg-verde text-white text-xs font-semibold px-2 py-0.5 rounded disabled:opacity-60">
                  Es este lead
                </button>
              </li>
            ))}
          </ul>
          {errAmb && <p role="alert" className="text-xs text-red-700">{errAmb}</p>}
          <Link href="/leads" className="text-xs underline text-verde font-semibold">Fusionar leads</Link>
        </div>
      )}
      {conv.canal.tipo === "whatsapp_escritorio" && conv.agente && Date.now() - Date.parse(conv.agente.ultimoLatido) > 120_000 && (
        <p role="status" className="bg-crema border-b border-gris-suave px-4 py-1.5 text-xs text-dorado-osc font-semibold">
          El WhatsApp de {conv.agente.equipo} está en un equipo apagado desde las {hora(conv.agente.ultimoLatido)}. Lo que escribas saldrá cuando se encienda.
        </p>
      )}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2" role="log" aria-live="polite" aria-label="Mensajes">
        {hayMas && (
          <button type="button" onClick={onMas} className="mx-auto block text-xs font-semibold text-verde underline">
            Ver mensajes anteriores
          </button>
        )}
        {mensajes.map((m) => {
          const d = dia(m.ocurrido_en);
          const nuevoDia = d !== diaActual;
          diaActual = d;
          const interno = m.direccion === "interno";
          return (
            <div key={m.id}>
              {nuevoDia && <p className="text-center text-[11px] text-gris font-semibold my-2 first-letter:uppercase">{d}</p>}
              {interno ? (
                <div className="mx-auto max-w-[85%] bg-dorado/15 border border-dorado rounded px-3 py-1.5 text-xs text-center">
                  <span className="font-semibold text-dorado-osc">{m.tipo === "llamada" ? "Llamada" : "Nota"} · {hora(m.ocurrido_en)}</span>
                  <p className="whitespace-pre-wrap">{m.cuerpo}</p>
                </div>
              ) : (
                <div className={`flex ${m.direccion === "saliente" ? "justify-end" : "justify-start"}`}>
                  <div className={`max-w-[75%] rounded-lg px-3 py-1.5 text-sm ${m.direccion === "saliente" ? "bg-verde text-white" : "bg-crema border border-gris-suave"}`}>
                    {m.cuerpo ? <p className="whitespace-pre-wrap break-words">{m.cuerpo}</p> : <p className="italic opacity-80">({m.tipo})</p>}
                    {m.adjuntos.length > 0 && (
                      <ul className="mt-1 space-y-0.5 text-xs">
                        {m.adjuntos.map((a) => (
                          <li key={a.id} className="opacity-90">📎 {a.nombre}</li>
                        ))}
                      </ul>
                    )}
                    <p className={`mt-0.5 text-[10px] flex items-center gap-2 ${m.direccion === "saliente" ? "justify-end text-white/80" : "text-gris"}`}>
                      <span>{hora(m.ocurrido_en)}</span>
                      {m.autor_tipo === "asistente" && <span>· Asistente</span>}
                      <span className={m.direccion === "saliente" && (m.estado === "fallido" || m.estado === "desconocido") ? "bg-white rounded px-1" : ""}>
                        <EstadoEntrega m={m} ocupado={ocupado} onReintentar={onReintentar} onCancelar={onCancelar} />
                      </span>
                    </p>
                  </div>
                </div>
              )}
            </div>
          );
        })}
        {mensajes.length === 0 && <p className="text-center text-sm text-gris py-8">Todavía no hay mensajes en esta conversación.</p>}
        <div ref={fin} />
      </div>
      <p className="sr-only">{ETIQUETA_CANAL[conv.canal.tipo]}</p>
    </div>
  );
}
