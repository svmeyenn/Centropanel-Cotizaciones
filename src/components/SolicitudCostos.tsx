"use client";

import { useMemo, useState } from "react";
import { importe } from "@/lib/formato";
import type { ItemSolicitud } from "@/lib/solicitudCostos";

const input = "border border-gray-300 rounded px-2 py-1 text-xs bg-white";
const boton = "border border-gray-300 text-gray-700 text-xs font-semibold px-2.5 py-1 rounded bg-white disabled:opacity-50";

const unicos = (lista: string[]) => [...new Set(lista.filter(Boolean))].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));

// Dos listas: a la izquierda lo disponible, filtrado por segmento, para agregar de a uno o todo lo
// filtrado; a la derecha lo que va en el documento, de donde se puede quitar.
export default function SolicitudCostos({ idProveedor, items }: { idProveedor: number; items: ItemSolicitud[] }) {
  const hayMaestra = items.some((i) => i.enMaestra);
  const [origen, setOrigen] = useState(hayMaestra ? "maestra" : "todos");
  const [categoria, setCategoria] = useState("");
  const [familia, setFamilia] = useState("");
  const [espesor, setEspesor] = useState("");
  const [busca, setBusca] = useState("");
  const [elegidos, setElegidos] = useState<Set<string>>(new Set());

  const porOrigen = items.filter((i) =>
    origen === "maestra" ? i.enMaestra : origen === "preferente" ? i.preferente : origen === "sincosto" ? i.enMaestra && i.costo === null : origen === "fuera" ? !i.enMaestra : true
  );
  const porCategoria = porOrigen.filter((i) => !categoria || i.categoria === categoria);
  const porFamilia = porCategoria.filter((i) => !familia || i.familia === familia);
  const q = busca.trim().toLowerCase();
  const disponibles = porFamilia.filter(
    (i) =>
      !elegidos.has(i.clave) &&
      (!espesor || String(i.espesor) === espesor) &&
      (!q || `${i.sku ?? ""} ${i.descripcion} ${i.codigo ?? ""}`.toLowerCase().includes(q))
  );
  const enDocumento = useMemo(() => items.filter((i) => elegidos.has(i.clave)), [items, elegidos]);

  const poner = (claves: string[], va: boolean) =>
    setElegidos((prev) => {
      const n = new Set(prev);
      for (const c of claves) {
        if (va) n.add(c);
        else n.delete(c);
      }
      return n;
    });

  const selector = (rotulo: string, valor: string, cambiar: (v: string) => void, opciones: string[], sufijo = "") => (
    <label className="text-xs">
      <span className="block font-semibold text-dorado-osc mb-0.5">{rotulo}</span>
      <select className={`${input} w-full`} value={valor} onChange={(e) => cambiar(e.target.value)}>
        <option value="">Todas</option>
        {opciones.map((o) => (
          <option key={o} value={o}>{o}{sufijo}</option>
        ))}
      </select>
    </label>
  );

  const fila = (i: ItemSolicitud, accion: React.ReactNode) => (
    <tr key={i.clave} className="border-t border-gray-100 hover:bg-crema">
      <td className="px-2 py-1.5 font-mono text-xs text-gray-600 whitespace-nowrap">{i.sku ?? ""}</td>
      <td className="px-2 py-1.5">
        {i.descripcion}
        <span className="block text-xs text-gray-500">
          {i.categoria}{i.familia && i.familia !== i.categoria ? ` · ${i.familia}` : ""}
          {!i.enMaestra && <span className="ml-1.5 bg-gray-200 text-gray-700 rounded px-1">fuera de la maestra</span>}
        </span>
      </td>
      <td className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap">{i.costo !== null ? importe(i.costo, i.moneda) : ""}</td>
      <td className="px-2 py-1.5 text-right">{accion}</td>
    </tr>
  );

  const tabla = (lista: ItemSolicitud[], vacio: string, accion: (i: ItemSolicitud) => React.ReactNode) => (
    <div className="overflow-auto max-h-[28rem]">
      <table className="w-full text-xs">
        <thead className="bg-verde text-white sticky top-0">
          <tr>
            <th scope="col" className="text-left px-2 py-2 w-24">SKU</th>
            <th scope="col" className="text-left px-2 py-2">Producto</th>
            <th scope="col" className="text-right px-2 py-2">Costo actual</th>
            <th scope="col" className="px-2 py-2 w-20" />
          </tr>
        </thead>
        <tbody>
          {lista.length === 0 && (
            <tr><td colSpan={4} className="text-center text-gray-500 py-8">{vacio}</td></tr>
          )}
          {lista.map((i) => fila(i, accion(i)))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="bg-white border border-gray-200 rounded p-3 grid gap-3 md:grid-cols-5 items-end">
        <label className="text-xs">
          <span className="block font-semibold text-dorado-osc mb-0.5">Mostrar</span>
          <select className={`${input} w-full`} value={origen} onChange={(e) => { setOrigen(e.target.value); setCategoria(""); setFamilia(""); setEspesor(""); }}>
            <option value="maestra">Su maestra</option>
            <option value="preferente">Donde es preferente</option>
            <option value="sincosto">Sin costo</option>
            <option value="fuera">Fuera de su maestra</option>
            <option value="todos">Todo lo que se compra</option>
          </select>
        </label>
        {selector("Categoria", categoria, (v) => { setCategoria(v); setFamilia(""); setEspesor(""); }, unicos(porOrigen.map((i) => i.categoria)))}
        {selector("Familia", familia, (v) => { setFamilia(v); setEspesor(""); }, unicos(porCategoria.map((i) => i.familia)))}
        {selector("Espesor", espesor, setEspesor, unicos(porFamilia.map((i) => (i.espesor === null ? "" : String(i.espesor)))), " mm")}
        <label className="text-xs">
          <span className="block font-semibold text-dorado-osc mb-0.5">Buscar</span>
          <input className={`${input} w-full`} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="SKU, producto o código" />
        </label>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <section className="bg-white border border-gray-200 rounded overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <h2 className="text-xs font-semibold text-gray-800">Disponibles ({disponibles.length})</h2>
            <button className={boton} disabled={!disponibles.length} onClick={() => poner(disponibles.map((i) => i.clave), true)}>
              Agregar los {disponibles.length}
            </button>
          </div>
          {tabla(disponibles, "Nada por agregar con estos filtros.", (i) => (
            <button className="text-verde underline" onClick={() => poner([i.clave], true)}>Agregar</button>
          ))}
        </section>
        <section className="bg-white border border-dorado rounded overflow-hidden">
          <div className="flex items-center justify-between gap-2 px-3 py-2">
            <h2 className="text-xs font-semibold text-gray-800">En el documento ({enDocumento.length})</h2>
            <button className={boton} disabled={!enDocumento.length} onClick={() => setElegidos(new Set())}>Quitar todos</button>
          </div>
          {tabla(enDocumento, "Aun no hay productos en la solicitud.", (i) => (
            <button className="text-red-700 underline" onClick={() => poner([i.clave], false)}>Quitar</button>
          ))}
        </section>
      </div>

      <form
        method="post"
        action={`/proveedores/${idProveedor}/solicitud-costos/pdf`}
        className="bg-white border border-gray-300 rounded shadow p-3 grid gap-3 md:grid-cols-4 items-end"
      >
        {enDocumento.map((i) => (
          <input key={i.clave} type="hidden" name="item" value={i.clave} />
        ))}
        <label className="text-xs">
          <span className="block font-semibold text-dorado-osc mb-0.5">Responder antes del (opcional)</span>
          <input type="date" name="plazo" className={`${input} w-full`} />
        </label>
        <label className="text-xs md:col-span-2">
          <span className="block font-semibold text-dorado-osc mb-0.5">Nota al proveedor (opcional)</span>
          <input name="notas" className={`${input} w-full`} />
        </label>
        <div className="flex flex-col gap-1.5 text-xs">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" name="conCosto" defaultChecked /> Mostrar el costo actual
          </label>
          <button className="bg-verde text-white font-semibold px-3 py-1.5 rounded disabled:opacity-50" disabled={!enDocumento.length}>
            Descargar PDF ({enDocumento.length})
          </button>
        </div>
      </form>
    </div>
  );
}
