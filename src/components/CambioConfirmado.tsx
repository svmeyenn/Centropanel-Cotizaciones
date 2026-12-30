"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Resultado } from "@/app/leads/actividad-lead";
import MotivoYComentario from "@/components/MotivoYComentario";
import type { ExtraEstado } from "@/lib/motivosEstado";
import CierreCotizaciones from "@/components/CierreCotizaciones";
import { useCatalogoEstados } from "@/components/ProveedorEstados";
import { cierraLead, type Cierre } from "@/lib/cierreLead";
import { tareasAbiertas } from "@/app/leads/cierre-lead";
import { tieneMarca } from "@/lib/catalogoEstados";
import PreguntaTareas from "@/components/PreguntaTareas";

// Un valor que se cambia por su cuenta --el estado del lead, su linea--. El
// cambio no se aplica al elegir: primero se muestra de que a que, y solo se
// confirma con un segundo clic. Equivocarse de opcion no cuesta nada.
export default function CambioConfirmado({
  etiqueta,
  actual,
  nota,
  claveActual,
  opciones,
  puedeEditar,
  resultadoAuto,
  aviso,
  accion,
  tipoMotivo,
  idLeadCierre,
}: {
  etiqueta: string;
  // Lo que se lee hoy, ya en palabras.
  actual: string;
  // Aclaracion bajo el valor: de donde sale.
  nota?: string;
  // Cual de las opciones es la vigente.
  claveActual: string;
  opciones: { valor: string; texto: string }[];
  puedeEditar: boolean;
  // Que valor quedaria si se vuelve al modo automatico ("auto"), ya en palabras.
  resultadoAuto?: string;
  // Lo que se le dice a quien va a confirmar.
  aviso: (desde: string, hasta: string) => string;
  accion: (valor: string, extra?: ExtraEstado) => Promise<Resultado>;
  // Si es un estado: ofrece el motivo y el comentario al cambiarlo.
  tipoMotivo?: "lead" | "cotizacion";
  // El estado del lead: al pasar a uno de cierre se pregunta por sus cotizaciones.
  idLeadCierre?: number;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [elegido, setElegido] = useState(claveActual);
  const [error, setError] = useState("");
  const [pendiente, comenzar] = useTransition();
  const [extra, setExtra] = useState<ExtraEstado>({ motivo: null, comentario: "" });
  const [faltaMotivo, setFaltaMotivo] = useState(false);

  const cambia = elegido !== claveActual;
  const catalogo = useCatalogoEstados();
  const cierra = idLeadCierre != null && cambia && cierraLead(catalogo.lead, elegido);
  const [cierre, setCierre] = useState<Cierre | null>(null);
  // Al pasar a perdido se pregunta, siempre, por los compromisos abiertos.
  const pierde = idLeadCierre != null && cambia && tieneMarca(catalogo.lead, elegido, "perdido");
  const [abiertas, setAbiertas] = useState<number | null>(null);
  const [conTareas, setConTareas] = useState<boolean | null>(null);
  useEffect(() => {
    setAbiertas(null);
    setConTareas(null);
    if (!pierde) return;
    let vigente = true;
    tareasAbiertas(idLeadCierre).then((r) => {
      if (!vigente) return;
      if ("error" in r) return setError(r.error);
      setAbiertas(r.n);
    });
    return () => {
      vigente = false;
    };
  }, [pierde, idLeadCierre, elegido]);
  const faltaTareas = pierde && (abiertas === null || (abiertas > 0 && conTareas === null));
  // "Automatico" no dice nada por si solo: se aclara a que valor llevaria. Y el
  // valor vigente se nombra con lo que se lee hoy, no con el nombre de la opcion.
  const textoDe = (valor: string) => {
    if (valor === claveActual) return actual;
    if (valor === "auto" && resultadoAuto) return `automatico (hoy: ${resultadoAuto})`;
    return opciones.find((o) => o.valor === valor)?.texto ?? valor;
  };

  function cerrar() {
    setAbierto(false);
    setElegido(claveActual);
    setError("");
    setFaltaMotivo(false);
  }

  function confirmar() {
    setError("");
    comenzar(async () => {
      const base = cierra && cierre ? { ...extra, cierre } : extra;
      const r = await accion(elegido, pierde && conTareas ? { ...base, cerrarTareas: true } : base);
      if (!r.ok) {
        setError(r.mensaje ?? "No se pudo cambiar.");
        return;
      }
      setAbierto(false);
      router.refresh();
    });
  }

  return (
    <div>
      <div className="text-xs font-semibold text-dorado-osc uppercase tracking-wide">
        {etiqueta}
      </div>
      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
        <span className="inline-block bg-crema border border-verde text-verde font-semibold rounded px-1.5 py-px">
          {actual || "—"}
        </span>
        {puedeEditar && !abierto && (
          <button
            type="button"
            onClick={() => {
              setElegido(claveActual);
              setAbierto(true);
            }}
            className="text-verde underline text-xs"
          >
            Cambiar
          </button>
        )}
      </div>
      {nota && !abierto && <div className="text-xs text-gray-500 mt-0.5">{nota}</div>}

      {abierto && (
        <div className="mt-1 space-y-1.5 rounded border border-gray-200 bg-crema px-2 py-1.5">
          <label className="block">
            <span className="sr-only">{etiqueta}</span>
            <select
              className="border border-gray-300 rounded px-1.5 py-0.5 text-xs w-full bg-white"
              value={elegido}
              onChange={(e) => setElegido(e.target.value)}
              disabled={pendiente}
            >
              {opciones.map((o) => (
                <option key={o.valor} value={o.valor}>
                  {o.texto}
                  {o.valor === claveActual ? " (vigente)" : ""}
                </option>
              ))}
            </select>
          </label>

          {cambia ? (
            <p className="text-xs text-gray-800" role="status">
              {aviso(textoDe(claveActual), textoDe(elegido))}
            </p>
          ) : (
            <p className="text-xs text-gray-500">Elija el nuevo valor.</p>
          )}
          {cambia && tipoMotivo && elegido !== "auto" && (
            <MotivoYComentario
              tipo={tipoMotivo}
              estado={elegido}
              deshabilitado={pendiente}
              onChange={(e, falta) => {
                setExtra(e);
                setFaltaMotivo(falta);
              }}
            />
          )}
          {cierra && (
            <CierreCotizaciones
              key={elegido}
              idLead={idLeadCierre}
              estado={elegido}
              motivoLead={extra.motivo}
              onChange={setCierre}
              deshabilitado={pendiente}
            />
          )}
          {pierde && abiertas !== null && abiertas > 0 && (
            <PreguntaTareas
              texto={`Tiene ${abiertas} compromiso(s) abierto(s). ¿Cerrarlos?`}
              valor={conTareas}
              onChange={setConTareas}
              deshabilitado={pendiente}
            />
          )}
          {error && (
            <p className="text-xs text-red-600" role="alert">
              {error}
            </p>
          )}
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={cerrar}
              disabled={pendiente}
              className="border border-gray-300 text-gray-700 text-xs font-semibold px-2 py-0.5 rounded bg-white disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={!cambia || pendiente || (faltaMotivo && elegido !== "auto") || (cierra && !cierre) || faltaTareas}
              className="bg-verde text-white text-xs font-semibold px-2.5 py-0.5 rounded disabled:opacity-50"
            >
              {pendiente ? "Guardando..." : "Confirmar cambio"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
