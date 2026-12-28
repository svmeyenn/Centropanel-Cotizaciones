"use client";

import { BanderaDe } from "@/components/Bandera";

import { Fragment, useEffect, useMemo, useState, useTransition } from "react";
import { advertenciaEps } from "@/app/configurador/acciones";
import { pesos, porcentaje, unidades, conIva, monedaDelPais, textoMedidas } from "@/lib/formato";
import ProveedoresDelItem, { type ProveedorDeItem } from "@/components/ProveedoresDelItem";
import { nombreImpuesto } from "@/lib/impuesto";
import {
  actualizarProducto,
  volverAPrecioAutomatico,
  cambiarActivoProducto,
  marcarPanelEstandar,
  editarComposicionPanel,
  eliminarProducto,
  asignarGrupoFamilia,
  asignarGrupoProducto,
  type DatosProducto,
} from "@/app/productos/acciones";
import { GRUPOS_DESCUENTO, GRUPO_PRODUCTOS } from "@/lib/descuentos";
import type { MateriaVenta } from "@/components/Configurador";
import type { Pais } from "@/types/database";
import Ventana from "@/components/Ventana";
import BotonExportar from "@/components/BotonExportar";

interface ProductoFila {
  id: number;
  sku?: string | null;
  descripcion: string;
  id_eps?: number | null;
  id_placa_a?: number | null;
  id_placa_b?: number | null;
  tipo: string;
  familia?: string | null;
  subfamilia?: string | null;
  activo: boolean;
  espesor_total?: number | string | null;
  costo_unitario?: number | null;
  precio_venta: number;
  margen_aplicado?: number | null;
  precio_manual?: boolean | null;
  id_pais?: number | null;
  // Excepcion de descuento del producto; null hereda el de su familia.
  grupo_descuento?: string | null;
  // Datos de carga para el flete.
  ancho_mm?: number | null;
  largo_mm?: number | null;
  alto_mm?: number | null;
  peso_kg?: number | null;
  // Estrella de panel estandar: la marca el administrador del catalogo.
  es_estandar?: boolean;
}

const kg = (n: number) => `${n.toLocaleString("es-CL", { maximumFractionDigits: 2 })} kg`;

export default function TablaProductos({
  productos,
  esAdmin,
  ivaPorPais,
  materias = [],
  paises = [],
  esAdminGeneral = false,
  gruposFamilia = {},
  advertencias = {},
  pesoUsado = {},
  medidas = {},
  preferentes = {},
  proveedoresDe = {},
}: {
  // Peso con que se cotiza el flete de cada producto, y de donde sale (ficha, calculado o falta).
  pesoUsado?: Record<number, { peso: number | null; origen: string }>;
  // Largo y ancho maximo de cada panel: distingue un panel de 488 de uno de 244 con la misma descripcion.
  medidas?: Record<number, { largo: number; ancho: number }>;
  productos: ProductoFila[];
  esAdmin: boolean;
  materias?: MateriaVenta[];
  ivaPorPais: Record<number, number>;
  paises?: Pais[];
  esAdminGeneral?: boolean;
  // Grupo de descuento de cada familia del catalogo.
  gruposFamilia?: Record<string, string>;
  // Paneles con una plancha EPS que no calza con sus placas, por id, con el aviso.
  advertencias?: Record<number, string>;
  // Proveedor preferente de cada producto comprado, y el costo que cobra.
  preferentes?: Record<number, { proveedor: string; costo: number }>;
  // Los proveedores de cada producto comprado, para elegir el preferente con un check.
  proveedoresDe?: Record<number, ProveedorDeItem[]>;
}) {
  const [busca, setBusca] = useState("");
  const [familia, setFamilia] = useState("");
  // Familias y subfamilias plegadas. Se guarda lo cerrado y no lo abierto:
  // asi el catalogo sigue apareciendo entero y el que quiera lo va cerrando.
  const [cerradas, setCerradas] = useState<Set<string>>(new Set());
  const plegado = (clave: string) => cerradas.has(clave);
  const plegar = (clave: string) =>
    setCerradas((x) => {
      const n = new Set(x);
      if (n.has(clave)) n.delete(clave);
      else n.add(clave);
      return n;
    });
  const [soloActivos, setSoloActivos] = useState(true);
  const [soloAdvertidos, setSoloAdvertidos] = useState(false);
  const [soloSinPeso, setSoloSinPeso] = useState(false);
  const [soloEstandar, setSoloEstandar] = useState(false);
  const [advComp, setAdvComp] = useState<string | null>(null);
  const [editando, setEditando] = useState<number | null>(null);
  const [form, setForm] = useState<DatosProducto | null>(null);
  // Cada producto con el IVA de su mercado.
  const ivaDe = (idPais?: number | null) => ivaPorPais[idPais ?? 0] ?? 0;
  const iva = ivaDe(form?.id_pais);
  // IVA en Chile, IGV en Peru: el del producto en edicion y, en la lista, el
  // del mercado activo o los dos en la vista Todos.
  const impuesto = nombreImpuesto(paises, form?.id_pais ?? null);
  const impuestoLista = nombreImpuesto(paises, paises.length === 1 ? paises[0].id : null);
  // Composicion del panel en edicion. Un panel mal armado solo se podia
  // arreglar creando otro y desactivando el anterior.
  const [comp, setComp] = useState({ eps: "", a: "", b: "" });
  const [avisoComp, setAvisoComp] = useState<string | null>(null);
  const [confirmarBorrar, setConfirmarBorrar] = useState<number | null>(null);

  const listaEps = useMemo(
    () => materias.filter((m) => m.tipo === "EPS"),
    [materias]
  );
  const listaPlacas = useMemo(
    () => materias.filter((m) => m.tipo === "Placa"),
    [materias]
  );
  // Costo, neto, PVP y margen son el mismo numero visto de cuatro maneras: se
  // guardan costo y neto, y los otros dos se derivan. Mientras se escribe en
  // uno se respeta lo tecleado y los demas ya se muestran recalculados.
  const [enFoco, setEnFoco] = useState<
    "costo" | "neto" | "pvp" | "margen" | null
  >(null);
  const [tecleado, setTecleado] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  const filtrados = useMemo(() => {
    const q = busca.trim().toLowerCase();
    // El SKU se encuentra tal como esta escrito (PR-00004) o sin guion ni espacios (pr00004, 00004).
    const qSku = q.replace(/[\s-]/g, "");
    return productos.filter(
      (p) =>
        (!soloActivos || p.activo) &&
        (!soloAdvertidos || advertencias[p.id] != null) &&
        (!soloEstandar || p.es_estandar) &&
        (!soloSinPeso || (p.tipo !== "Servicio" && pesoUsado[p.id]?.peso == null)) &&
        (!familia || (p.familia ?? "Otros") === familia) &&
        (!q ||
          p.descripcion.toLowerCase().includes(q) ||
          (p.sku ?? "").toLowerCase().includes(q) ||
          (qSku !== "" && (p.sku ?? "").toLowerCase().replace(/[\s-]/g, "").includes(qSku)) ||
          (p.familia ?? "").toLowerCase().includes(q) ||
          (p.subfamilia ?? "").toLowerCase().includes(q) ||
          (medidas[p.id] != null && `${medidas[p.id].largo} ${medidas[p.id].ancho}`.includes(q))),
    );
  }, [busca, soloActivos, soloAdvertidos, soloEstandar, soloSinPeso, advertencias, pesoUsado, medidas, familia, productos]);

  // El catalogo se lee en dos niveles: familia (Paneles SIP, Madera,
  // Tornillos...) y dentro de ella subfamilia (APA / Smart, Pino Bruta,
  // Amarillo #10[5.0]...). Una lista plana de decenas de tornillos obliga a
  // recorrerla entera para dar con lo que se busca.
  const grupos = useMemo(() => {
    const porFamilia = new Map<string, Map<string, ProductoFila[]>>();
    for (const p of filtrados) {
      const f = p.familia ?? "Otros";
      const sf = p.subfamilia ?? "";
      let subs = porFamilia.get(f);
      if (!subs) {
        subs = new Map();
        porFamilia.set(f, subs);
      }
      const lista = subs.get(sf);
      if (lista) lista.push(p);
      else subs.set(sf, [p]);
    }
    const cmp = (a: string, b: string) => a.localeCompare(b, "es");
    return [...porFamilia.entries()]
      .sort((a, b) => cmp(a[0], b[0]))
      .map(([familia, subs]) => ({
        familia,
        total: [...subs.values()].reduce((n, l) => n + l.length, 0),
        // Dentro del subgrupo, los paneles ordenados por espesor y no por
        // nombre: alfabeticamente el 100 va antes que el 96.
        subgrupos: [...subs.entries()]
          .sort((a, b) => cmp(a[0], b[0]))
          .map(([subfamilia, lista]) => ({
            subfamilia,
            lista: [...lista].sort((x, y) => {
              const ex = Number(x.espesor_total ?? NaN);
              const ey = Number(y.espesor_total ?? NaN);
              if (Number.isFinite(ex) && Number.isFinite(ey) && ex !== ey) {
                return ex - ey;
              }
              return cmp(x.descripcion, y.descripcion);
            }),
          })),
      }));
  }, [filtrados]);

  const enEdicion = productos.find((p) => p.id === editando) ?? null;

  function editar(p: ProductoFila) {
    setEditando(p.id);
    setComp({
      eps: p.id_eps ? String(p.id_eps) : "",
      a: p.id_placa_a ? String(p.id_placa_a) : "",
      b: p.id_placa_b ? String(p.id_placa_b) : "",
    });
    setError(null);
    setEnFoco(null);
    setForm({
      descripcion: p.descripcion,
      costo_unitario: Number(p.costo_unitario ?? 0),
      precio_venta: Number(p.precio_venta),
      precio_manual: Boolean(p.precio_manual),
      activo: p.activo,
      id_pais: p.id_pais ?? null,
      ancho_mm: p.ancho_mm ?? null,
      largo_mm: p.largo_mm ?? null,
      alto_mm: p.alto_mm ?? null,
      peso_kg: p.peso_kg ?? null,
    });
  }

  function guardar() {
    if (!form || editando == null) return;
    setError(null);
    empezar(async () => {
      const r = await actualizarProducto(editando, form);
      if (r?.error) setError(r.error);
      else {
        setEditando(null);
        setForm(null);
      }
    });
  }

  const input = "border border-gray-300 rounded px-2 py-1 text-sm w-full";
  const esPanel = enEdicion?.tipo === "Panel SIP";
  const esReventa = enEdicion?.tipo === "Reventa";
  const margenForm =
    form && form.precio_venta > 0
      ? (form.precio_venta - form.costo_unitario) / form.precio_venta
      : null;

  // La advertencia en vivo mientras se cambia la composicion de un panel.
  useEffect(() => {
    if (editando == null) return;
    let vigente = true;
    advertenciaEps(comp.eps ? Number(comp.eps) : null, comp.a ? Number(comp.a) : null, comp.b ? Number(comp.b) : null).then((m) => {
      if (vigente) setAdvComp(m);
    });
    return () => {
      vigente = false;
    };
  }, [editando, comp.eps, comp.a, comp.b]);

  const nAdvertidos = Object.keys(advertencias).length;

  return (
    <div className="space-y-3">
      {nAdvertidos > 0 && (
        <div className="bg-amber-50 border border-amber-400 text-amber-900 text-xs rounded p-3 flex flex-wrap items-center gap-x-4 gap-y-1" role="alert">
          <span>
            <strong>Advertencia:</strong> {nAdvertidos} {nAdvertidos === 1 ? "panel esta hecho" : "paneles estan hechos"} con la plancha EPS de 230x115, que es para paneles con yeso (volcanita de 240x120) y no calza con placas de 244x122.
          </span>
          <label className="flex items-center gap-1.5 font-semibold">
            <input type="checkbox" checked={soloAdvertidos} onChange={(e) => setSoloAdvertidos(e.target.checked)} />
            Ver solo esos paneles
          </label>
        </div>
      )}
      <div className="flex flex-wrap gap-3 items-center">
        <input aria-label="Buscar por descripcion o SKU"
          className="border border-gray-300 rounded px-3 py-1.5 text-sm w-72"
          placeholder="Buscar por descripcion o SKU"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />
        <label className="text-sm text-gray-600 flex items-center gap-2">
          <input
            type="checkbox"
            checked={soloActivos}
            onChange={(e) => setSoloActivos(e.target.checked)}
          />
          Solo activos
        </label>
        <label className="text-sm text-gray-600 flex items-center gap-2">
          <input type="checkbox" checked={soloEstandar} onChange={(e) => setSoloEstandar(e.target.checked)} />
          <span aria-hidden="true" className="text-dorado">★</span> Solo paneles estandar
        </label>
        {esAdmin && (
          <label className="text-sm text-gray-600 flex items-center gap-2">
            <input type="checkbox" checked={soloSinPeso} onChange={(e) => setSoloSinPeso(e.target.checked)} />
            Sin peso para el flete
          </label>
        )}
        <select aria-label="Familia"
          className="border border-gray-300 rounded px-2 py-1 text-sm"
          value={familia}
          onChange={(e) => setFamilia(e.target.value)}
        >
          <option value="">Todas las familias</option>
          {[...new Set(productos.map((p) => p.familia ?? "Otros"))]
            .sort((a, b) => a.localeCompare(b, "es"))
            .map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
        </select>
        <BotonExportar
          nombre="catalogo-productos"
          columnas={[
            { titulo: "SKU", valor: (p) => p.sku ?? "" },
            { titulo: "Descripcion", valor: (p) => p.descripcion },
            { titulo: "Tipo", valor: (p) => p.tipo },
            { titulo: "Familia", valor: (p) => p.familia ?? "" },
            { titulo: "Subfamilia", valor: (p) => p.subfamilia ?? "" },
            { titulo: "Espesor", valor: (p) => p.espesor_total ?? "" },
            { titulo: "Largo max mm", valor: (p) => medidas[p.id]?.largo ?? "" },
            { titulo: "Ancho max mm", valor: (p) => medidas[p.id]?.ancho ?? "" },
            { titulo: "Costo", valor: (p) => p.costo_unitario ?? "" },
            { titulo: "Precio neto", valor: (p) => p.precio_venta },
            { titulo: "Peso kg", valor: (p) => pesoUsado[p.id]?.peso ?? "" },
            {
              titulo: "Descuento",
              valor: (p) =>
                p.grupo_descuento ?? gruposFamilia[p.familia ?? ""] ?? GRUPO_PRODUCTOS,
            },
            { titulo: "Estandar", valor: (p) => (p.es_estandar ? "Si" : "") },
            { titulo: "Estado", valor: (p) => (p.activo ? "Activo" : "Inactivo") },
          ]}
          filas={filtrados}
        />
        <button
          onClick={() =>
            setCerradas((x) =>
              x.size > 0 ? new Set() : new Set(grupos.map((g) => g.familia))
            )
          }
          className="border border-gray-300 text-gray-700 text-xs font-semibold px-2 py-1 rounded bg-white"
        >
          {cerradas.size > 0 ? "Abrir todas" : "Cerrar todas"}
        </button>
        <span className="text-sm text-gray-500 ml-auto">
          {filtrados.length} de {productos.length}
        </span>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded p-3">
          {error}
        </div>
      )}

      {form && enEdicion && (
        <Ventana
          titulo={"Ficha del producto"}
          subtitulo={enEdicion?.descripcion ?? ""}
          onCerrar={() => { setEditando(null); setForm(null); }}
          ancho="max-w-4xl"
        >
        <div className="space-y-3">
          <div className="text-sm font-semibold text-verde">
            Modificar producto
          </div>

          {esPanel && materias.length > 0 && (
            <div className="bg-crema border border-dorado rounded p-3 space-y-2">
              <div className="text-xs font-semibold text-verde">
                Composicion del panel
              </div>
              <div className="grid md:grid-cols-3 gap-2">
                <label className="text-xs">
                  <span className="block text-dorado-osc font-semibold mb-0.5">
                    Plancha EPS
                  </span>
                  <select
                    className={input}
                    value={comp.eps}
                    onChange={(e) => setComp({ ...comp, eps: e.target.value })}
                  >
                    <option value="">-- elija --</option>
                    {listaEps.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  <span className="block text-dorado-osc font-semibold mb-0.5">
                    Placa cara A
                  </span>
                  <select
                    className={input}
                    value={comp.a}
                    onChange={(e) => setComp({ ...comp, a: e.target.value })}
                  >
                    <option value="">-- elija --</option>
                    {listaPlacas.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  <span className="block text-dorado-osc font-semibold mb-0.5">
                    Placa cara B
                  </span>
                  <select
                    className={input}
                    value={comp.b}
                    onChange={(e) => setComp({ ...comp, b: e.target.value })}
                  >
                    <option value="">(sin placa: una cara)</option>
                    {listaPlacas.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              {advComp && (
                <div className="text-xs bg-amber-50 border border-amber-400 text-amber-900 rounded p-2" role="alert">
                  <strong>Advertencia:</strong> {advComp}
                </div>
              )}
              <div className="flex flex-wrap gap-2 items-center">
                <button
                  onClick={() =>
                    empezar(async () => {
                      if (editando == null) return;
                      setError(null);
                      setAvisoComp(null);
                      const r = await editarComposicionPanel(
                        editando,
                        Number(comp.eps),
                        Number(comp.a),
                        comp.b ? Number(comp.b) : null,
                        form?.id_pais ?? null
                      );
                      if (r?.error) setError(r.error);
                      else {
                        setAvisoComp(
                          `Panel actualizado: ${r.descripcion ?? ""}. Recargue para ver la lista al dia.`
                        );
                      }
                    })
                  }
                  disabled={pendiente || !comp.eps || !comp.a}
                  className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-40"
                >
                  Actualizar composicion
                </button>
                <span className="text-xs text-gray-600">
                  Recalcula descripcion, espesor, costo y precio. Si esa
                  composicion ya existe, se avisa y no se graba.
                </span>
              </div>
              {avisoComp && (
                <div className="text-xs text-verde font-semibold">
                  {avisoComp}
                </div>
              )}
            </div>
          )}

          <div className="grid md:grid-cols-4 gap-3">
            <div className="text-sm md:col-span-4">
              <span className="block text-dorado-osc font-semibold mb-1">
                Descuento al que pertenece
              </span>
              <GrupoDelProducto
                id={enEdicion?.id ?? 0}
                grupo={enEdicion?.grupo_descuento ?? null}
                deFamilia={
                  gruposFamilia[enEdicion?.familia ?? ""] ?? GRUPO_PRODUCTOS
                }
              />
            </div>
            <label className="text-sm md:col-span-4">
              <span className="block text-dorado-osc font-semibold mb-1">
                Mercado
              </span>
              <select
                className={`${input} md:w-64`}
                value={form.id_pais ?? ""}
                disabled={!esAdminGeneral}
                onChange={(e) =>
                  setForm({ ...form, id_pais: Number(e.target.value) || null })
                }
              >
                {form.id_pais == null && <option value="">--</option>}
                {paises.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.nombre}
                  </option>
                ))}
              </select>
              {!esAdminGeneral && (
                <span className="block text-xs text-gray-500 mt-0.5">
                  Solo el administrador general puede cambiar de mercado.
                </span>
              )}
            </label>
            <label className="text-sm md:col-span-4">
              <span className="block text-dorado-osc font-semibold mb-1">
                Descripcion
              </span>
              <input
                className={input}
                value={form.descripcion}
                onChange={(e) =>
                  setForm({ ...form, descripcion: e.target.value })
                }
              />
            </label>
            <label className="text-sm">
              <span className="block text-dorado-osc font-semibold mb-1">
                Costo unitario
              </span>
              <input
                type="text"
                inputMode="numeric"
                className={`${input} disabled:bg-gray-100`}
                disabled={esPanel || esReventa}
                value={
                  enFoco === "costo" ? tecleado : pesos(form.costo_unitario)
                }
                onFocus={() => {
                  setEnFoco("costo");
                  setTecleado(pesos(form.costo_unitario));
                }}
                onBlur={() => setEnFoco(null)}
                onChange={(e) => {
                  const v = Number(e.target.value.replace(/\D/g, "")) || 0;
                  setTecleado(pesos(v));
                  setForm({ ...form, costo_unitario: v });
                }}
              />
              {esPanel && (
                <span className="text-xs text-gray-500">
                  Sale de las materias primas del panel.
                </span>
              )}
              {esReventa && (
                <span className="text-xs text-gray-500">
                  Sigue al costo de la materia prima que se revende: cambia cuando cambia ese costo.
                </span>
              )}
              {!esPanel && !esReventa && preferentes[enEdicion?.id ?? -1] != null && (
                <span className="text-xs text-gray-500">
                  Es el costo del proveedor preferente: {preferentes[enEdicion?.id ?? -1].proveedor}.
                  Si lo cambia aqui, se actualiza el costo de ese proveedor para este producto.
                </span>
              )}
            </label>
            {!esPanel && !esReventa && enEdicion && esAdmin && (
              <div className="md:col-span-4">
                <ProveedoresDelItem
                  proveedores={proveedoresDe[enEdicion.id] ?? []}
                  monedaMercado={monedaDelPais(enEdicion.id_pais)}
                  onCostoCambiado={(c) => setForm((f) => (f ? { ...f, costo_unitario: c } : f))}
                />
              </div>
            )}
            <label className="text-sm">
              <span className="block text-dorado-osc font-semibold mb-1">
                Precio de venta neto
              </span>
              <input
                type="text"
                inputMode="numeric"
                className={input}
                value={enFoco === "neto" ? tecleado : pesos(form.precio_venta)}
                onFocus={() => {
                  setEnFoco("neto");
                  setTecleado(pesos(form.precio_venta));
                }}
                onBlur={() => setEnFoco(null)}
                onChange={(e) => {
                  const v = Number(e.target.value.replace(/\D/g, "")) || 0;
                  setTecleado(pesos(v));
                  // Tocar el precio a mano lo marca como manual: si no, el
                  // proximo recalculo del catalogo lo pisaria.
                  setForm({ ...form, precio_venta: v, precio_manual: true });
                }}
              />
            </label>
            <label className="text-sm">
              <span className="block text-dorado-osc font-semibold mb-1">
                PVP ({impuesto} {Math.round(iva * 100)}%)
              </span>
              <input
                type="text"
                inputMode="numeric"
                className={input}
                value={
                  enFoco === "pvp"
                    ? tecleado
                    : pesos(conIva(form.precio_venta, iva))
                }
                onFocus={() => {
                  setEnFoco("pvp");
                  setTecleado(pesos(conIva(form.precio_venta, iva)));
                }}
                onBlur={() => setEnFoco(null)}
                onChange={(e) => {
                  const v = Number(e.target.value.replace(/\D/g, "")) || 0;
                  setTecleado(pesos(v));
                  setForm({
                    ...form,
                    precio_venta: Math.round(v / (1 + iva)),
                    precio_manual: true,
                  });
                }}
              />
            </label>
            <label className="text-sm">
              <span className="block text-dorado-osc font-semibold mb-1">
                Margen (%)
              </span>
              <input
                type="text"
                inputMode="decimal"
                className={input}
                value={
                  enFoco === "margen"
                    ? tecleado
                    : margenForm != null
                      ? porcentaje(margenForm * 100)
                      : ""
                }
                onFocus={() => {
                  setEnFoco("margen");
                  setTecleado(
                    margenForm != null ? porcentaje(margenForm * 100) : "",
                  );
                }}
                onBlur={() => setEnFoco(null)}
                onChange={(e) => {
                  const txt = e.target.value.replace(/[^0-9,.-]/g, "");
                  setTecleado(txt);
                  const m = Number(txt.replace(",", ".")) / 100;
                  // Margen sobre el precio: al 100% el precio se iria al
                  // infinito, asi que ahi no se recalcula nada.
                  if (Number.isFinite(m) && m < 1) {
                    setForm({
                      ...form,
                      precio_venta: Math.round(form.costo_unitario / (1 - m)),
                      precio_manual: true,
                    });
                  }
                }}
              />
              <span className="text-xs text-gray-500">
                Sobre el precio, no sobre el costo.
              </span>
            </label>
            <div className="text-sm space-y-2 md:col-span-2">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.precio_manual}
                  onChange={(e) =>
                    setForm({ ...form, precio_manual: e.target.checked })
                  }
                />
                <span className="text-gray-700">
                  Precio manual (no se recalcula con el margen)
                </span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.activo}
                  onChange={(e) =>
                    setForm({ ...form, activo: e.target.checked })
                  }
                />
                <span className="text-gray-700">Activo</span>
              </label>
            </div>
          </div>

          {enEdicion.tipo !== "Servicio" && (
            <fieldset className="border-t border-gray-200 pt-3">
              <legend className="text-xs font-semibold text-verde pr-2">Peso y dimensiones (para cotizar el flete)</legend>
              <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                {(
                  [
                    ["ancho_mm", "Ancho (mm)"],
                    ["largo_mm", "Largo (mm)"],
                    ["alto_mm", "Alto (mm)"],
                    ["peso_kg", "Peso por unidad (kg)"],
                  ] as const
                ).map(([k, etiqueta]) => (
                  <label key={k} className="text-sm">
                    <span className="block text-dorado-osc font-semibold mb-1">{etiqueta}</span>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      className={input}
                      value={form[k] ?? ""}
                      onChange={(e) => setForm({ ...form, [k]: e.target.value === "" ? null : Number(e.target.value) })}
                    />
                  </label>
                ))}
                <div className="text-sm">
                  <span className="block text-dorado-osc font-semibold mb-1">Peso que usa el flete</span>
                  {pesoUsado[enEdicion.id]?.peso != null ? (
                    <span className="tabular-nums">
                      {kg(pesoUsado[enEdicion.id].peso as number)}
                      <span className="block text-xs text-gray-500">
                        {pesoUsado[enEdicion.id].origen === "calculado" ? "calculado de sus placas y EPS" : "de esta ficha"}
                      </span>
                    </span>
                  ) : (
                    <span className="text-red-700">Falta</span>
                  )}
                </div>
              </div>
              <p className="text-xs text-gray-500 mt-1">
                {esPanel
                  ? "En un panel SIP el peso se calcula solo de sus placas y su EPS: cargue el peso de las placas y la densidad del EPS en Materias primas. Complete el peso aqui solo si quiere fijarlo a mano."
                  : "Si no se carga, el flete de este producto no se puede calcular."}
              </p>
            </fieldset>
          )}

          <p className="text-xs text-gray-500">
            La composicion (EPS y placas) no se edita aqui: cambiarla
            convertiria el panel en otro y dejaria las cotizaciones viejas
            apuntando a algo distinto. Para un panel diferente use el
            configurador.
          </p>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={guardar}
              disabled={pendiente}
              className="bg-verde text-white text-xs font-semibold px-3 py-1 rounded disabled:opacity-50"
            >
              {pendiente ? "Grabando..." : "Grabar"}
            </button>
            {enEdicion.tipo === "Panel SIP" && (
              <button
                onClick={() =>
                  empezar(async () => {
                    const r = await volverAPrecioAutomatico(enEdicion.id);
                    if (r?.error) setError(r.error);
                    else {
                      setEditando(null);
                      setForm(null);
                    }
                  })
                }
                disabled={pendiente}
                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-50"
                title="Recalcula el precio desde el costo y el margen objetivo"
              >
                Volver al precio automatico
              </button>
            )}
            <button
              onClick={() => {
                setEditando(null);
                setForm(null);
              }}
              className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
            >
              Cancelar
            </button>
          </div>
        </div>
        </Ventana>
      )}

      <div className="bg-white border border-gray-200 rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-verde text-white">
              <tr>
                <th scope="col" className="text-left px-3 py-2 w-24">SKU</th>
                <th scope="col" className="text-left px-3 py-2">Descripcion</th>
                {esAdmin && <th scope="col" className="text-right px-3 py-2">Espesor</th>}
                {esAdmin && <th scope="col" className="text-right px-3 py-2">Costo</th>}
                <th scope="col" className="text-right px-3 py-2">Precio neto</th>
                <th scope="col" className="text-right px-3 py-2">PVP c/{impuestoLista}</th>
                {esAdmin && <th scope="col" className="text-right px-3 py-2">Margen</th>}
                {esAdmin && <th scope="col" className="text-right px-3 py-2">Peso</th>}
                <th scope="col" className="text-left px-3 py-2">Estado</th>
                {esAdmin && <th scope="col" className="px-3" />}
              </tr>
            </thead>
            <tbody>
              {filtrados.length === 0 && (
                <tr>
                  <td
                    colSpan={esAdmin ? 10 : 5}
                    className="text-center text-gray-500 py-8"
                  >
                    Sin productos que coincidan.
                  </td>
                </tr>
              )}
              {grupos.map((g) => (
                <Fragment key={g.familia}>
                  <tr className="bg-crema border-t border-dorado">
                    <td
                      colSpan={esAdmin ? 10 : 5}
                      className="px-3 py-1.5 text-xs font-semibold text-verde uppercase tracking-wide"
                    >
                      <button
                        onClick={() => plegar(g.familia)}
                        className="mr-2 text-gray-500 w-4 text-center"
                        title={plegado(g.familia) ? "Abrir familia" : "Cerrar familia"}
                      >
                        {plegado(g.familia) ? "+" : "−"}
                      </button>
                      {g.familia}
                      <span className="ml-2 font-normal normal-case text-gray-500">
                        {g.total}
                      </span>
                      {esAdmin && (
                        <SelectorGrupoDescuento
                          familia={g.familia}
                          grupo={gruposFamilia[g.familia] ?? GRUPO_PRODUCTOS}
                        />
                      )}
                    </td>
                  </tr>
                  {!plegado(g.familia) &&
                    g.subgrupos.map((sg) => (
                    <Fragment key={sg.subfamilia}>
                      {sg.subfamilia && (
                        <tr className="border-t border-gray-100">
                          <td
                            colSpan={esAdmin ? 10 : 5}
                            className="px-3 pt-2 pb-1 pl-6 text-xs font-semibold text-dorado-osc"
                          >
                            <button
                              onClick={() => plegar(`${g.familia}/${sg.subfamilia}`)}
                              className="mr-2 text-gray-500 w-4 text-center"
                              title={
                                plegado(`${g.familia}/${sg.subfamilia}`)
                                  ? "Abrir subfamilia"
                                  : "Cerrar subfamilia"
                              }
                            >
                              {plegado(`${g.familia}/${sg.subfamilia}`) ? "+" : "−"}
                            </button>
                            {sg.subfamilia}
                            <span className="ml-2 font-normal text-gray-500">
                              {sg.lista.length}
                            </span>
                          </td>
                        </tr>
                      )}
                      {!plegado(`${g.familia}/${sg.subfamilia}`) &&
                        sg.lista.map((p) => (
                        <tr
                          key={p.id}
                          className="border-t border-gray-100 hover:bg-crema"
                        >
                          <td className="px-3 py-2 pl-6 text-gray-500 font-mono text-xs">
                            <BanderaDe idPais={p.id_pais} />
                            {p.sku ?? ""}
                          </td>
                          <td className="px-3 py-2">
                            {esAdmin ? (
                              <button
                                onClick={() => editar(p)}
                                className="text-verde underline text-left"
                                title="Ver la ficha del producto"
                              >
                                {p.descripcion}
                              </button>
                            ) : (
                              p.descripcion
                            )}
                            {p.tipo === "Panel SIP" && (
                              <EstrellaEstandar
                                estandar={Boolean(p.es_estandar)}
                                editable={esAdmin}
                                descripcion={p.descripcion}
                                onCambiar={(v) =>
                                  empezar(async () => {
                                    setError(null);
                                    const r = await marcarPanelEstandar(p.id, v);
                                    if (r?.error) setError(r.error);
                                  })
                                }
                              />
                            )}
                            {advertencias[p.id] && (
                              <span
                                className="ml-2 text-xs bg-amber-100 text-amber-900 border border-amber-400 px-1.5 py-0.5 rounded"
                                title={advertencias[p.id]}
                              >
                                EPS no calza
                              </span>
                            )}
                            {p.precio_manual && (
                              <span
                                className="ml-2 text-xs bg-dorado text-white px-1.5 py-0.5 rounded"
                                title="Precio fijado a mano: no se recalcula con el margen"
                              >
                                precio manual
                              </span>
                            )}
                          {textoMedidas(medidas[p.id]?.largo, medidas[p.id]?.ancho) && (
                              <span className="block text-xs leading-tight text-gray-500">{textoMedidas(medidas[p.id]?.largo, medidas[p.id]?.ancho)}</span>
                            )}
                          </td>
                          {esAdmin && (
                            <td className="px-3 py-2 text-right text-gray-600">
                              {p.espesor_total
                                ? `${unidades(p.espesor_total)} mm`
                                : ""}
                            </td>
                          )}
                          {esAdmin && (
                            <td className="px-3 py-2 text-right">
                              {pesos(p.costo_unitario)}
                              {preferentes[p.id] != null && (
                                <div
                                  className="text-xs text-gray-500 max-w-[10rem] ml-auto truncate"
                                  title={`Proveedor preferente: ${preferentes[p.id].proveedor}`}
                                >
                                  {preferentes[p.id].proveedor}
                                </div>
                              )}
                            </td>
                          )}
                          <td className="px-3 py-2 text-right font-semibold">
                            {pesos(p.precio_venta)}
                          </td>
                          <td className="px-3 py-2 text-right text-gray-600">
                            {pesos(conIva(p.precio_venta, ivaDe(p.id_pais)))}
                          </td>
                          {esAdmin && (
                            <td className="px-3 py-2 text-right text-gray-600">
                              {p.margen_aplicado != null
                                ? `${porcentaje(p.margen_aplicado * 100)} %`
                                : ""}
                            </td>
                          )}
                          {esAdmin && (
                            <td className="px-3 py-2 text-right tabular-nums text-gray-600">
                              {p.tipo === "Servicio" ? (
                                ""
                              ) : pesoUsado[p.id]?.peso != null ? (
                                <span title={pesoUsado[p.id].origen === "calculado" ? "Calculado de sus placas y EPS" : "Cargado en la ficha"}>
                                  {kg(pesoUsado[p.id].peso as number)}
                                </span>
                              ) : (
                                <span className="text-red-700">falta</span>
                              )}
                            </td>
                          )}
                          <td className="px-3 py-2">
                            {p.activo ? (
                              <span className="text-green-700">Activo</span>
                            ) : (
                              <span className="text-gray-500">Inactivo</span>
                            )}
                          </td>
                          {esAdmin && (
                            <td className="px-2 py-2 text-right whitespace-nowrap">
                              <button
                                onClick={() => editar(p)}
                                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded mr-2"
                              >
                                editar
                              </button>
                              <button
                                onClick={() =>
                                  empezar(async () => {
                                    await cambiarActivoProducto(
                                      p.id,
                                      !p.activo,
                                    );
                                  })
                                }
                                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
                              >
                                {p.activo ? "desactivar" : "activar"}
                              </button>
                              {confirmarBorrar === p.id ? (
                                <>
                                  <button
                                    onClick={() =>
                                      empezar(async () => {
                                        setError(null);
                                        const r = await eliminarProducto(p.id);
                                        if (r?.error) setError(r.error);
                                        setConfirmarBorrar(null);
                                      })
                                    }
                                    className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded ml-2"
                                  >
                                    si, eliminar
                                  </button>
                                  <button
                                    onClick={() => setConfirmarBorrar(null)}
                                    className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded ml-2"
                                  >
                                    no
                                  </button>
                                </>
                              ) : (
                                <button
                                  onClick={() => {
                                    setError(null);
                                    setConfirmarBorrar(p.id);
                                  }}
                                  className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded ml-2"
                                  title="Elimina el producto. Se niega si ya figura en una cotizacion, pedido o solicitud"
                                >
                                  eliminar
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </Fragment>
                  ))}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// A que descuento pertenece la familia. Es lo que decide si un 10% escrito en
// la cotizacion toca o no al flete.
function SelectorGrupoDescuento({
  familia,
  grupo,
}: {
  familia: string;
  grupo: string;
}) {
  const [valor, setValor] = useState(grupo);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  return (
    <span className="ml-3 font-normal normal-case">
      <span className="text-gray-500">Descuento: </span>
      <select
        value={valor}
        disabled={pendiente}
        onChange={(e) => {
          const nuevo = e.target.value;
          const antes = valor;
          setValor(nuevo);
          setError(null);
          empezar(async () => {
            const r = await asignarGrupoFamilia(familia, nuevo);
            if (r?.error) {
              setValor(antes);
              setError(r.error);
            }
          });
        }}
        className="border border-gray-300 rounded bg-white text-xs px-1 py-0.5"
        title="Descuento de la cotizacion al que se aplica esta familia"
      >
        {GRUPOS_DESCUENTO.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
      {error && <span className="ml-2 text-red-700">{error}</span>}
    </span>
  );
}

// Excepcion de un producto suelto: por defecto hereda el grupo de su familia,
// que es lo normal; esto es para el caso raro (un flete dentro de una familia
// de productos, por ejemplo).
function GrupoDelProducto({
  id,
  grupo,
  deFamilia,
}: {
  id: number;
  grupo: string | null;
  deFamilia: string;
}) {
  const [valor, setValor] = useState(grupo ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  return (
    <div className="space-y-1">
      <select aria-label="Opcion del producto"
        value={valor}
        disabled={pendiente}
        onChange={(e) => {
          const nuevo = e.target.value;
          const antes = valor;
          setValor(nuevo);
          setError(null);
          empezar(async () => {
            const r = await asignarGrupoProducto(id, nuevo === "" ? null : nuevo);
            if (r?.error) {
              setValor(antes);
              setError(r.error);
            }
          });
        }}
        className="border border-gray-300 rounded px-2 py-1 text-sm md:w-64"
      >
        <option value="">Como su familia ({deFamilia})</option>
        {GRUPOS_DESCUENTO.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
      <p className="text-xs text-gray-500">
        Decide a cual de los tres descuentos de la cotizacion se le aplica este
        producto. Se graba al elegirlo.
      </p>
      {error && <p className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

// Estrella de panel estandar. Para el administrador es un boton que la pone o la quita; para el resto, solo la marca.
function EstrellaEstandar({
  estandar,
  editable,
  descripcion,
  onCambiar,
}: {
  estandar: boolean;
  editable: boolean;
  descripcion: string;
  onCambiar: (v: boolean) => void;
}) {
  if (!editable) {
    return estandar ? (
      <span className="ml-2 text-dorado" title="Panel estandar" aria-label="Panel estandar" role="img">
        ★
      </span>
    ) : null;
  }
  return (
    <button
      type="button"
      aria-pressed={estandar}
      aria-label={`Panel estandar: ${descripcion}`}
      title={estandar ? "Panel estandar. Pulse para quitar la estrella" : "Pulse para marcar como panel estandar"}
      onClick={() => onCambiar(!estandar)}
      className={`ml-2 inline-flex items-center justify-center w-6 h-6 rounded text-base leading-none align-middle focus:outline-none focus-visible:ring-2 focus-visible:ring-verde ${
        estandar ? "text-dorado hover:text-dorado-osc" : "text-gray-300 hover:text-dorado"
      }`}
    >
      {estandar ? "★" : "☆"}
    </button>
  );
}
