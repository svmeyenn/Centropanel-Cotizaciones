"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Ventana from "@/components/Ventana";
import BotonExportarFilas from "@/components/BotonExportarFilas";
import { pesosConCentimos as pesos } from "@/lib/formato";
import {
  borrarCategoria,
  borrarInterlocutor,
  borrarProyecto,
  guardarCategoria,
  guardarCuenta,
  guardarProyecto,
} from "@/app/mantenedores/acciones";
import {
  buscarInterlocutores,
  etiquetaInterlocutor,
  type Categoria,
  type Cuenta,
  type CuentaInterlocutor,
  type Interlocutor,
  type Proyecto,
} from "@/lib/finanzas/tipos";
import FormularioInterlocutor from "./FormularioInterlocutor";
import type { CentroCosto, UnidadNegocio } from "@/lib/estructura";

const CAMPO = "border border-gray-300 rounded px-2 py-1 text-xs w-full bg-white";
const ROTULO = "block text-xs font-semibold text-dorado-osc mb-0.5";
const BOTON = "bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded";
const BOTON_CLARO =
  "border border-gray-300 text-gray-700 text-xs font-semibold px-2 py-0.5 rounded bg-white whitespace-nowrap";

export type Pestana = "Cuentas" | "Proyectos" | "Categorias" | "Interlocutores";

// Cada lista tiene su propia direccion, y estas son las otras a las que se
// puede saltar sin volver al menu.
//
// Los interlocutores ya no estan aqui: se unieron con los clientes en una sola
// lista, en /clientes. La pestaña se saco pero el codigo que la dibujaba sigue
// en este archivo hasta que se limpie.
const PESTANAS: { pestana: Pestana; href: string }[] = [
  { pestana: "Cuentas", href: "/mantenedores/cuentas" },
  { pestana: "Proyectos", href: "/mantenedores/proyectos" },
  { pestana: "Categorias", href: "/mantenedores/categorias" },
];

// Las listas con que se clasifica cada movimiento. Nada se borra de verdad:
// lo eliminado desaparece de los selectores pero los movimientos que ya lo
// usaban siguen mostrando su nombre.
export default function PanelMantenedores({
  pestana,
  cuentas,
  proyectos,
  categorias,
  interlocutores,
  cuentasInterlocutores,
  moneda,
  mercados,
  mercadoActivo,
  unidades,
  centros,
}: {
  pestana: Pestana;
  cuentas: Cuenta[];
  proyectos: Proyecto[];
  categorias: Categoria[];
  interlocutores: Interlocutor[];
  cuentasInterlocutores: CuentaInterlocutor[];
  moneda: string;
  // Quien trabaja los dos paises ve las listas de ambos: sin decir de cual es
  // cada fila, las doce categorias de Chile y las doce de Peru parecen doce
  // duplicadas.
  mercados: { id: number; codigo: string }[];
  mercadoActivo: number | null;
  unidades: UnidadNegocio[];
  centros: CentroCosto[];
}) {
  const router = useRouter();
  const variosMercados = mercados.length > 1;
  const codigoPais = (id: number) =>
    mercados.find((m) => m.id === id)?.codigo ?? "";
  const celdaMercado = (id: number) =>
    variosMercados ? (
      <td className="px-3 py-2 text-gray-500">{codigoPais(id)}</td>
    ) : null;

  // El mercado solo se pregunta a quien alcanza mas de uno. Quien trabaja un
  // solo pais no ve el campo y lo que da de alta queda en el suyo, que es lo
  // unico que podria elegir.
  const campoMercado = (valor?: number | null) =>
    variosMercados ? (
      <div>
        <label className={ROTULO}>Mercado</label>
        <select aria-label="Mercado"
          name="id_pais"
          className={CAMPO}
          defaultValue={valor ?? mercadoActivo ?? mercados[0]?.id}
        >
          {mercados.map((m) => (
            <option key={m.id} value={m.id}>
              {m.codigo}
            </option>
          ))}
        </select>
      </div>
    ) : null;

  const nombreCentro = (id?: number | null) => {
    const c = centros.find((x) => x.id === id);
    if (!c) return null;
    const u = unidades.find((x) => x.id === c.id_unidad);
    return `${u?.nombre ?? ""} / ${c.nombre}`;
  };

  const [busca, setBusca] = useState("");
  // Vigencia de los proyectos que se listan. Las obras cerradas no se borran
  // --sus movimientos las siguen usando-- pero estorban cuando lo que se
  // busca es una obra viva, que es casi siempre.
  const [vigencia, setVigencia] = useState<"vigentes" | "inactivos" | "todos">(
    "vigentes"
  );
  const [aviso, setAviso] = useState("");
  const [error, setError] = useState("");
  const [pendiente, empezar] = useTransition();

  const [editandoCuenta, setEditandoCuenta] = useState<Cuenta | null>(null);
  const [editandoProyecto, setEditandoProyecto] = useState<Proyecto | null>(null);
  const [editandoCategoria, setEditandoCategoria] = useState<Categoria | null>(null);
  const [editandoInter, setEditandoInter] = useState<Interlocutor | null>(null);
  const [creando, setCreando] = useState(false);
  const [confirmando, setConfirmando] = useState<{
    texto: string;
    accion: () => Promise<{ ok: boolean; mensaje?: string }>;
  } | null>(null);

  function correr(fn: () => Promise<{ ok: boolean; mensaje?: string }>) {
    setError("");
    empezar(async () => {
      const r = await fn();
      if (!r.ok) {
        setError(r.mensaje ?? "No se pudo completar.");
        return;
      }
      if (r.mensaje) setAviso(r.mensaje);
      setConfirmando(null);
      router.refresh();
    });
  }

  const q = busca.trim().toLowerCase();
  const cuentasFiltradas = useMemo(
    () =>
      cuentas.filter(
        (c) =>
          !q ||
          `${c.banco} ${c.alias ?? ""} ${c.titular ?? ""} ${c.numero_cuenta ?? ""}`
            .toLowerCase()
            .includes(q)
      ),
    [cuentas, q]
  );
  const proyectosFiltrados = useMemo(
    () =>
      proyectos.filter(
        (p) =>
          !p.borrado &&
          (vigencia === "todos" ||
            (vigencia === "vigentes" ? p.activo : !p.activo)) &&
          (!q ||
            `${p.nombre} ${p.cliente ?? ""} ${p.num_pedido ?? ""}`
              .toLowerCase()
              .includes(q))
      ),
    [proyectos, q, vigencia]
  );
  const categoriasFiltradas = useMemo(
    () =>
      categorias.filter(
        (c) => !c.borrado && (!q || c.nombre.toLowerCase().includes(q))
      ),
    [categorias, q]
  );
  const interFiltrados = useMemo(
    () => buscarInterlocutores(interlocutores.filter((i) => !i.borrado), busca),
    [interlocutores, busca]
  );

  const cuentasDe = (id: number) =>
    cuentasInterlocutores.filter((c) => c.id_interlocutor === id);

  const filasExcel: Record<Pestana, (string | number | null)[][]> = {
    Cuentas: cuentasFiltradas.map((c) => [
      c.banco,
      c.alias ?? "",
      c.numero_cuenta ?? "",
      c.titular ?? "",
      c.moneda ?? "",
      Number(c.saldo_inicial),
      c.activa ? "Vigente" : "Inactiva",
    ]),
    Proyectos: proyectosFiltrados.map((p) => [
      p.nombre,
      p.cliente ?? "",
      p.activo ? "Vigente" : "Inactivo",
    ]),
    Categorias: categoriasFiltradas.map((c) => [c.nombre, c.tipo]),
    Interlocutores: interFiltrados.map((i) => [
      i.razon_social,
      i.nombre_referencia,
      i.rut ?? "",
      i.con_transferencia ? "Si" : "No",
      cuentasDe(i.id_interlocutor).length,
    ]),
  };

  const titulosExcel: Record<Pestana, string[]> = {
    Cuentas: ["Banco", "Alias", "Numero", "Titular", "Moneda", "Saldo inicial", "Estado"],
    Proyectos: ["Proyecto", "Cliente", "Estado"],
    Categorias: ["Categoria", "Tipo"],
    Interlocutores: ["Razon social", "Nombre de referencia", "RUT", "Transferencia", "Cuentas"],
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {PESTANAS.map((x) => (
            <Link
              key={x.pestana}
              href={x.href}
              className={`text-xs font-semibold px-3 py-1 rounded ${
                pestana === x.pestana
                  ? "bg-verde text-white"
                  : "border border-gray-300 text-gray-700 bg-white"
              }`}
            >
              {x.pestana}
            </Link>
          ))}
        </div>

        <input aria-label="Buscar"
          className={`${CAMPO} max-w-xs`}
          placeholder="Buscar"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
        />

        {pestana === "Proyectos" && (
          <select
            className={`${CAMPO} max-w-[10rem]`}
            value={vigencia}
            onChange={(e) =>
              setVigencia(e.target.value as "vigentes" | "inactivos" | "todos")
            }
            title="Que obras se listan"
          >
            <option value="vigentes">Solo vigentes</option>
            <option value="inactivos">Solo no vigentes</option>
            <option value="todos">Vigentes y no vigentes</option>
          </select>
        )}

        <div className="ml-auto flex gap-2">
          <BotonExportarFilas
            nombre={pestana.toLowerCase()}
            titulos={titulosExcel[pestana]}
            filas={filasExcel[pestana]}
          />
          <button className={BOTON} onClick={() => setCreando(true)}>
            Nueva {pestana.slice(0, -2).toLowerCase()}
            {pestana === "Cuentas" || pestana === "Categorias" ? "a" : ""}
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded p-2">
          {error}
        </div>
      )}
      {aviso && (
        <div className="bg-white border border-gray-200 text-gray-700 text-xs rounded p-2">
          {aviso}
        </div>
      )}

      <div className="bg-white border border-gray-200 rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-verde text-white">
              <tr>
                {pestana === "Cuentas" && (
                  <>
                    {variosMercados && (
                      <th scope="col" className="text-left px-3 py-2 w-20">Mercado</th>
                    )}
                    <th scope="col" className="text-left px-3 py-2">Banco</th>
                    <th scope="col" className="text-left px-3 py-2">Alias</th>
                    <th scope="col" className="text-left px-3 py-2">Numero</th>
                    <th scope="col" className="text-left px-3 py-2">Titular</th>
                    <th scope="col" className="text-left px-3 py-2 w-24">Moneda</th>
                    <th scope="col" className="text-right px-3 py-2 w-36">Saldo inicial</th>
                    <th scope="col" className="text-left px-3 py-2 w-24">Estado</th>
                  </>
                )}
                {pestana === "Proyectos" && (
                  <>
                    {variosMercados && (
                      <th scope="col" className="text-left px-3 py-2 w-20">Mercado</th>
                    )}
                    <th scope="col" className="text-left px-3 py-2">Proyecto</th>
                    <th scope="col" className="text-left px-3 py-2 w-28">Pedido</th>
                    <th scope="col" className="text-left px-3 py-2">Cliente</th>
                    <th scope="col" className="text-left px-3 py-2">Centro de costo</th>
                    <th scope="col" className="text-left px-3 py-2 w-24">Estado</th>
                  </>
                )}
                {pestana === "Categorias" && (
                  <>
                    {variosMercados && (
                      <th scope="col" className="text-left px-3 py-2 w-20">Mercado</th>
                    )}
                    <th scope="col" className="text-left px-3 py-2">Categoria</th>
                    <th scope="col" className="text-left px-3 py-2 w-32">Tipo</th>
                  </>
                )}
                {pestana === "Interlocutores" && (
                  <>
                    {variosMercados && (
                      <th scope="col" className="text-left px-3 py-2 w-20">Mercado</th>
                    )}
                    <th scope="col" className="text-left px-3 py-2">Razon social</th>
                    <th scope="col" className="text-left px-3 py-2">Nombre de referencia</th>
                    <th scope="col" className="text-left px-3 py-2 w-32">RUT</th>
                    <th scope="col" className="text-left px-3 py-2 w-28">Cuentas</th>
                  </>
                )}
                <th scope="col" className="px-3 py-2 w-32" />
              </tr>
            </thead>
            <tbody>
              {pestana === "Cuentas" &&
                cuentasFiltradas.map((c) => (
                  <tr key={c.id_cuenta} className="border-t border-gray-100 hover:bg-crema">
                    {celdaMercado(c.id_pais)}
                    <td className="px-3 py-2">{c.banco}</td>
                    <td className="px-3 py-2">{c.alias}</td>
                    <td className="px-3 py-2 text-gray-600">{c.numero_cuenta}</td>
                    <td className="px-3 py-2 text-gray-600">{c.titular}</td>
                    <td className="px-3 py-2 text-gray-600">{c.moneda}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {pesos(c.saldo_inicial)}
                    </td>
                    <td className="px-3 py-2">
                      {c.activa ? (
                        <span className="text-verde font-semibold">Vigente</span>
                      ) : (
                        <span className="text-gray-500">Inactiva</span>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <button className={BOTON_CLARO} onClick={() => setEditandoCuenta(c)}>
                        Editar
                      </button>
                    </td>
                  </tr>
                ))}

              {pestana === "Proyectos" &&
                proyectosFiltrados.map((p) => (
                  <tr key={p.id_proyecto} className="border-t border-gray-100 hover:bg-crema">
                    {celdaMercado(p.id_pais)}
                    <td className="px-3 py-2">{p.nombre}</td>
                    <td className="px-3 py-2 tabular-nums text-gray-600">
                      {p.num_pedido ?? <span className="text-gray-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-gray-600">{p.cliente}</td>
                    <td className="px-3 py-2 text-gray-600">
                      {nombreCentro(p.id_centro_costo) ?? (
                        <span className="text-red-700">Sin clasificar</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {p.activo ? (
                        <span className="text-verde font-semibold">Vigente</span>
                      ) : (
                        <span className="text-gray-500">Inactivo</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5 justify-end">
                        <button className={BOTON_CLARO} onClick={() => setEditandoProyecto(p)}>
                          Editar
                        </button>
                        <button
                          className={BOTON_CLARO}
                          onClick={() =>
                            setConfirmando({
                              texto: `Se elimina el proyecto "${p.nombre}". Los movimientos que lo usaban lo conservan.`,
                              accion: () => borrarProyecto(p.id_proyecto),
                            })
                          }
                        >
                          Eliminar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

              {pestana === "Categorias" &&
                categoriasFiltradas.map((c) => (
                  <tr key={c.id_categoria} className="border-t border-gray-100 hover:bg-crema">
                    {celdaMercado(c.id_pais)}
                    <td className="px-3 py-2">{c.nombre}</td>
                    <td className="px-3 py-2 text-gray-600">{c.tipo}</td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5 justify-end">
                        <button className={BOTON_CLARO} onClick={() => setEditandoCategoria(c)}>
                          Editar
                        </button>
                        <button
                          className={BOTON_CLARO}
                          onClick={() =>
                            setConfirmando({
                              texto: `Se elimina la categoria "${c.nombre}". Los movimientos que la usaban la conservan.`,
                              accion: () => borrarCategoria(c.id_categoria),
                            })
                          }
                        >
                          Eliminar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

              {pestana === "Interlocutores" &&
                interFiltrados.map((i) => (
                  <tr
                    key={i.id_interlocutor}
                    className="border-t border-gray-100 hover:bg-crema"
                  >
                    {celdaMercado(i.id_pais)}
                    <td className="px-3 py-2">{i.razon_social}</td>
                    <td className="px-3 py-2">{i.nombre_referencia}</td>
                    <td className="px-3 py-2 text-gray-600">{i.rut}</td>
                    <td className="px-3 py-2 text-gray-600">
                      {i.con_transferencia
                        ? `${cuentasDe(i.id_interlocutor).length} cuenta(s)`
                        : "sin transferencia"}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex gap-1.5 justify-end">
                        <button className={BOTON_CLARO} onClick={() => setEditandoInter(i)}>
                          Editar
                        </button>
                        <button
                          className={BOTON_CLARO}
                          onClick={() =>
                            setConfirmando({
                              texto: `Se elimina a "${etiquetaInterlocutor(i.razon_social, i.nombre_referencia)}". Los movimientos que lo usaban lo conservan.`,
                              accion: () => borrarInterlocutor(i.id_interlocutor),
                            })
                          }
                        >
                          Eliminar
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

              {((pestana === "Cuentas" && cuentasFiltradas.length === 0) ||
                (pestana === "Proyectos" && proyectosFiltrados.length === 0) ||
                (pestana === "Categorias" && categoriasFiltradas.length === 0) ||
                (pestana === "Interlocutores" && interFiltrados.length === 0)) && (
                <tr>
                  <td colSpan={9} className="text-center text-gray-500 py-8">
                    {busca
                      ? "Nada coincide con la busqueda."
                      : "Todavia no hay nada en esta lista."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {(creando || editandoCuenta) && pestana === "Cuentas" && (
        <FichaSimple
          titulo={editandoCuenta ? "Editar cuenta" : "Nueva cuenta"}
          onCerrar={() => {
            setCreando(false);
            setEditandoCuenta(null);
          }}
          accion={guardarCuenta}
          alGuardar={(m) => {
            setAviso(m);
            setCreando(false);
            setEditandoCuenta(null);
            router.refresh();
          }}
        >
          {editandoCuenta && (
            <input type="hidden" name="id_cuenta" value={editandoCuenta.id_cuenta} />
          )}
          <div>
            <label className={ROTULO}>Banco *</label>
            <input aria-label="Banco " name="banco" className={CAMPO} defaultValue={editandoCuenta?.banco ?? ""} required />
          </div>
          <div>
            <label className={ROTULO}>Alias</label>
            <input aria-label="Alias" name="alias" className={CAMPO} defaultValue={editandoCuenta?.alias ?? ""} />
          </div>
          <div>
            <label className={ROTULO}>Numero de cuenta</label>
            <input aria-label="Numero de cuenta"
              name="numero_cuenta"
              className={CAMPO}
              defaultValue={editandoCuenta?.numero_cuenta ?? ""}
            />
          </div>
          <div>
            <label className={ROTULO}>Titular</label>
            <input aria-label="Titular" name="titular" className={CAMPO} defaultValue={editandoCuenta?.titular ?? ""} />
          </div>
          <div>
            <label className={ROTULO}>Moneda</label>
            <input aria-label="Moneda"
              name="moneda"
              className={CAMPO}
              defaultValue={editandoCuenta?.moneda ?? moneda}
            />
          </div>
          {campoMercado(editandoCuenta?.id_pais)}
          <div>
            <label className={ROTULO}>Saldo inicial</label>
            <input aria-label="Saldo inicial"
              name="saldo_inicial"
              inputMode="decimal"
              className={CAMPO}
              defaultValue={String(editandoCuenta?.saldo_inicial ?? 0)}
            />
            <p className="text-xs text-gray-600 mt-0.5">
              Lo que habia en la cuenta antes del primer movimiento cargado. Sin
              esto, la cartola arrastra un saldo que no es el del banco.
            </p>
          </div>
          <label className="sm:col-span-2 flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              name="activa"
              defaultChecked={editandoCuenta?.activa ?? true}
            />
            Vigente: se ofrece al cargar movimientos
          </label>
        </FichaSimple>
      )}

      {(creando || editandoProyecto) && pestana === "Proyectos" && (
        <FichaSimple
          titulo={editandoProyecto ? "Editar proyecto" : "Nuevo proyecto"}
          onCerrar={() => {
            setCreando(false);
            setEditandoProyecto(null);
          }}
          accion={guardarProyecto}
          alGuardar={(m) => {
            setAviso(m);
            setCreando(false);
            setEditandoProyecto(null);
            router.refresh();
          }}
        >
          {editandoProyecto && (
            <input type="hidden" name="id_proyecto" value={editandoProyecto.id_proyecto} />
          )}
          <div>
            <label className={ROTULO}>Nombre *</label>
            <input aria-label="Nombre "
              name="nombre"
              className={CAMPO}
              defaultValue={editandoProyecto?.nombre ?? ""}
              required
            />
          </div>
          <div>
            <label className={ROTULO}>Cliente</label>
            <input aria-label="Cliente"
              name="cliente"
              className={CAMPO}
              defaultValue={editandoProyecto?.cliente ?? ""}
            />
          </div>
          <div>
            <label className={ROTULO}>Pedido</label>
            <input aria-label="Pedido"
              name="num_pedido"
              className={CAMPO}
              defaultValue={editandoProyecto?.num_pedido ?? ""}
              placeholder="PED00012"
              maxLength={20}
            />
            <p className="text-xs text-gray-600 mt-0.5">
              Lo pone solo el sistema al generar el pedido. Se escribe a mano
              solo en obras anteriores a eso.
            </p>
          </div>
          {campoMercado(editandoProyecto?.id_pais)}
          <div className="sm:col-span-2">
            <label className={ROTULO}>Centro de costo</label>
            <select aria-label="Centro de costo"
              name="id_centro_costo"
              className={CAMPO}
              defaultValue={editandoProyecto?.id_centro_costo ?? ""}
            >
              <option value="">Sin clasificar</option>
              {unidades
                .filter((u) => !mercadoActivo || u.id_pais === mercadoActivo)
                .map((u) => (
                  <optgroup
                    key={u.id}
                    label={`${variosMercados && !mercadoActivo ? codigoPais(u.id_pais) + " · " : ""}${u.nombre}`}
                  >
                    {centros
                      .filter((c) => c.id_unidad === u.id && (c.activo || c.id === editandoProyecto?.id_centro_costo))
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.codigo} {c.nombre}
                        </option>
                      ))}
                  </optgroup>
                ))}
            </select>
            <p className="text-xs text-gray-600 mt-0.5">
              De aqui salen la unidad de negocio y el mercado de todo lo que se
              imputa al proyecto. Debe ser del mismo mercado que el proyecto.
            </p>
          </div>
          <label className="sm:col-span-2 flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              name="activo"
              defaultChecked={editandoProyecto?.activo ?? true}
            />
            Vigente: se ofrece al clasificar movimientos
          </label>
        </FichaSimple>
      )}

      {(creando || editandoCategoria) && pestana === "Categorias" && (
        <FichaSimple
          titulo={editandoCategoria ? "Editar categoria" : "Nueva categoria"}
          onCerrar={() => {
            setCreando(false);
            setEditandoCategoria(null);
          }}
          accion={guardarCategoria}
          alGuardar={(m) => {
            setAviso(m);
            setCreando(false);
            setEditandoCategoria(null);
            router.refresh();
          }}
        >
          {editandoCategoria && (
            <input type="hidden" name="id_categoria" value={editandoCategoria.id_categoria} />
          )}
          <div>
            <label className={ROTULO}>Nombre *</label>
            <input aria-label="Nombre "
              name="nombre"
              className={CAMPO}
              defaultValue={editandoCategoria?.nombre ?? ""}
              required
            />
          </div>
          <div>
            <label className={ROTULO}>Tipo</label>
            <select aria-label="Tipo"
              name="tipo"
              className={CAMPO}
              defaultValue={editandoCategoria?.tipo ?? "Egreso"}
            >
              <option value="Egreso">Egreso</option>
              <option value="Ingreso">Ingreso</option>
            </select>
          </div>
          {campoMercado(editandoCategoria?.id_pais)}
        </FichaSimple>
      )}

      {(creando || editandoInter) && pestana === "Interlocutores" && (
        <Ventana
          titulo={editandoInter ? "Editar interlocutor" : "Nuevo interlocutor"}
          subtitulo="A quien le pagamos o quien nos deposita"
          onCerrar={() => {
            setCreando(false);
            setEditandoInter(null);
          }}
          ancho="max-w-3xl"
        >
          <FormularioInterlocutor
            interlocutor={editandoInter}
            cuentas={editandoInter ? cuentasDe(editandoInter.id_interlocutor) : []}
            mercados={variosMercados ? mercados : []}
            mercadoActivo={mercadoActivo}
            alCancelar={() => {
              setCreando(false);
              setEditandoInter(null);
            }}
            alGuardar={(_id, _nombre, mensaje) => {
              setCreando(false);
              setEditandoInter(null);
              if (mensaje) setAviso(mensaje);
              router.refresh();
            }}
          />
        </Ventana>
      )}

      {confirmando && (
        <Ventana
          titulo="Confirmar"
          onCerrar={() => setConfirmando(null)}
          ancho="max-w-sm"
        >
          <p className="text-xs text-gray-700 mb-4">{confirmando.texto}</p>
          <div className="flex gap-2 justify-end">
            <button
              className={BOTON_CLARO}
              onClick={() => setConfirmando(null)}
              disabled={pendiente}
            >
              Cancelar
            </button>
            <button
              className="bg-red-700 text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-50"
              onClick={() => correr(confirmando.accion)}
              disabled={pendiente}
            >
              {pendiente ? "Eliminando..." : "Eliminar"}
            </button>
          </div>
        </Ventana>
      )}
    </div>
  );
}

// Ficha de las listas cortas --cuenta, proyecto, categoria--: todas son el
// mismo formulario con distintos campos, asi que comparten el envoltorio.
function FichaSimple({
  titulo,
  onCerrar,
  accion,
  alGuardar,
  children,
}: {
  titulo: string;
  onCerrar: () => void;
  accion: (
    previo: { ok: boolean; mensaje?: string } | null,
    datos: FormData
  ) => Promise<{ ok: boolean; mensaje?: string }>;
  alGuardar: (mensaje: string) => void;
  children: React.ReactNode;
}) {
  const [error, setError] = useState("");
  const [pendiente, empezar] = useTransition();

  return (
    <Ventana titulo={titulo} onCerrar={onCerrar} ancho="max-w-xl">
      <form
        action={(datos: FormData) => {
          setError("");
          empezar(async () => {
            const r = await accion(null, datos);
            if (!r.ok) {
              setError(r.mensaje ?? "No se pudo guardar.");
              return;
            }
            alGuardar(r.mensaje ?? "Guardado.");
          });
        }}
        className="grid gap-3 sm:grid-cols-2"
      >
        {children}

        {error && (
          <p className="sm:col-span-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded px-3 py-2">
            {error}
          </p>
        )}

        <div className="sm:col-span-2 flex gap-2 justify-end pt-1">
          <button
            type="button"
            className={BOTON_CLARO}
            onClick={onCerrar}
            disabled={pendiente}
          >
            Cancelar
          </button>
          <button type="submit" className={BOTON} disabled={pendiente}>
            {pendiente ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>
    </Ventana>
  );
}
