"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Ventana from "@/components/Ventana";
import { cerrarPedido, reabrirPedido } from "@/app/pedidos/acciones";
import { importe } from "@/lib/formato";

export interface CierreHistorial {
  id: number;
  accion: string;
  motivo: string;
  saldo: number | null;
  quien: string | null;
  en: string;
}

const BTN = "border border-gray-300 bg-white text-gray-800 text-xs font-semibold px-3 min-h-[44px] rounded disabled:opacity-40";
const BTN_VERDE = "bg-verde text-white text-xs font-semibold px-3 min-h-[44px] rounded disabled:opacity-40";

function fecha(s: string): string {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? s : d.toLocaleDateString("es-CL");
}

// Cierre de un pedido con saldo impago: lo congela y lo saca de lo pendiente.
export default function CierrePedido({
  idPedido,
  estado,
  saldo,
  porFacturar,
  cerradoAt,
  saldoCierre,
  moneda,
  historial,
}: {
  idPedido: number;
  estado: string;
  saldo: number;
  porFacturar: number;
  cerradoAt: string | null;
  saldoCierre: number | null;
  moneda: string;
  historial: CierreHistorial[];
}) {
  const router = useRouter();
  const [abierta, setAbierta] = useState<"cerrar" | "reabrir" | null>(null);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  const cerrado = cerradoAt != null;
  const despachado = estado === "Despachado" || estado === "Facturado";
  const ultimoCierre = historial.find((h) => h.accion === "Cerrado");
  const saldoCongelado = Math.max(saldoCierre ?? 0, 0);

  function confirmar() {
    if (!motivo.trim()) return setError("Indique el motivo.");
    setError(null);
    empezar(async () => {
      const r = abierta === "cerrar" ? await cerrarPedido(idPedido, motivo) : await reabrirPedido(idPedido, motivo);
      if ("error" in r && r.error) return setError(r.error);
      setAbierta(null);
      setMotivo("");
      router.refresh();
    });
  }

  function abrir(a: "cerrar" | "reabrir") {
    setError(null);
    setMotivo("");
    setAbierta(a);
  }

  return (
    <div className="border border-gray-200 rounded p-3 text-xs space-y-2 bg-white">
      <div className="font-semibold text-gray-800">Cierre del pedido</div>

      {cerrado ? (
        <>
          <div>
            <span className="inline-block rounded px-2 py-1 font-semibold bg-amber-100 text-amber-800 border border-amber-300">
              {saldoCongelado > 0 ? `Cerrado con saldo ${importe(saldoCongelado, moneda)}` : "Cerrado"}
            </span>
          </div>
          <div className="text-gray-600">
            {fecha(cerradoAt)}
            {ultimoCierre ? ` · ${ultimoCierre.motivo}` : ""}
          </div>
          <button type="button" className={BTN} onClick={() => abrir("reabrir")}>
            Reabrir pedido
          </button>
        </>
      ) : despachado && porFacturar > 0 ? (
        <p className="text-amber-700">
          Falta facturar {importe(porFacturar, moneda)}; factura o rebaja antes de cerrar.
        </p>
      ) : despachado ? (
        <button type="button" className={BTN} onClick={() => abrir("cerrar")}>
          Cerrar pedido
        </button>
      ) : (
        <p className="text-gray-500">Se puede cerrar cuando el pedido este despachado o facturado.</p>
      )}

      {historial.length > 0 && (
        <ul className="border-t border-gray-100 pt-2 space-y-1 text-gray-600">
          {historial.map((h) => (
            <li key={h.id}>
              <span className="font-semibold">{h.accion === "Cerrado" ? "Cerrado" : "Reabierto"}</span>{" "}
              {fecha(h.en)}
              {h.quien ? ` · ${h.quien}` : ""}
              {h.accion === "Cerrado" && h.saldo != null ? ` · saldo ${importe(Math.max(h.saldo, 0), moneda)}` : ""}
              {` · ${h.motivo}`}
            </li>
          ))}
        </ul>
      )}

      {abierta && (
        <Ventana
          titulo={abierta === "cerrar" ? "Cerrar pedido" : "Reabrir pedido"}
          onCerrar={() => setAbierta(null)}
          ancho="max-w-md"
        >
          <div className="space-y-3 text-xs">
            {abierta === "cerrar" && (
              <p>
                Saldo impago que quedara congelado:{" "}
                <span className="font-semibold">{importe(Math.max(saldo, 0), moneda)}</span>
              </p>
            )}
            <label className="block">
              <span className="block font-semibold mb-1">Motivo</span>
              <textarea
                className="w-full border border-gray-300 rounded p-2 min-h-[80px]"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
              />
            </label>
            {error && <p className="text-red-700">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className={BTN} disabled={pendiente} onClick={() => setAbierta(null)}>
                Cancelar
              </button>
              <button type="button" className={BTN_VERDE} disabled={pendiente} onClick={confirmar}>
                {pendiente ? "Guardando..." : abierta === "cerrar" ? "Cerrar pedido" : "Reabrir pedido"}
              </button>
            </div>
          </div>
        </Ventana>
      )}
    </div>
  );
}
