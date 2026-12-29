"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Ventana from "@/components/Ventana";
import { buscarItemsCompra, editarSolicitud, editarSolicitudProveedor, type ItemBuscado } from "@/app/necesidades/acciones";

type Item = { id: number; descripcion: string; unidad: string | null; cantidad: number };
type Solicitud = { id: number; folio: string; estado: string; fecha_entrega: string | null; direccion_destino: string | null; notas?: string | null };

const CAMPO = "border border-gray-300 rounded px-2 py-1 text-xs w-full bg-white";
const ROTULO = "block text-xs font-semibold text-dorado-osc uppercase mb-0.5";
const num = (t: string) => Number(t.replace(",", "."));

// Solo para solicitudes que todavia no se envian a ningun proveedor: se cambia todo en una ventana.
export default function EditarSolicitud({ idNm, idPais, sc, items, invitados, className, proveedor }: {
  idNm: number;
  idPais: number;
  sc: Solicitud;
  items: Item[];
  invitados: { id: number; nombre: string }[];
  className: string;
  // Si viene, el cambio es solo para ese proveedor y no toca a los demas.
  proveedor?: { id: number; nombre: string };
}) {
  const router = useRouter();
  const [abierta, setAbierta] = useState(false);
  const [fecha, setFecha] = useState("");
  const [direccion, setDireccion] = useState("");
  const [notas, setNotas] = useState("");
  const [cantidades, setCantidades] = useState<Record<number, string>>({});
  const [quitar, setQuitar] = useState<number[]>([]);
  const [nuevos, setNuevos] = useState<{ it: ItemBuscado; cantidad: string }[]>([]);
  const [maestra, setMaestra] = useState<number[]>([]);
  const [busca, setBusca] = useState("");
  const [encontrados, setEncontrados] = useState<ItemBuscado[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  const ultima = useRef(0);

  useEffect(() => {
    const n = ++ultima.current;
    if (busca.trim().length < 2) return setEncontrados([]);
    const t = setTimeout(async () => {
      const r = await buscarItemsCompra(busca, idPais);
      if (n === ultima.current) setEncontrados(r);
    }, 250);
    return () => clearTimeout(t);
  }, [busca, idPais]);

  function abrir() {
    setFecha(sc.fecha_entrega ?? "");
    setDireccion(sc.direccion_destino ?? "");
    setNotas(sc.notas ?? "");
    setCantidades({});
    setQuitar([]);
    setNuevos([]);
    setMaestra([]);
    setBusca("");
    setError(null);
    setAbierta(true);
  }

  function guardar() {
    setError(null);
    const cambios = items
      .filter((i) => !quitar.includes(i.id) && cantidades[i.id] !== undefined && num(cantidades[i.id]) !== Number(i.cantidad))
      .map((i) => ({ id_item: i.id, cantidad: num(cantidades[i.id]) }));
    const agregar = nuevos.map((n) => ({
      id_materia_prima: n.it.tipo === "materia_prima" ? n.it.id : null,
      id_producto: n.it.tipo === "producto" ? n.it.id : null,
      cantidad: num(n.cantidad),
    }));
    if ([...cambios, ...agregar].some((x) => !(x.cantidad > 0))) return setError("Cada producto necesita una cantidad mayor que cero.");
    if (items.length - quitar.length + agregar.length === 0) return setError("La solicitud no puede quedar sin productos.");
    empezar(async () => {
      const r = proveedor
        ? await editarSolicitudProveedor(idNm, sc.id, proveedor.id, { cantidades: cambios, quitar, agregar })
        : await editarSolicitud(idNm, sc.id, { fecha, direccion, notas, cantidades: cambios, quitar, agregar, maestra });
      if (!r.ok) return setError(r.error ?? "No se pudo guardar.");
      setAbierta(false);
      router.refresh();
    });
  }

  return (
    <>
      <button type="button" className={className} onClick={abrir}>{proveedor ? "Editar para este proveedor" : "Editar solicitud"}</button>
      {abierta && (
        <Ventana titulo={`Editar ${sc.folio}`} subtitulo={proveedor ? `Solo lo que recibe ${proveedor.nombre}; los demas no cambian` : "Aún no se envia a ningún proveedor"} onCerrar={() => setAbierta(false)}>
          <div className="space-y-3 text-xs text-gray-900">
            {sc.estado === "Adjudicada" && <p className="text-amber-700">Está adjudicada: al guardar vuelve a cotización y conserva los precios.</p>}
            {!proveedor && <div className="grid gap-2 sm:grid-cols-2">
              <label><span className={ROTULO}>Fecha de entrega</span><input type="date" className={CAMPO} value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
              <label><span className={ROTULO}>Dirección de entrega</span><input className={CAMPO} value={direccion} onChange={(e) => setDireccion(e.target.value)} placeholder="La de la necesidad" /></label>
              <label className="sm:col-span-2"><span className={ROTULO}>Notas</span><textarea className={CAMPO} rows={2} value={notas} onChange={(e) => setNotas(e.target.value)} /></label>
            </div>}
            <div className="overflow-x-auto"><table className="w-full">
              <tbody>
                {items.map((i) => {
                  const fuera = quitar.includes(i.id);
                  return (
                    <tr key={i.id} className="border-t border-gray-100">
                      <td className={`py-1 ${fuera ? "line-through text-gray-500" : ""}`}>{i.descripcion}{i.unidad ? ` (${i.unidad})` : ""}</td>
                      <td className="py-1 text-right">
                        <input inputMode="decimal" disabled={fuera} aria-label={`Cantidad de ${i.descripcion}`} className="border border-gray-300 rounded px-2 py-1 w-24 text-right disabled:opacity-40" value={cantidades[i.id] ?? String(i.cantidad)} onChange={(e) => setCantidades({ ...cantidades, [i.id]: e.target.value })} />
                      </td>
                      <td className="py-1 text-right w-20">
                        <button type="button" className="text-red-700 underline" onClick={() => setQuitar(fuera ? quitar.filter((x) => x !== i.id) : [...quitar, i.id])}>{fuera ? "Dejar" : "Quitar"}</button>
                      </td>
                    </tr>
                  );
                })}
                {nuevos.map((n, k) => (
                  <tr key={`${n.it.tipo}-${n.it.id}`} className="border-t border-gray-100 bg-crema">
                    <td className="py-1">{n.it.descripcion} <span className="text-gray-500">(nuevo)</span></td>
                    <td className="py-1 text-right">
                      <input inputMode="decimal" aria-label={`Cantidad de ${n.it.descripcion}`} className="border border-gray-300 rounded px-2 py-1 w-24 text-right" value={n.cantidad} onChange={(e) => setNuevos(nuevos.map((x, j) => (j === k ? { ...x, cantidad: e.target.value } : x)))} />
                    </td>
                    <td className="py-1 text-right">
                      <button type="button" className="text-red-700 underline" onClick={() => setNuevos(nuevos.filter((_, j) => j !== k))}>Quitar</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table></div>
            <div>
              <label htmlFor="es-busca" className={ROTULO}>Agregar materia prima o producto</label>
              <input id="es-busca" className={CAMPO} value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nombre o SKU (mínimo 2 letras)" autoComplete="off" />
              {encontrados.length > 0 && (
                <ul className="border border-gray-300 rounded mt-1 max-h-40 overflow-y-auto">
                  {encontrados.map((it) => (
                    <li key={`${it.tipo}-${it.id}`}>
                      <button type="button" className="w-full text-left px-2 py-1 hover:bg-crema" onClick={() => { if (!nuevos.some((n) => n.it.id === it.id && n.it.tipo === it.tipo)) setNuevos([...nuevos, { it, cantidad: "1" }]); setBusca(""); setEncontrados([]); }}>
                        {it.descripcion} <span className="text-gray-500">· {it.tipo === "producto" ? "producto" : "materia prima"}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {!proveedor && nuevos.length > 0 && invitados.length > 0 && (
              <fieldset className="border border-gray-200 rounded p-2">
                <legend className={ROTULO}>Agregar lo nuevo a la maestra de</legend>
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {invitados.map((p) => (
                    <label key={p.id} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={maestra.includes(p.id)} onChange={(e) => setMaestra(e.target.checked ? [...maestra, p.id] : maestra.filter((x) => x !== p.id))} />
                      {p.nombre}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {error && <p role="alert" className="text-red-700">{error}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="border border-gray-300 rounded px-3 py-1 font-semibold" onClick={() => setAbierta(false)}>Cancelar</button>
              <button type="button" className="bg-verde text-white rounded px-3 py-1 font-semibold disabled:opacity-40" disabled={pendiente} onClick={guardar}>{pendiente ? "Guardando..." : "Guardar"}</button>
            </div>
          </div>
        </Ventana>
      )}
    </>
  );
}
