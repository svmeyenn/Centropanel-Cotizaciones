"use client";

import { useState, useTransition } from "react";
import { guardarTipoCliente } from "@/app/tipos-cliente/acciones";
import type { TipoCliente } from "@/lib/fichas";

const BOTON = "bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-40";
const CAMPO = "border border-gray-300 rounded px-2 py-1 text-sm w-64";

export default function GestorTiposCliente({ tipos }: { tipos: TipoCliente[] }) {
  const [nuevo, setNuevo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  function grabar(id: number | null, nombre: string, activo: boolean) {
    setError(null);
    empezar(async () => {
      const r = await guardarTipoCliente(id, nombre, activo);
      if (r.error) setError(r.error);
      else if (id === null) setNuevo("");
    });
  }

  return (
    <div className="space-y-2">
      {error && <p className="bg-red-50 border border-red-200 text-red-700 text-xs rounded px-3 py-2">{error}</p>}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          grabar(null, nuevo, true);
        }}
      >
        <input aria-label="Nuevo tipo de cliente" placeholder="Nuevo tipo de cliente" maxLength={60} className={CAMPO} value={nuevo} onChange={(e) => setNuevo(e.target.value)} />
        <button className={BOTON} disabled={pendiente || !nuevo.trim()}>Agregar</button>
      </form>
      <ul className="bg-white border border-gray-200 rounded divide-y divide-gray-100">
        {tipos.map((t) => (
          <Fila key={t.id} t={t} ocupado={pendiente} grabar={grabar} />
        ))}
      </ul>
    </div>
  );
}

function Fila({
  t,
  ocupado,
  grabar,
}: {
  t: TipoCliente;
  ocupado: boolean;
  grabar: (id: number, nombre: string, activo: boolean) => void;
}) {
  const [nombre, setNombre] = useState(t.nombre);
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-1.5">
      <input aria-label={`Nombre de ${t.nombre}`} maxLength={60} className={`${CAMPO} ${t.activo ? "" : "text-gray-500 line-through"}`} value={nombre} onChange={(e) => setNombre(e.target.value)} />
      {nombre.trim() !== t.nombre && (
        <button type="button" className={BOTON} disabled={ocupado} onClick={() => grabar(t.id, nombre, t.activo)}>
          Guardar nombre
        </button>
      )}
      <button type="button" className={`${BOTON} ml-auto`} disabled={ocupado} onClick={() => grabar(t.id, t.nombre, !t.activo)}>
        {t.activo ? "desactivar" : "activar"}
      </button>
    </li>
  );
}
