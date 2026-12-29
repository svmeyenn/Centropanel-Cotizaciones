"use client";

import { BanderaDe } from "@/components/Bandera";
import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import { pesosConCentimos as pesos } from "@/lib/formato";
import {
  agruparPorMes,
  etiquetaInterlocutor,
  etiquetaProyecto,
  fechaCorta,
  fechaDeRegistro,
  consolidar,
  type Categoria,
  type Cuenta,
  type CuentaInterlocutor,
  type Interlocutor,
  type Movimiento,
  type Proyecto,
} from "@/lib/finanzas/tipos";
import DatosTransferencia from "./DatosTransferencia";
import FormularioEgreso from "./FormularioEgreso";
import DialogoPagar from "./DialogoPagar";
import DialogoReversar from "./DialogoReversar";
import DialogoDividir from "./DialogoDividir";

// El texto que agrega el banco a cada transferencia no aporta nada aqui: el
// nombre de la contraparte ya se lee solo.
const soloDestino = (s: string | null) =>
  (s ?? "").replace(/Transferencia enviada a /gi, "");

export default function TablaEgresos({
  movimientos,
  cuentas,
  proyectos,
  categorias,
  interlocutores,
  cuentasInterlocutores,
  vendedores,
  puedeSolicitar,
  puedePagar,
  puedeReversar,
  reversos,
  enlaces,
  hayFiltro,
}: {
  movimientos: Movimiento[];
  cuentas: Cuenta[];
  proyectos: Proyecto[];
  categorias: Categoria[];
  interlocutores: Interlocutor[];
  // Las cuentas bancarias de cada destinatario: son los datos con que se paga
  // un egreso pendiente, y se copian desde esta misma lista.
  cuentasInterlocutores: CuentaInterlocutor[];
  vendedores: { id: number; nombre: string }[];
  puedeSolicitar: boolean;
  puedePagar: boolean;
  // Reversar un pago es exclusivo del Administrador.
  puedeReversar: boolean;
  // El motivo de la ultima reversa de cada egreso que volvio a Pendiente.
  reversos: Record<number, string>;
  enlaces: Record<number, string>;
  hayFiltro: boolean;
}) {
  const router = useRouter();
  const [editando, setEditando] = useState<Movimiento | null>(null);
  const [creando, setCreando] = useState(false);
  const [pagando, setPagando] = useState<Movimiento | null>(null);
  const [reversando, setReversando] = useState<Movimiento | null>(null);
  const [reversandoAprob, setReversandoAprob] = useState<Movimiento | null>(null);
  const [copiando, setCopiando] = useState<Movimiento | null>(null);
  const [aviso, setAviso] = useState("");
  const [colapsados, setColapsados] = useState<Set<string>>(new Set());
  // Un giro abierto en partes se ve como uno solo; las partes se despliegan.
  const [abiertos, setAbiertos] = useState<Set<number>>(new Set());
  const [repartiendo, setRepartiendo] = useState<Movimiento | null>(null);
  const movs = consolidar(movimientos);

  function desplegar(id: number) {
    setAbiertos((prev) => {
      const nuevo = new Set(prev);
      if (nuevo.has(id)) nuevo.delete(id);
      else nuevo.add(id);
      return nuevo;
    });
  }

  function alternar(mes: string) {
    setColapsados((prev) => {
      const nuevo = new Set(prev);
      if (nuevo.has(mes)) nuevo.delete(mes);
      else nuevo.add(mes);
      return nuevo;
    });
  }

  const nombreCuenta = (id: number | null) =>
    cuentas.find((c) => c.id_cuenta === id)?.alias ?? "";
  const nombreProyecto = (id: number | null) => {
    const p = proyectos.find((x) => x.id_proyecto === id);
    if (!p) return "";
    return etiquetaProyecto(p);
  };
  const nombreCategoria = (id: number | null) =>
    categorias.find((c) => c.id_categoria === id)?.etiqueta ?? "";
  const quienSolicito = (id: number | null) =>
    vendedores.find((x) => x.id === id)?.nombre ?? "";

  const etiquetaContraparte = (m: Movimiento) => {
    const i = interlocutores.find(
      (x) => x.id_interlocutor === m.id_interlocutor
    );
    const nombre = i
      ? etiquetaInterlocutor(i.razon_social, i.nombre_referencia)
      : soloDestino(m.origen_destino);
    // Una parte de un giro abierto en varias: se nota en la lista.
    return m.id_grupo ? `${nombre} (parte de giro)` : nombre;
  };

  // Editar y borrar quedan reservados a quien paga: quien solo solicita puede
  // crear la solicitud, pero no tocarla despues.
  const puedeEditar = puedePagar;

  const total = movs.reduce((t, m) => t + Number(m.monto), 0);
  const pendientes = movs.filter((m) => m.estado_pago === "Pendiente");
  const pagados = movs.filter((m) => m.estado_pago === "Pagado");
  const totalPendiente = pendientes.reduce((t, m) => t + Number(m.monto), 0);
  const grupos = agruparPorMes(pagados);
  const conAcciones = puedeEditar || puedePagar || puedeReversar;
  const columnas = 7 + (conAcciones ? 1 : 0);

  const filaBase = (m: Movimiento) => (
    <tr key={m.id_mov} className="group border-t border-gray-100 align-top hover:bg-crema">
      <td className="px-3 py-2 whitespace-nowrap">
        <BanderaDe idPais={m.id_pais} />
        {m.fecha ? (
          fechaCorta(m.fecha)
        ) : (
          // Mientras no se paga, lo que importa es cuanto lleva esperando: la
          // fecha de pago no existe todavia, la de solicitud si.
          <>
            <span className="text-dorado-osc font-semibold">Pendiente</span>
            <span className="block text-xs text-gray-500">
              pedido el {fechaDeRegistro(m.fecha_registro)}
            </span>
            <span
              className={`inline-block mt-0.5 px-1.5 rounded text-xs font-semibold ${
                m.aprobacion === "Aprobado"
                  ? "bg-emerald-100 text-emerald-800"
                  : m.aprobacion === "Rechazado"
                    ? "bg-red-100 text-red-800"
                    : "bg-amber-100 text-amber-800"
              }`}
              title={m.motivo_rechazo ?? undefined}
            >
              {m.aprobacion === "Aprobado"
                ? "Aprobado"
                : m.aprobacion === "Rechazado"
                  ? "Rechazado"
                  : "Por aprobar"}
            </span>
            {reversos[m.id_mov] && (
              <span
                className="block mt-0.5 text-xs font-semibold text-red-700"
                title={`Pago reversado: ${reversos[m.id_mov]}`}
              >
                Pago reversado
              </span>
            )}
          </>
        )}
      </td>
      {/* Destino y comentario juntos: el comentario dice de que es el gasto y se
          lee mejor pegado a quien se le paga que en una columna aparte. */}
      <td className="px-3 py-2" title={m.comentario ? `${etiquetaContraparte(m)}: ${m.comentario}` : etiquetaContraparte(m)}>
        <span className="block font-semibold text-negro line-clamp-2 break-words">{etiquetaContraparte(m)}</span>
        {m.detalle && (
          <button
            type="button"
            className="text-xs font-semibold text-dorado-osc underline underline-offset-2"
            onClick={() => desplegar(m.id_mov)}
          >
            {abiertos.has(m.id_mov) ? "▾" : "▸"} Giro en {m.detalle.length} partes
          </button>
        )}
        {m.comentario && <span className="block text-xs text-gray-600 line-clamp-2 break-words">{m.comentario}</span>}
      </td>
      <td className="px-3 py-2 tabular-nums" title={m.documento ?? ""}>
        <span className="block truncate">{m.documento ?? <span className="text-gray-500">—</span>}</span>
        {m.servicio_prestado ? (
          <span className="block text-xs text-verde font-semibold">Servicio prestado</span>
        ) : (
          <span className="block text-xs text-gray-500">Servicio por prestar</span>
        )}
        {m.fecha_pago_acordada && (
          <span className="block text-xs text-gray-600">Pago acordado: {fechaCorta(m.fecha_pago_acordada)}</span>
        )}
      </td>
      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap font-semibold text-negro">
        {pesos(m.monto)}
      </td>
      <td className="px-3 py-2" title={nombreProyecto(m.id_proyecto)}>
        <span className="block text-gray-700 line-clamp-2 break-words">
          {nombreProyecto(m.id_proyecto) || (
            <span className="text-gray-500">{m.detalle ? "Varios proyectos" : "Sin proyecto"}</span>
          )}
        </span>
        <span className="block text-xs text-gray-600 truncate">{nombreCategoria(m.id_categoria)}</span>
      </td>
      <td className="px-3 py-2">
        <span className="block text-gray-700 truncate" title={nombreCuenta(m.id_cuenta)}>{nombreCuenta(m.id_cuenta)}</span>
        <span className="block text-xs text-gray-600 truncate" title={quienSolicito(m.id_vendedor)}>
          {quienSolicito(m.id_vendedor) && `Solicito ${quienSolicito(m.id_vendedor)}`}
        </span>
      </td>
      <td className="px-3 py-2">
        {enlaces[m.id_mov] ? (
          <a
            href={enlaces[m.id_mov]}
            target="_blank"
            rel="noreferrer"
            className="text-verde font-semibold underline"
          >
            Ver
          </a>
        ) : (
          <span className="text-gray-500">—</span>
        )}
      </td>
      {conAcciones && (
        // Anclada a la derecha: es la columna con la que se trabaja. La accion
        // principal --pagar-- va arriba y llena; las demas, debajo y mas livianas.
        <td className="px-3 py-2 sticky right-0 bg-white group-hover:bg-crema border-l border-gray-100">
          <div className="flex flex-col gap-1 items-stretch">
            {puedePagar && m.estado_pago === "Pendiente" && (
              <button
                className="bg-verde text-white text-xs font-semibold px-2 py-1 rounded disabled:opacity-40 disabled:cursor-not-allowed"
                disabled={m.aprobacion !== "Aprobado"}
                title={m.aprobacion !== "Aprobado" ? "Falta la aprobación del responsable del proyecto" : undefined}
                onClick={() => setPagando(m)}
              >
                Pagar
              </button>
            )}
            <div className="flex items-center justify-between gap-2 text-xs font-semibold">
              {m.estado_pago === "Pendiente" && (
                // Los datos de la transferencia se copian desde aqui: pagar es
                // salir a la lista, abrir la ficha y volver, y en el camino se
                // pierde el numero de cuenta.
                <button
                  className="text-verde underline underline-offset-2 hover:text-dorado-osc"
                  onClick={() => setCopiando(m)}
                  title="Copiar los datos para transferir"
                >
                  Datos
                </button>
              )}
              {puedeEditar && (
                <button
                  className="text-gray-700 underline underline-offset-2 hover:text-dorado-osc"
                  onClick={() => (m.detalle ? setRepartiendo(m) : setEditando(m))}
                >
                  {m.detalle ? "Repartir" : "Editar"}
                </button>
              )}
              {puedeReversar && m.estado_pago === "Pagado" && (
                <button
                  className="text-red-700 underline underline-offset-2 hover:text-red-900"
                  onClick={() => setReversando(m)}
                  title="Deshacer el pago: vuelve a Pendiente"
                >
                  Reversar
                </button>
              )}
              {puedeReversar &&
                m.estado_pago === "Pendiente" &&
                m.aprobacion === "Aprobado" && (
                  <button
                    className="text-red-700 underline underline-offset-2 hover:text-red-900"
                    onClick={() => setReversandoAprob(m)}
                    title="Deshacer la aprobación: vuelve a Por aprobar"
                  >
                    Reversar aprob.
                  </button>
                )}
            </div>
          </div>
        </td>
      )}
    </tr>
  );

  const filaParte = (p: Movimiento) => (
    <tr key={`parte-${p.id_mov}`} className="border-t border-gray-100 bg-crema/60 text-xs align-top">
      <td />
      <td className="px-3 py-1.5 pl-6 text-gray-700 break-words">
        ↳ {p.comentario || "Sin concepto"}
        {p.aprobacion && p.estado_pago === "Pendiente" && (
          <span className="ml-1 text-gray-500">({p.aprobacion === "Aprobado" ? "aprobada" : p.aprobacion === "Rechazado" ? "rechazada" : "por aprobar"})</span>
        )}
      </td>
      <td />
      <td className="px-3 py-1.5 text-right tabular-nums whitespace-nowrap">{pesos(p.monto)}</td>
      <td colSpan={columnas - 4} className="px-3 py-1.5 text-gray-700">
        {nombreProyecto(p.id_proyecto) || "Sin proyecto"}
        <span className="text-gray-500"> · {nombreCategoria(p.id_categoria)}</span>
        {puedeEditar && (
          <button
            className="ml-3 text-gray-700 underline underline-offset-2 hover:text-dorado-osc font-semibold"
            onClick={() => setEditando(p)}
          >
            Editar parte
          </button>
        )}
      </td>
    </tr>
  );

  const fila = (m: Movimiento) => (
    <Fragment key={m.id_mov}>
      {filaBase(m)}
      {m.detalle && abiertos.has(m.id_mov) && m.detalle.map(filaParte)}
    </Fragment>
  );

  const cabeceraGrupo = (
    clave: string,
    titulo: string,
    monto: number,
    tono: "verde" | "dorado"
  ) => (
    <tr>
      <td
        colSpan={columnas}
        className={`p-0 ${tono === "verde" ? "bg-crema" : "bg-dorado/15"}`}
      >
        <button
          type="button"
          className={`w-full flex items-center justify-between gap-3 px-3 py-1.5 text-xs font-semibold uppercase tracking-wide ${
            tono === "verde" ? "text-verde" : "text-dorado-osc"
          }`}
          onClick={() => alternar(clave)}
        >
          <span>
            {colapsados.has(clave) ? "▸" : "▾"} {titulo}
          </span>
          <span className="normal-case tabular-nums font-normal">
            {pesos(monto)}
          </span>
        </button>
      </td>
    </tr>
  );

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-4 text-xs text-gray-600">
          <span>
            <strong className="text-negro">{movs.length}</strong>{" "}
            movimientos
          </span>
          <span>
            Total:{" "}
            <strong className="text-negro tabular-nums">{pesos(total)}</strong>
          </span>
          <span>
            Pendiente:{" "}
            <strong className="text-negro tabular-nums">
              {pesos(totalPendiente)}
            </strong>
          </span>
        </div>
        {puedeSolicitar && (
          <button
            className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
            onClick={() => setCreando(true)}
          >
            Nueva solicitud
          </button>
        )}
      </div>

      {aviso && (
        <p className="bg-white border border-gray-200 rounded px-3 py-2 text-xs text-gray-700">
          {aviso}
        </p>
      )}

      <div className="bg-white border border-gray-200 rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full table-fixed min-w-[64rem] text-xs">
            {/* Anchos pensados para lo que lleva cada columna: fecha, monto y
                respaldo son cortos y fijos; destino y proyecto se reparten el resto
                y parten el texto en dos lineas en vez de cortarlo. */}
            <colgroup>
              <col className="w-[8.5rem]" />
              <col />
              <col className="w-[9.5rem]" />
              <col className="w-[8rem]" />
              <col />
              <col className="w-[10rem]" />
              <col className="w-[4.5rem]" />
              {conAcciones && <col className="w-[7.5rem]" />}
            </colgroup>
            <thead className="bg-verde text-white">
              <tr>
                <th scope="col" className="text-left px-3 py-2">Fecha de pago</th>
                <th scope="col" className="text-left px-3 py-2">Destino y comentario</th>
                <th scope="col" className="text-left px-3 py-2">Documento</th>
                <th scope="col" className="text-right px-3 py-2">Monto</th>
                <th scope="col" className="text-left px-3 py-2">Proyecto / Categoría</th>
                <th scope="col" className="text-left px-3 py-2">Cuenta / Solicitante</th>
                <th scope="col" className="text-left px-3 py-2">Respaldo</th>
                {conAcciones && <th scope="col" className="px-3 py-2 sticky right-0 bg-verde" aria-label="Acciones" />}
              </tr>
            </thead>
            <tbody>
              {movs.length === 0 && (
                <tr>
                  <td
                    colSpan={columnas}
                    className="text-center text-gray-500 py-8"
                  >
                    {hayFiltro
                      ? "Ningún egreso coincide con el filtro."
                      : "Todavía no hay egresos."}
                  </td>
                </tr>
              )}

              {pendientes.length > 0 && (
                <>
                  {cabeceraGrupo(
                    "__pendientes",
                    "Pendientes de pago",
                    totalPendiente,
                    "dorado"
                  )}
                  {!colapsados.has("__pendientes") && pendientes.map(fila)}
                </>
              )}

              {grupos.map((g) => (
                <Fragment key={g.mes}>
                  {cabeceraGrupo(
                    g.mes,
                    g.mes,
                    g.filas.reduce((t, m) => t + Number(m.monto), 0),
                    "verde"
                  )}
                  {!colapsados.has(g.mes) && g.filas.map(fila)}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {(creando || editando) && (
        <FormularioEgreso
          movimiento={editando}
          cuentas={cuentas}
          proyectos={proyectos}
          categorias={categorias}
          interlocutores={interlocutores}
          puedePagar={puedePagar}
          alCerrar={(mensaje) => {
            setCreando(false);
            setEditando(null);
            if (mensaje) setAviso(mensaje);
            router.refresh();
          }}
        />
      )}

      {repartiendo && (
        <DialogoDividir
          movimiento={repartiendo}
          proyectos={proyectos.filter((p) => p.activo && !p.borrado || repartiendo.detalle?.some((x) => x.id_proyecto === p.id_proyecto))}
          categorias={categorias.filter((c) => c.tipo === "Egreso" && (!c.borrado || repartiendo.detalle?.some((x) => x.id_categoria === c.id_categoria)))}
          alCerrar={(mensaje) => {
            setRepartiendo(null);
            if (mensaje) setAviso(mensaje);
            router.refresh();
          }}
        />
      )}

      {copiando && (
        <DatosTransferencia
          movimiento={copiando}
          interlocutor={
            interlocutores.find(
              (x) => x.id_interlocutor === copiando.id_interlocutor
            ) ?? null
          }
          cuentas={cuentasInterlocutores.filter(
            (c) => c.id_interlocutor === copiando.id_interlocutor
          )}
          cuenta={nombreCuenta(copiando.id_cuenta)}
          proyecto={nombreProyecto(copiando.id_proyecto)}
          categoria={nombreCategoria(copiando.id_categoria)}
          solicito={quienSolicito(copiando.id_vendedor)}
          enlaceRespaldo={enlaces[copiando.id_mov] ?? null}
          alCerrar={() => setCopiando(null)}
        />
      )}

      {reversando && (
        <DialogoReversar
          movimiento={reversando}
          alCerrar={(mensaje) => {
            setReversando(null);
            if (mensaje) setAviso(mensaje);
            router.refresh();
          }}
        />
      )}

      {reversandoAprob && (
        <DialogoReversar
          movimiento={reversandoAprob}
          aprobacion
          alCerrar={(mensaje) => {
            setReversandoAprob(null);
            if (mensaje) setAviso(mensaje);
            router.refresh();
          }}
        />
      )}

      {pagando && (
        <DialogoPagar
          movimiento={pagando}
          alCerrar={(mensaje) => {
            setPagando(null);
            if (mensaje) setAviso(mensaje);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
