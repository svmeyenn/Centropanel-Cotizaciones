"use client";

import { useState } from "react";
import Link from "next/link";

// Desde materias primas: elegir un proveedor y saltar a actualizar sus costos o a pedirselos.
export default function AccesoCostosProveedor({ proveedores }: { proveedores: { id: number; nombre: string }[] }) {
  const [id, setId] = useState("");
  const boton = (ruta: string, texto: string, clase: string) =>
    id ? (
      <Link href={`/proveedores/${id}/${ruta}`} className={`${clase} text-xs font-semibold px-2.5 py-1 rounded`}>{texto}</Link>
    ) : (
      <span aria-disabled="true" className={`${clase} text-xs font-semibold px-2.5 py-1 rounded opacity-50`}>{texto}</span>
    );
  return (
    <>
      <select className="border border-gray-300 rounded px-2 py-1 text-xs bg-white" value={id} onChange={(e) => setId(e.target.value)} aria-label="Proveedor">
        <option value="">Elegir proveedor...</option>
        {proveedores.map((p) => (
          <option key={p.id} value={p.id}>{p.nombre}</option>
        ))}
      </select>
      {boton("costos", "Actualizar costos", "bg-dorado-osc text-white")}
      {boton("solicitud-costos", "Solicitar actualizacion de costos", "bg-verde text-white")}
    </>
  );
}
