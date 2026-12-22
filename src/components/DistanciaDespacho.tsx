"use client";

import { useEffect, useRef, useState } from "react";
import type { EstadoDistancia } from "@/lib/distancia";

// Distancia por ruta desde la bodega hasta lo escrito en "Despachar a".
// La consulta pasa por /api/distancia (la clave de Google vive en el servidor).
// Google no permite guardar el resultado: se recuerda solo mientras la pantalla
// esta abierta y no se escribe en la base.

interface Respuesta {
  estado: EstadoDistancia;
  km?: number;
  minutos?: number;
  origen?: string;
}

const MEMORIA = new Map<string, Respuesta>();
const ESPERA_MS = 800;
const MINIMO = 4;
// Textos que no son un lugar al que despachar.
const NO_ES_LUGAR = /^(retira|retiro|retira cliente|por definir|a definir|rm|sin definir|n\/a|-+)\.?$|retiro en|retira en/i;

const nombrePais = (id: number) => (id === 2 ? "Perú" : "Chile");

function duracion(min?: number): string {
  if (min == null) return "";
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export default function DistanciaDespacho({
  direccion,
  idPais,
  automatico,
  onUsarKm,
  etiquetaUsar,
}: {
  direccion: string;
  idPais: number | null;
  // true: consulta sola al escribir. false (documento ya guardado): espera el boton.
  automatico: boolean;
  // Si se da, aparece el boton para llevar los km a la linea de flete.
  onUsarKm?: (km: number) => void;
  etiquetaUsar?: string;
}) {
  const [r, setR] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(false);
  const [sesion, setSesion] = useState(false);
  const aborto = useRef<AbortController | null>(null);
  const [pedida, setPedida] = useState(0);

  const texto = direccion.trim();
  const consultable = !!idPais && texto.length >= MINIMO && !NO_ES_LUGAR.test(texto);
  const clave = `${idPais}|${texto.toLowerCase()}`;

  async function consultar(actual: string, pais: number, k: string, señal: AbortSignal) {
    setCargando(true);
    setSesion(false);
    try {
      const resp = await fetch("/api/distancia", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destino: actual, idPais: pais }),
        signal: señal,
      });
      // Sin sesion, el servidor redirige al login: no es JSON.
      if (resp.redirected || !(resp.headers.get("content-type") ?? "").includes("json")) {
        setSesion(true);
        setR(null);
        return;
      }
      const datos = (await resp.json()) as Respuesta;
      // Los errores pasajeros no se recuerdan: se reintenta al volver a pedir.
      if (datos.estado !== "error" && datos.estado !== "cuota") MEMORIA.set(k, datos);
      setR(datos);
    } catch (e) {
      if ((e as Error).name !== "AbortError") setR({ estado: "error" });
    } finally {
      if (!señal.aborted) setCargando(false);
    }
  }

  useEffect(() => {
    aborto.current?.abort();
    setSesion(false);
    if (!consultable) {
      setR(null);
      setCargando(false);
      return;
    }
    const guardada = MEMORIA.get(clave);
    if (guardada) {
      setR(guardada);
      setCargando(false);
      return;
    }
    setR(null);
    if (!automatico && pedida === 0) return;
    const ctl = new AbortController();
    aborto.current = ctl;
    const t = setTimeout(() => consultar(texto, idPais!, clave, ctl.signal), automatico ? ESPERA_MS : 0);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, consultable, automatico, pedida]);

  if (!consultable && !texto) return null;
  if (!consultable) return null;

  const enlace = `https://www.google.com/maps/dir/?api=1&travelmode=driving${
    r?.origen ? `&origin=${encodeURIComponent(r.origen)}` : ""
  }&destination=${encodeURIComponent(`${texto}, ${nombrePais(idPais!)}`)}`;

  let mensaje: React.ReactNode = null;
  let tono = "text-gray-600";
  if (sesion) {
    mensaje = "La sesión venció: recargue la página para calcular la distancia.";
    tono = "text-red-700";
  } else if (cargando) {
    mensaje = "Calculando distancia…";
  } else if (!r) {
    mensaje = !automatico ? (
      <button type="button" onClick={() => setPedida((n) => n + 1)} className="underline text-verde">
        Calcular distancia desde la bodega
      </button>
    ) : null;
  } else {
    switch (r.estado) {
      case "ok":
      case "aproximada":
        mensaje = (
          <>
            {r.estado === "aproximada" ? "≈ " : ""}
            <strong>{r.km} km</strong>
            {r.minutos != null ? ` · ${duracion(r.minutos)}` : ""} desde la bodega
            {r.estado === "aproximada" ? " (hasta el centro de la zona; indique calle y número para más precisión)" : ""}
          </>
        );
        break;
      case "imprecisa":
        mensaje = "Indique la comuna o la dirección para calcular la distancia.";
        tono = "text-amber-700";
        break;
      case "no_encontrada":
        mensaje = "No se encontró la dirección en Google Maps.";
        tono = "text-amber-700";
        break;
      case "sin_bodega":
        mensaje = `Falta configurar la dirección de la Bodega de ${nombrePais(idPais!)} (Parámetros).`;
        tono = "text-amber-700";
        break;
      case "sin_clave":
        mensaje = "Distancia no disponible: falta cargar la clave de Google Maps.";
        tono = "text-amber-700";
        break;
      case "clave_invalida":
        mensaje = "Distancia no disponible: la clave de Google Maps fue rechazada (revise la API habilitada y las restricciones).";
        tono = "text-red-700";
        break;
      case "cuota":
        mensaje = "Se alcanzó el límite de consultas; reintente en un momento.";
        tono = "text-amber-700";
        break;
      default:
        mensaje = (
          <>
            No se pudo calcular.{" "}
            <button type="button" onClick={() => setPedida((n) => n + 1)} className="underline text-verde">
              Reintentar
            </button>
          </>
        );
        tono = "text-amber-700";
    }
  }

  if (!mensaje) return null;
  const conKm = r && (r.estado === "ok" || r.estado === "aproximada") && r.km != null;
  return (
    <div className={`text-[11px] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 ${tono}`}>
      <span>{mensaje}</span>
      {conKm && onUsarKm && (
        <button
          type="button"
          onClick={() => onUsarKm(r!.km!)}
          className="underline text-verde"
        >
          {etiquetaUsar ?? `Usar ${r!.km} km en Transporte`}
        </button>
      )}
      {conKm && (
        <a href={enlace} target="_blank" rel="noopener noreferrer" className="underline text-verde">
          Ver ruta en Google Maps
        </a>
      )}
      {conKm && <span className="text-gray-400">Google Maps</span>}
    </div>
  );
}
