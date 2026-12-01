"use client";

import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import Ventana from "@/components/Ventana";
import { invitarConProductos, sugerenciasProveedores, type Resultado, type Sugerencia } from "@/app/necesidades/acciones";

const ROTULO = "block text-[11px] font-semibold text-dorado-osc uppercase tracking-wide mb-0.5";
const CAMPO = "border border-gray-300 rounded px-2 py-1 text-xs w-full bg-white";
const BTN = "border border-gray-300 bg-white text-gray-800 text-[11px] font-semibold px-3 py-1 rounded min-h-[44px] disabled:opacity-40";
const BTN_VERDE = "bg-verde text-white text-[11px] font-semibold px-3 py-1 rounded min-h-[44px] disabled:opacity-40";
const FOCO = "focus-visible:ring-2 focus-visible:ring-verde";

type Col = { id: number; nombre: string; invitado: boolean; preferente: boolean };

// Elegir, producto por producto, a que proveedor se le pide precio. Vienen marcados todos los que tienen
// el producto en su maestra; lo desmarcado queda como exclusion y esa solicitud no le llega.
export default function ElegirProveedores({
  idNm,
  items,
  familias = {},
  todosProveedores,
  invitadosIds,
  onCerrar,
  onListo,
}: {
  idNm: number;
  items: { id: number; descripcion: string }[];
  familias?: Record<number, string>;
  todosProveedores: { id: number; nombre: string }[];
  invitadosIds: number[];
  onCerrar: () => void;
  onListo: () => void;
}) {
  const [sug, setSug] = useState<Sugerencia[] | null>(null);
  const [extra, setExtra] = useState<{ id: number; nombre: string }[]>([]);
  const [marcas, setMarcas] = useState<Set<string>>(new Set());
  const [elegir, setElegir] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  useEffect(() => {
    sugerenciasProveedores(idNm).then((r) => {
      if (!r.ok) return setError(r.error ?? "No se pudieron cargar las sugerencias.");
      const lista = r.datos ?? [];
      setSug(lista);
      // D3: marcados por defecto todos los que tienen el producto en su maestra y aun no estan invitados.
      setMarcas(new Set(lista.filter((s) => s.invitado == null).map((s) => `${s.id_item}:${s.id_proveedor}`)));
    });
  }, [idNm]);

  const cols: Col[] = useMemo(() => {
    const m = new Map<number, Col>();
    for (const s of sug ?? []) {
      const c = m.get(s.id_proveedor) ?? { id: s.id_proveedor, nombre: s.proveedor, invitado: s.invitado != null, preferente: false };
      if (s.es_preferente) c.preferente = true;
      m.set(s.id_proveedor, c);
    }
    for (const x of extra) if (!m.has(x.id)) m.set(x.id, { id: x.id, nombre: x.nombre, invitado: invitadosIds.includes(x.id), preferente: false });
    return [...m.values()];
  }, [sug, extra, invitadosIds]);
  const maestra = useMemo(() => new Map((sug ?? []).map((s) => [`${s.id_item}:${s.id_proveedor}`, s])), [sug]);

  // Los productos van agrupados por familia, nunca en una lista plana.
  const grupos = useMemo(() => {
    const m = new Map<string, { id: number; descripcion: string }[]>();
    for (const i of items) {
      const f = familias[i.id] || "Sin familia";
      m.set(f, [...(m.get(f) ?? []), i]);
    }
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0], "es"));
  }, [items, familias]);

  const clave = (i: number, p: number) => `${i}:${p}`;
  function poner(claves: string[], valor: boolean) {
    setMarcas((a) => {
      const n = new Set(a);
      for (const k of claves) (valor ? n.add(k) : n.delete(k));
      return n;
    });
  }
  const conteo = (p: number) => items.filter((i) => marcas.has(clave(i.id, p))).length;
  const aInvitar = cols.filter((c) => !c.invitado && conteo(c.id) > 0);

  function enviar() {
    setError(null);
    empezar(async () => {
      for (const c of aInvitar) {
        const r: Resultado = await invitarConProductos(idNm, c.id, items.filter((i) => marcas.has(clave(i.id, c.id))).map((i) => i.id));
        if (!r.ok) return setError(`${c.nombre}: ${r.error ?? "No se pudo invitar."}`);
      }
      onListo();
    });
  }

  return (
    <Ventana titulo="Invitar proveedores por producto" subtitulo="Marque a quien le pide precio cada producto" onCerrar={onCerrar} ancho="max-w-5xl">
      {!sug && !error && <p className="text-xs text-gray-600">Cargando sugerencias...</p>}
      {sug && (
        <div className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead className="bg-gray-50 text-gray-700">
                <tr>
                  <th scope="col" className="text-left px-2 py-1.5">Producto</th>
                  <th scope="col" className="px-2 py-1.5 text-[11px] font-semibold">Todos</th>
                  {cols.map((c) => (
                    <th key={c.id} scope="col" className="text-left px-2 py-1.5 align-top min-w-[8rem]">
                      <div className="font-semibold">{c.nombre}</div>
                      {c.invitado ? (
                        <div className="text-[11px] font-normal text-gray-600">ya invitado</div>
                      ) : (
                        <>
                          <div className="text-[11px] font-normal text-gray-600">{conteo(c.id)} de {items.length} productos{c.preferente ? " · ★ preferente" : ""}</div>
                          <label className={`inline-flex items-center gap-1 text-[11px] font-normal min-h-[44px] ${FOCO}`}>
                            <input type="checkbox" className="h-4 w-4" checked={conteo(c.id) === items.length}
                              onChange={(e) => poner(items.map((i) => clave(i.id, c.id)), e.target.checked)} />
                            todos
                          </label>
                        </>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {grupos.map(([familia, lista]) => (
                  <Fragment key={familia}>
                    <tr>
                      <th scope="rowgroup" colSpan={cols.length + 2} className="text-left bg-crema text-dorado-osc uppercase text-[11px] px-2 py-1">{familia}</th>
                    </tr>
                    {lista.map((i) => (
                  <tr key={i.id} className="border-t border-gray-100">
                    <th scope="row" className="text-left font-semibold px-2 py-1">{i.descripcion}</th>
                    {(() => {
                      const libres = cols.filter((c) => !c.invitado);
                      const marcados = libres.filter((c) => marcas.has(clave(i.id, c.id))).length;
                      const todos = libres.length > 0 && marcados === libres.length;
                      const parcial = marcados > 0 && marcados < libres.length;
                      return (
                        <td className="px-2 py-1">
                          <label className={`flex items-center justify-center gap-1 text-[11px] min-h-[44px] min-w-[44px] cursor-pointer ${FOCO}`}>
                            <input
                              type="checkbox"
                              className={`h-5 w-5 ${FOCO}`}
                              aria-label={`Pedir ${i.descripcion} a todos los proveedores`}
                              checked={todos}
                              ref={(el) => { if (el) el.indeterminate = parcial; }}
                              disabled={libres.length === 0}
                              onChange={(e) => poner(libres.map((c) => clave(i.id, c.id)), e.target.checked)}
                            />
                            todos
                          </label>
                        </td>
                      );
                    })()}
                    {cols.map((c) => {
                      const m = maestra.get(clave(i.id, c.id));
                      const k = clave(i.id, c.id);
                      return (
                        <td key={c.id} className="px-2 py-0">
                          <label className={`flex items-center gap-2 min-h-[44px] min-w-[44px] ${c.invitado ? "text-gray-600" : "cursor-pointer"}`}>
                            <input type="checkbox" className={`h-5 w-5 ${FOCO}`} disabled={c.invitado} checked={marcas.has(k)}
                              aria-label={`Pedir ${i.descripcion} a ${c.nombre}`}
                              onChange={(e) => poner([k], e.target.checked)} />
                            <span className="text-[11px] text-gray-600">
                              {c.invitado ? "ya invitado" : m ? (m.es_preferente ? "★ preferente" : "en maestra") : "sin precio de maestra"}
                            </span>
                          </label>
                        </td>
                      );
                    })}
                  </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[16rem]">
              <label htmlFor="nm-agregar-prov" className={ROTULO}>Agregar otro proveedor</label>
              <select id="nm-agregar-prov" className={CAMPO} value={elegir} onChange={(e) => setElegir(e.target.value)}>
                <option value="">-- elija --</option>
                {todosProveedores.filter((p) => !cols.some((c) => c.id === p.id)).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </div>
            <button type="button" className={BTN} disabled={!elegir} onClick={() => {
              const p = todosProveedores.find((x) => x.id === Number(elegir));
              if (p) setExtra((a) => [...a, p]);
              setElegir("");
            }}>Agregar columna</button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3 pt-3">
        <button type="button" className={BTN} onClick={onCerrar}>Cancelar</button>
        <button type="button" className={BTN_VERDE} disabled={pendiente || aInvitar.length === 0} onClick={enviar}>
          {pendiente ? "Invitando..." : `Invitar a ${aInvitar.length} proveedores`}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-red-700 font-semibold pt-2">{error}</p>}
    </Ventana>
  );
}
