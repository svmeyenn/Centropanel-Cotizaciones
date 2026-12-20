"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { aplicarPlantilla, type Canal } from "@/lib/mensajes";
import { claveWeb } from "@/lib/omni/normalizar";
import type { AdjuntoPedido, DetalleConversacion } from "@/lib/omni/tipos";
import SelectorAdjuntos from "@/components/omni/SelectorAdjuntos";
import AvisoVentana from "@/components/omni/AvisoVentana";
import { enviarMensaje } from "@/app/bandeja/acciones";

type Plantilla = { id: number; nombre: string; cuerpo: string };

export default function Compositor({
  conv,
  salidaWeb,
  yo,
  nombreLead,
  onEnviado,
}: {
  conv: DetalleConversacion;
  salidaWeb: boolean;
  yo: { nombre: string; cargo: string | null; email: string; telefono: string | null };
  nombreLead: string;
  onEnviado: (aviso?: string) => void;
}) {
  const [texto, setTexto] = useState("");
  const [adj, setAdj] = useState<AdjuntoPedido[]>([]);
  const [programar, setProgramar] = useState(false);
  const [cuando, setCuando] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [plantillas, setPlantillas] = useState<Plantilla[] | null>(null);
  const [verPlantillas, setVerPlantillas] = useState(false);
  // Una clave por intento: si el envio falla por la red y se reintenta, no se duplica.
  const clave = useRef<string | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);

  // Al cambiar de conversacion se parte de cero.
  useEffect(() => {
    setTexto(""); setAdj([]); setProgramar(false); setError(null); clave.current = null;
  }, [conv.id]);

  async function cargarPlantillas() {
    setVerPlantillas(true);
    if (plantillas) return;
    const canal: Canal = conv.canal.tipo === "correo" ? "email" : "whatsapp";
    const { data } = await createClient().from("plantillas_mensaje").select("id, nombre, cuerpo").eq("canal", canal).eq("activo", true).order("orden").limit(60);
    setPlantillas((data ?? []) as Plantilla[]);
  }

  function usarPlantilla(p: Plantilla) {
    const nombre = nombreLead.split(" ")[0] ?? "";
    setTexto(
      aplicarPlantilla(p.cuerpo, {
        genero: null, generoVendedor: null, nombre, nombreCompleto: nombreLead, empresa: "", folios: [],
        vendedor: yo.nombre, cargoVendedor: yo.cargo, emailVendedor: yo.email, fonoVendedor: yo.telefono,
      })
    );
    setVerPlantillas(false);
    area.current?.focus();
  }

  const sinPermiso = !salidaWeb
    ? "El envío desde la web todavía no está activado."
    : conv.baja
      ? `Pidió no recibir mensajes por ${conv.baja.canal === "todos" ? "ningún canal" : conv.baja.canal} el ${new Date(conv.baja.desde).toLocaleDateString("es-CL")}.`
      : ["llamada", "nota", "formulario_meta", "formulario_web"].includes(conv.canal.tipo)
        ? "Por este canal no se envían mensajes."
        : null;

  async function enviar() {
    if (enviando || sinPermiso) return;
    if (!texto.trim() && adj.length === 0) return;
    if (programar && !cuando) return setError("Elige la fecha y la hora.");
    setEnviando(true);
    setError(null);
    clave.current ??= claveWeb();
    const r = await enviarMensaje({
      idConversacion: conv.id, clave: clave.current, cuerpo: texto, adjuntos: adj,
      programadoPara: programar ? cuando : undefined,
    });
    setEnviando(false);
    if (!r.ok) return setError(r.mensaje ?? "No se pudo enviar.");
    clave.current = null;
    setTexto(""); setAdj([]); setProgramar(false);
    onEnviado(r.mensaje);
  }

  if (sinPermiso)
    return (
      <p role="status" className="border-t border-gris-suave bg-crema text-sm text-gris px-4 py-3">
        {sinPermiso}
      </p>
    );

  return (
    <div className="border-t border-gris-suave p-3 space-y-2 bg-white">
      <AvisoVentana canal={conv.canal.tipo} ultimoEntrante={conv.ultimo_entrante_en} onElegirPlantilla={cargarPlantillas} />
      {error && <p role="alert" className="text-xs text-red-700 font-semibold">{error}</p>}
      {adj.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {adj.map((a, i) => (
            <li key={i} className="bg-crema border border-gris-suave rounded px-2 py-0.5 text-xs flex items-center gap-1.5">
              {a.nombre}
              <button type="button" aria-label={`Quitar ${a.nombre}`} onClick={() => setAdj(adj.filter((_, j) => j !== i))} className="text-gris font-bold">×</button>
            </li>
          ))}
        </ul>
      )}
      <textarea
        ref={area}
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void enviar(); }
        }}
        rows={3}
        placeholder="Escribe un mensaje…"
        aria-label="Mensaje"
        className="w-full border border-gris-suave rounded p-2 text-sm focus:outline-none focus:ring-2 focus:ring-verde"
      />
      <div className="flex flex-wrap items-center gap-2">
        <SelectorAdjuntos idLead={conv.id_clientify} idConversacion={conv.id} elegidos={adj} onCambio={setAdj} />
        <div className="relative">
          <button type="button" aria-expanded={verPlantillas} onClick={() => (verPlantillas ? setVerPlantillas(false) : void cargarPlantillas())} className="border border-gris-suave bg-white text-xs font-semibold px-2.5 py-1.5 rounded hover:bg-crema">
            Plantilla
          </button>
          {verPlantillas && (
            <ul role="menu" className="absolute bottom-full mb-1 left-0 z-20 w-72 max-h-64 overflow-auto bg-white border border-gris-suave rounded shadow-lg text-sm">
              {!plantillas && <li className="p-2 text-xs text-gris">Cargando…</li>}
              {plantillas?.length === 0 && <li className="p-2 text-xs text-gris">No hay plantillas.</li>}
              {plantillas?.map((p) => (
                <li key={p.id} role="none">
                  <button type="button" role="menuitem" onClick={() => usarPlantilla(p)} className="w-full text-left px-3 py-1.5 hover:bg-crema text-xs font-semibold">
                    {p.nombre}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <label className="flex items-center gap-1.5 text-xs font-semibold text-gris">
          <input type="checkbox" checked={programar} onChange={(e) => setProgramar(e.target.checked)} /> Programar
        </label>
        {programar && (
          <input type="datetime-local" value={cuando} onChange={(e) => setCuando(e.target.value)} aria-label="Fecha y hora de envío" className="border border-gris-suave rounded px-2 py-1 text-xs" />
        )}
        <button type="button" onClick={() => void enviar()} disabled={enviando} className="ml-auto bg-verde text-white text-sm font-semibold px-4 py-1.5 rounded disabled:opacity-60">
          {enviando ? "Enviando…" : "Enviar"}
        </button>
      </div>
    </div>
  );
}
