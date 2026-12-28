"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Ventana from "@/components/Ventana";
import { dividirSolicitud, editarCantidadesSolicitud } from "@/app/necesidades/acciones";

type Item = { id: number; descripcion: string; unidad: string | null; cantidad: number };

const n = (x: number) => new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(x);

// Dos usos: "editar" cambia las cantidades de la solicitud; "repartir" deja parte para otra orden de compra.
export default function CantidadesSolicitud({
  modo, idNm, idSc, folio, items, enviada = false, className,
}: {
  modo: "editar" | "repartir";
  idNm: number;
  idSc: number;
  folio: string;
  items: Item[];
  enviada?: boolean;
  className: string;
}) {
  const router = useRouter();
  const [abierta, setAbierta] = useState(false);
  const [valores, setValores] = useState<Record<number, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  const repartir = modo === "repartir";
  const valor = (i: Item) => valores[i.id] ?? String(i.cantidad);
  const invalido = items.some((i) => {
    const v = Number(valor(i));
    return valor(i).trim() === "" || !Number.isFinite(v) || (repartir ? v < 0 || v > i.cantidad : v <= 0);
  });
  const cambios = items.filter((i) => Number(valor(i)) !== Number(i.cantidad));

  function guardar() {
    setError(null);
    empezar(async () => {
      const r = repartir
        ? await dividirSolicitud(idNm, idSc, cambios.map((i) => ({ id_item: i.id, cantidad: Number((i.cantidad - Number(valor(i))).toFixed(4)) })))
        : await editarCantidadesSolicitud(idNm, idSc, cambios.map((i) => ({ id_item: i.id, cantidad: Number(valor(i)) })));
      if (!r.ok) return setError(r.error ?? "No se pudo.");
      setAbierta(false);
      setValores({});
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" className={className} onClick={() => { setValores({}); setError(null); setAbierta(true); }}>
        {repartir ? "Pedir en varias OC" : "Editar cantidades"}
      </button>
      {abierta && (
        <Ventana
          titulo={repartir ? `Repartir ${folio} en otra orden de compra` : `Editar cantidades de ${folio}`}
          subtitulo={repartir ? "Lo que no pida ahora queda en una solicitud hermana, con la misma cotización y su propia orden." : "Lo que baje queda sin solicitud en la necesidad."}
          onCerrar={() => setAbierta(false)}
        >
          <div className="text-xs text-gray-900 space-y-3">
            {!repartir && enviada && <p className="text-amber-700">La solicitud ya se envio: reenviela y confirme que los precios cotizados siguen vigentes.</p>}
            <div className="overflow-x-auto"><table className="w-full">
              <thead className="text-gray-600">
                <tr>
                  <th scope="col" className="text-left py-1">Producto</th>
                  <th scope="col" className="text-right py-1">Actual</th>
                  <th scope="col" className="text-right py-1">{repartir ? "Pedir ahora" : "Nueva cantidad"}</th>
                  <th scope="col" className="text-right py-1">{repartir ? "Queda pendiente" : "Diferencia"}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const d = Number(valor(i)) - Number(i.cantidad);
                  return (
                    <tr key={i.id} className="border-t border-gray-100">
                      <td className="py-1">{i.descripcion}{i.unidad ? ` (${i.unidad})` : ""}</td>
                      <td className="py-1 text-right">{n(Number(i.cantidad))}</td>
                      <td className="py-1 text-right">
                        <input type="number" step="any" min="0" aria-label={`Cantidad de ${i.descripcion}`} className="border border-gray-300 rounded px-2 py-1 w-24 text-right" value={valor(i)} onChange={(e) => setValores({ ...valores, [i.id]: e.target.value })} />
                      </td>
                      <td className={`py-1 text-right ${d < 0 ? "text-amber-700 font-semibold" : ""}`}>
                        {!Number.isFinite(d) || d === 0 ? "—" : repartir ? n(-d) : d < 0 ? `faltan ${n(-d)}` : `+${n(d)}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="border border-gray-300 rounded px-3 py-1 font-semibold" onClick={() => setAbierta(false)}>Cancelar</button>
              <button type="button" className="bg-verde text-white rounded px-3 py-1 font-semibold disabled:opacity-40" disabled={pendiente || invalido || cambios.length === 0} onClick={guardar}>
                {pendiente ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </div>
        </Ventana>
      )}
    </>
  );
}
