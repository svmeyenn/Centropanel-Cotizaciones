"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import CierreCotizaciones from "@/components/CierreCotizaciones";
import { fijarEstadoLead } from "@/app/leads/edicion-lead";
import type { Cierre } from "@/lib/cierreLead";

// Aviso en la ficha de un lead cerrado que quedo con cotizaciones sin resolver
// (cambio masivo o importacion), con la forma de resolverlas.
export default function CierrePendiente({
  idLead,
  estado,
  folios,
}: {
  idLead: number;
  estado: string;
  folios: string;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [cierre, setCierre] = useState<Cierre | null>(null);
  const [error, setError] = useState("");
  const [pendiente, comenzar] = useTransition();

  function confirmar() {
    setError("");
    comenzar(async () => {
      const r = await fijarEstadoLead(idLead, estado, { motivo: null, comentario: "", cierre: cierre! });
      if (!r.ok) return setError(r.mensaje ?? "No se pudo.");
      setAbierto(false);
      router.refresh();
    });
  }

  return (
    <div className="rounded border border-dorado-osc bg-crema px-3 py-2 text-xs space-y-1.5">
      <p>
        Este lead esta cerrado y tiene cotizaciones sin resolver: <b>{folios}</b>.{" "}
        {!abierto && (
          <button type="button" onClick={() => setAbierto(true)} className="text-verde underline">
            Resolver
          </button>
        )}
      </p>
      {abierto && (
        <div className="max-w-md space-y-1.5">
          <CierreCotizaciones
            idLead={idLead}
            estado={estado}
            motivoLead={null}
            onChange={setCierre}
            deshabilitado={pendiente}
          />
          {error && <p className="text-red-600" role="alert">{error}</p>}
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => setAbierto(false)}
              disabled={pendiente}
              className="border border-gray-300 font-semibold px-2 py-0.5 rounded bg-white disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={confirmar}
              disabled={!cierre || pendiente}
              className="bg-verde text-white font-semibold px-2.5 py-0.5 rounded disabled:opacity-50"
            >
              {pendiente ? "Guardando..." : "Confirmar"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
