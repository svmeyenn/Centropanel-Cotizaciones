"use client";

import { useEffect, useState } from "react";
import { cotizacionesCierre } from "@/app/leads/cierre-lead";
import { motivosDe } from "@/app/estados/motivos";
import { useCatalogoEstados } from "@/components/ProveedorEstados";
import { codigoDeRol, etiquetaDe } from "@/lib/catalogoEstados";
import type { Cierre, CotizacionCierre } from "@/lib/cierreLead";
import type { MotivoOpcion } from "@/lib/motivosEstado";

// Lo que se pregunta sobre las cotizaciones al cerrar un lead: cual queda
// aceptada (cliente) y por que se rechazan las demas. Las que tienen pedido no
// se tocan. Avisa null mientras falte alguna respuesta.
export default function CierreCotizaciones({
  idLead,
  estado,
  motivoLead,
  onChange,
  deshabilitado = false,
}: {
  idLead: number;
  // El estado de cierre al que pasa el lead.
  estado: string;
  // El motivo elegido para el lead: se propone el mismo para las cotizaciones.
  motivoLead: number | null;
  onChange: (cierre: Cierre | null) => void;
  deshabilitado?: boolean;
}) {
  const catalogo = useCatalogoEstados();
  const rechazada = codigoDeRol(catalogo.cotizacion, "rechazada") ?? "Rechazada";
  const aceptadaCod = codigoDeRol(catalogo.cotizacion, "aceptada") ?? "Aceptada";
  const esCliente = estado === "client";

  const [cots, setCots] = useState<CotizacionCierre[] | null>(null);
  const [error, setError] = useState("");
  const [motivos, setMotivos] = useState<MotivoOpcion[]>([]);
  const [motivosLead, setMotivosLead] = useState<MotivoOpcion[]>([]);
  // El id elegida; 0: solo la que ya tiene pedido; null: sin elegir.
  const [aceptada, setAceptada] = useState<number | null>(null);
  // Null: no se ha tocado, vale el propuesto.
  const [motivo, setMotivo] = useState<number | null>(null);
  const [confirmaAceptadas, setConfirmaAceptadas] = useState(false);

  useEffect(() => {
    let vigente = true;
    onChange(null);
    Promise.all([cotizacionesCierre(idLead), motivosDe("cotizacion", rechazada), motivosDe("lead", estado)]).then(
      ([c, m, ml]) => {
        if (!vigente) return;
        if ("error" in c) return setError(c.error);
        setCots(c.cotizaciones);
        setMotivos(m.motivos);
        setMotivosLead(ml.motivos);
      }
    );
    return () => {
      vigente = false;
    };
    // onChange viene del padre y cambia en cada vuelta.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idLead, estado]);

  const conPedido = (cots ?? []).filter((c) => c.con_pedido);
  const libres = (cots ?? []).filter((c) => !c.con_pedido);
  const faltaAceptada = esCliente && aceptada === null && (conPedido.length > 0 || libres.some((c) => c.estado !== rechazada));
  const aRechazar = libres.filter((c) => c.estado !== rechazada && c.id !== aceptada);
  const hayAceptadas = !faltaAceptada && aRechazar.some((c) => c.estado === aceptadaCod);
  const etiquetaLead = motivosLead.find((m) => m.id === motivoLead)?.etiqueta;
  const motivoFinal = motivo ?? motivos.find((m) => m.etiqueta === etiquetaLead)?.id ?? null;
  const listo =
    cots !== null &&
    !faltaAceptada &&
    (aRechazar.length === 0 || motivoFinal !== null) &&
    (!hayAceptadas || confirmaAceptadas);

  useEffect(() => {
    onChange(
      listo
        ? {
            aceptada: esCliente && aceptada ? aceptada : null,
            motivo: aRechazar.length > 0 ? motivoFinal : null,
            rechazarAceptadas: hayAceptadas,
          }
        : null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listo, aceptada, motivoFinal, hayAceptadas]);

  if (error) return <p className="text-xs text-red-600" role="alert">{error}</p>;
  if (!cots) return <p className="text-xs text-gray-500">Revisando las cotizaciones...</p>;
  if (cots.length === 0) return <p className="text-xs text-gray-500">Este lead no tiene cotizaciones.</p>;

  const fila = (c: CotizacionCierre) =>
    `${c.folio} · ${etiquetaDe(catalogo.cotizacion, c.estado)}${
      c.neto != null ? ` · ${c.moneda ?? ""} ${Math.round(Number(c.neto)).toLocaleString("es-CL")} neto` : ""
    }`;
  const radio = (valor: number, texto: string) => (
    <label key={valor} className="flex items-start gap-1.5">
      <input
        type="radio"
        name={`aceptada-${idLead}`}
        checked={aceptada === valor}
        disabled={deshabilitado}
        onChange={() => {
          setAceptada(valor);
          setConfirmaAceptadas(false);
        }}
      />
      <span>{texto}</span>
    </label>
  );

  return (
    <div className="space-y-1 text-xs">
      {esCliente ? (
        <fieldset className="space-y-0.5">
          <legend className="font-semibold text-dorado-osc uppercase tracking-wide">Cual queda aceptada</legend>
          {conPedido.length > 0 && radio(0, `Solo la que tiene pedido (${conPedido.map((c) => c.folio).join(", ")})`)}
          {libres.map((c) => radio(c.id, fila(c)))}
        </fieldset>
      ) : (
        conPedido.length > 0 && (
          <p className="text-gray-800">
            Con pedido, no se tocan: {conPedido.map((c) => c.folio).join(", ")}.
          </p>
        )
      )}

      {!faltaAceptada && aRechazar.length > 0 && (
        <>
          <p className="text-gray-800">Se rechazan: {aRechazar.map(fila).join("; ")}.</p>
          <label className="block">
            <span className="font-semibold text-dorado-osc uppercase tracking-wide">Motivo del rechazo (obligatorio)</span>
            <select
              className="border border-gray-300 rounded px-1.5 py-0.5 text-xs w-full bg-white"
              value={motivoFinal ?? ""}
              disabled={deshabilitado}
              onChange={(e) => setMotivo(e.target.value ? Number(e.target.value) : null)}
            >
              <option value="">Elegir...</option>
              {motivos.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.etiqueta}
                </option>
              ))}
            </select>
          </label>
        </>
      )}

      {hayAceptadas && (
        <label className="flex items-start gap-1.5 text-red-700 font-semibold">
          <input
            type="checkbox"
            checked={confirmaAceptadas}
            disabled={deshabilitado}
            onChange={(e) => setConfirmaAceptadas(e.target.checked)}
          />
          <span>
            Rechazar tambien las que estaban aceptadas (
            {aRechazar.filter((c) => c.estado === aceptadaCod).map((c) => c.folio).join(", ")}). Si fue un error, cancele.
          </span>
        </label>
      )}
    </div>
  );
}
