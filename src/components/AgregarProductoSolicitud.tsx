"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { agregarAMaestra } from "@/app/necesidades/acciones";

export interface ItemFaltante {
  id: number;
  sku: string | null;
  descripcion: string;
  detalle: string;
  // Texto libre: no es materia prima ni producto, no puede ir a una maestra.
  libre: boolean;
}

// Lo de la solicitud que el proveedor no tiene en su maestra: al agregarlo entra a la solicitud y a la maestra.
export default function AgregarProductoSolicitud({ idNm, idPart, items }: { idNm: number; idPart: number; items: ItemFaltante[] }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  function agregar(idItem: number) {
    setError(null);
    empezar(async () => {
      const r = await agregarAMaestra(idNm, idPart, idItem);
      if (!r.ok) return setError(r.error ?? "No se pudo agregar.");
      router.refresh();
    });
  }

  return (
    <details className="px-3 border-t border-gray-200">
      <summary className="min-h-10 py-3 cursor-pointer font-semibold text-verde">Agregar producto a esta solicitud ({items.length})</summary>
      <p className="text-gray-600">Lo que se agrega queda en la maestra de este proveedor.</p>
      <ul className="py-2">
        {items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 border-t border-gray-100 py-1">
            <span className="flex-1">
              {i.sku && <span className="font-mono text-[11px] text-gray-500 mr-1.5">{i.sku}</span>}
              {i.descripcion} <span className="text-gray-500">· {i.detalle}</span>
            </span>
            {i.libre ? (
              <span className="italic text-gray-500">texto libre: no va a la maestra</span>
            ) : (
              <button type="button" disabled={pendiente} onClick={() => agregar(i.id)} className="min-h-10 px-4 rounded border border-gray-300 bg-white font-semibold text-gray-800 disabled:opacity-40">
                Agregar
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="mb-2 bg-red-50 border border-red-200 text-red-700 rounded px-3 py-2" role="alert">{error}</p>}
    </details>
  );
}
