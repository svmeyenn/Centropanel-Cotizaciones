"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { pesosConCentimos as pesos } from "@/lib/formato";
import Ventana from "@/components/Ventana";
import {
  borrarLinea,
  borrarLineas,
  cuadrarAutomatico,
  desenlazarLinea,
  desenlazarLineas,
  devolverMarcaDeBanco,
  enlazarLinea,
  importarCartola,
  marcarSinBanco,
  marcarSinBancoLote,
  volverAPendiente,
  volverAPendienteLote,
  type Resultado,
} from "@/app/conciliacion/acciones";
import {
  fechaCorta,
  type Categoria,
  type Cuenta,
  type Interlocutor,
  type LineaBanco,
  type Movimiento,
  type Proyecto,
} from "@/lib/finanzas/tipos";
import type { FormatoCartola as Formato } from "@/lib/finanzas/cartola-banco";
import FormatoCartola from "./FormatoCartola";
import PasarLineaAlSistema from "./PasarLineaAlSistema";
import { confirmar } from "@/components/dialogos";

const CAMPO = "border border-gray-300 rounded px-2 py-1 text-xs w-full bg-white";
const ROTULO = "block text-xs font-semibold text-dorado-osc mb-0.5";
const BOTON_CLARO =
  "border border-gray-300 text-gray-700 text-xs font-semibold px-2 py-0.5 rounded bg-white disabled:opacity-50";

const dias = (a: string, b: string) =>
  Math.abs(
    (new Date(a + "T00:00:00Z").getTime() -
      new Date(b + "T00:00:00Z").getTime()) /
      86400000
  );

// Conciliar responde una pregunta simple: cada peso que se movio en el banco,
// tiene un movimiento que lo explique, y al reves? Por eso la pantalla son
// tres listas: lo que esta solo en el banco, lo que esta solo en el sistema, y
// lo que ya calzo.
export default function PanelConciliacion({
  cuentas,
  idCuenta,
  desde,
  hasta,
  lineas,
  movimientos,
  sinLinea,
  sinBanco,
  saldoSistema,
  categorias,
  proyectos,
  interlocutores,
  puedeConciliar,
  formato,
}: {
  cuentas: Cuenta[];
  idCuenta: number;
  desde: string;
  hasta: string;
  lineas: LineaBanco[];
  movimientos: Movimiento[];
  sinLinea: Movimiento[];
  // Los que alguien declaro que no pasan por el banco: quedan aparte, no
  // desaparecen.
  sinBanco: Movimiento[];
  // Lo que el sistema cree que tiene la cuenta hoy.
  saldoSistema: number;
  categorias: Categoria[];
  proyectos: Proyecto[];
  interlocutores: Interlocutor[];
  puedeConciliar: boolean;
  // Como se lee la cartola de esta cuenta, si se configuro a mano.
  formato: Formato | null;
}) {
  const router = useRouter();
  const [enCurso, comenzar] = useTransition();
  const [aviso, setAviso] = useState<{ ok: boolean; texto: string } | null>(null);
  const [elegido, setElegido] = useState<Record<number, string>>({});
  const [configurando, setConfigurando] = useState(false);
  const [pasando, setPasando] = useState<LineaBanco | null>(null);
  const [marcando, setMarcando] = useState<Movimiento | null>(null);
  const [motivo, setMotivo] = useState("");
  // Filas marcadas para actuar en lote (dos o mas), una lista por tabla.
  const [selBanco, setSelBanco] = useState<number[]>([]);
  const [selSistema, setSelSistema] = useState<number[]>([]);
  const [selCuadradas, setSelCuadradas] = useState<number[]>([]);
  const [marcandoLote, setMarcandoLote] = useState(false);

  const [estadoImportar, importar, importando] = useActionState<
    Resultado | null,
    FormData
  >(importarCartola, null);

  useEffect(() => {
    if (estadoImportar) {
      setAviso({ ok: estadoImportar.ok, texto: estadoImportar.mensaje ?? "" });
      if (estadoImportar.ok) router.refresh();
    }
  }, [estadoImportar, router]);

  function correr(accion: () => Promise<Resultado>) {
    comenzar(async () => {
      const r = await accion();
      setAviso({ ok: r.ok, texto: r.mensaje ?? "" });
      if (r.ok) router.refresh();
    });
  }

  // Igual que `correr`, y si salio bien suelta la seleccion de esa tabla.
  function correrLote(accion: () => Promise<Resultado>, soltar: () => void) {
    comenzar(async () => {
      const r = await accion();
      setAviso({ ok: r.ok, texto: r.mensaje ?? "" });
      if (r.ok) {
        soltar();
        router.refresh();
      }
    });
  }

  function filtrar(campo: "cuenta" | "desde" | "hasta", valor: string) {
    const p = new URLSearchParams({ cuenta: String(idCuenta), desde, hasta });
    p.set(campo, valor);
    router.push(`/conciliacion?${p.toString()}`);
  }

  const porId = new Map(movimientos.map((m) => [m.id_mov, m]));
  const pendientes = lineas.filter((l) => l.id_mov === null);
  const cuadradas = lineas.filter((l) => l.id_mov !== null);

  // Lo marcado que sigue en pantalla: al refrescar, lo que ya no esta se descarta.
  const marcadasBanco = selBanco.filter((id) => pendientes.some((l) => l.id_linea === id));
  const marcadosSistema = selSistema.filter((id) => sinLinea.some((m) => m.id_mov === id));
  const marcadasCuadradas = selCuadradas.filter((id) => cuadradas.some((l) => l.id_linea === id));
  const alternar = (poner: (f: (p: number[]) => number[]) => void, id: number) =>
    poner((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const columnaMarca = puedeConciliar ? 1 : 0;

  const totalBanco = pendientes.reduce(
    (t, l) => t + Number(l.cargo) + Number(l.abono),
    0
  );
  const totalSistema = sinLinea.reduce((t, m) => t + Number(m.monto), 0);

  // El efecto en el saldo de lo que todavia no calza, con su signo: un abono
  // del banco que el sistema no tiene lo va a subir; un egreso registrado que
  // el banco nunca cobro lo va a devolver.
  const netoBanco = pendientes.reduce(
    (t, l) => t + Number(l.abono) - Number(l.cargo),
    0
  );
  const netoSistema = sinLinea.reduce(
    (t, m) => t + (m.tipo === "Ingreso" ? Number(m.monto) : -Number(m.monto)),
    0
  );

  // Si se pasa al sistema todo lo que el banco ya cobro, el saldo queda aqui.
  // Es la cifra que importa: es el saldo que va a tener la cuenta cuando el
  // cuadre termine.
  const saldoProyectado = saldoSistema + netoBanco;

  // Candidatos de una linea: solo los movimientos sin cuadrar del tipo que
  // corresponde y por el monto exacto del banco, los mas cercanos en fecha
  // primero. Uno de otro monto no explica la linea, aunque se le parezca.
  function candidatos(l: LineaBanco) {
    const tipo = Number(l.cargo) > 0 ? "Egreso" : "Ingreso";
    const monto = Number(l.cargo) + Number(l.abono);
    return sinLinea
      .filter((m) => m.tipo === tipo && Number(m.monto) === monto)
      .map((m) => ({
        mov: m,
        distancia: m.fecha ? dias(m.fecha, l.fecha) : 999,
      }))
      .sort((a, b) => a.distancia - b.distancia)
      .slice(0, 25);
  }

  return (
    <>
      {aviso && (
        <p
          className={`text-xs rounded px-3 py-2 border ${
            aviso.ok
              ? "bg-crema border-gray-200 text-gray-700"
              : "bg-red-50 border-red-200 text-red-700"
          }`}
        >
          {aviso.texto}
        </p>
      )}

      <div className="bg-white border border-gray-200 rounded p-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
        <label className="text-xs">
          <span className={ROTULO}>Cuenta</span>
          <select
            className={CAMPO}
            value={idCuenta}
            onChange={(e) => filtrar("cuenta", e.target.value)}
          >
            {cuentas.map((c) => (
              <option key={c.id_cuenta} value={c.id_cuenta}>
                {c.alias ?? c.banco}
              </option>
            ))}
          </select>
        </label>

        <label className="text-xs">
          <span className={ROTULO}>Desde</span>
          <input
            type="date"
            className={CAMPO}
            value={desde}
            onChange={(e) => filtrar("desde", e.target.value)}
          />
        </label>

        <label className="text-xs">
          <span className={ROTULO}>Hasta</span>
          <input
            type="date"
            className={CAMPO}
            value={hasta}
            onChange={(e) => filtrar("hasta", e.target.value)}
          />
        </label>

        {puedeConciliar && (
          <button
            className={BOTON_CLARO}
            disabled={enCurso}
            onClick={() => correr(() => cuadrarAutomatico(idCuenta, desde, hasta))}
          >
            Cuadrar lo evidente
          </button>
        )}
      </div>

      {puedeConciliar && (
        <form
          action={importar}
          className="bg-white border border-gray-200 rounded p-3 grid gap-3 sm:grid-cols-3 items-end"
        >
          <input type="hidden" name="id_cuenta" value={idCuenta} />
          <div className="sm:col-span-2">
            <label className={ROTULO}>Cartola del banco</label>
            <input aria-label="Cartola del banco"
              type="file"
              name="archivo"
              className={CAMPO}
              accept=".csv,.txt,.xlsx"
              required
            />
            <p className="text-xs text-gray-600 mt-0.5">
              El archivo tal como lo entrega el banco: .xlsx o .csv, con las
              columnas donde vengan. Cargar dos veces la misma cartola no
              duplica nada.
            </p>
            <p className="text-xs mt-1">
              {formato ? (
                <>
                  <span className="text-verde font-semibold">
                    Formato configurado
                  </span>
                  <span className="text-gray-600">
                    {" "}
                    para esta cuenta: la fecha se lee de &laquo;{formato.col_fecha}
                    &raquo;.{" "}
                  </span>
                </>
              ) : (
                <span className="text-gray-600">
                  Las columnas se reconocen por su nombre.{" "}
                </span>
              )}
              <button
                type="button"
                className="text-verde font-semibold underline"
                onClick={() => setConfigurando(true)}
              >
                {formato ? "Cambiar el formato" : "Configurar el formato"}
              </button>
            </p>
          </div>
          <button
            type="submit"
            className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-50"
            disabled={importando}
          >
            {importando ? "Cargando..." : "Cargar cartola"}
          </button>
        </form>
      )}

      {pasando && (
        <PasarLineaAlSistema
          linea={pasando}
          categorias={categorias}
          proyectos={proyectos}
          interlocutores={interlocutores}
          alCerrar={(mensaje) => {
            setPasando(null);
            if (mensaje) {
              setAviso({ ok: true, texto: mensaje });
              router.refresh();
            }
          }}
        />
      )}

      {marcando && (
        <Ventana
          titulo="No pasa por el banco"
          subtitulo={marcando.origen_destino ?? ""}
          onCerrar={() => setMarcando(null)}
          ancho="max-w-lg"
        >
          <div className="space-y-3">
            <p className="text-xs text-gray-700">
              Queda fuera del cuadre de esta cuenta, pero sigue contando en la
              cartola y en el resumen por proyecto. Diga por que: en un mes nadie
              se acuerda.
            </p>
            <label className={ROTULO}>Motivo *</label>
            <input aria-label="Motivo "
              className={CAMPO}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Pagado en efectivo, con caja chica, con la tarjeta de Felipe..."
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <button
                className={BOTON_CLARO}
                onClick={() => setMarcando(null)}
                disabled={enCurso}
              >
                Cancelar
              </button>
              <button
                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-50"
                disabled={enCurso || motivo.trim() === ""}
                onClick={() => {
                  const m = marcando;
                  setMarcando(null);
                  correr(() => marcarSinBanco(m.id_mov, motivo));
                }}
              >
                Marcar
              </button>
            </div>
          </div>
        </Ventana>
      )}

      {marcandoLote && (
        <Ventana
          titulo="No pasan por el banco"
          subtitulo={`${marcadosSistema.length} movimientos`}
          onCerrar={() => setMarcandoLote(false)}
          ancho="max-w-lg"
        >
          <div className="space-y-3">
            <p className="text-xs text-gray-700">
              Quedan fuera del cuadre de esta cuenta, pero siguen contando en la
              cartola y en el resumen por proyecto. El motivo se anota en todos.
            </p>
            <label className={ROTULO}>Motivo *</label>
            <input aria-label="Motivo "
              className={CAMPO}
              value={motivo}
              onChange={(e) => setMotivo(e.target.value)}
              placeholder="Pagados en efectivo, con caja chica..."
              autoFocus
            />
            <div className="flex gap-2 justify-end">
              <button className={BOTON_CLARO} onClick={() => setMarcandoLote(false)} disabled={enCurso}>
                Cancelar
              </button>
              <button
                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-50"
                disabled={enCurso || motivo.trim() === ""}
                onClick={() => {
                  const ids = marcadosSistema;
                  setMarcandoLote(false);
                  correrLote(() => marcarSinBancoLote(ids, motivo), () => setSelSistema([]));
                }}
              >
                Marcar {marcadosSistema.length}
              </button>
            </div>
          </div>
        </Ventana>
      )}

      {configurando && (
        <FormatoCartola
          idCuenta={idCuenta}
          nombreCuenta={
            cuentas.find((c) => c.id_cuenta === idCuenta)?.alias ??
            cuentas.find((c) => c.id_cuenta === idCuenta)?.banco ??
            "la cuenta"
          }
          formato={formato}
          alCerrar={(mensaje) => {
            setConfigurando(false);
            if (mensaje) {
              setAviso({ ok: true, texto: mensaje });
              router.refresh();
            }
          }}
        />
      )}

      <section className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <Cifra
          rotulo="Saldo en el sistema"
          valor={pesos(saldoSistema)}
          nota="Con lo que hay cargado hoy"
          rojo={saldoSistema < 0}
        />
        <Cifra
          rotulo="Falta pasar del banco"
          valor={`${netoBanco >= 0 ? "+" : "-"}${pesos(Math.abs(netoBanco))}`}
          nota={`${pendientes.length} linea${pendientes.length === 1 ? "" : "s"} del banco sin movimiento`}
        />
        <Cifra
          rotulo="Saldo proyectado"
          valor={pesos(saldoProyectado)}
          nota="Cuando se cuadre todo lo del banco"
          rojo={saldoProyectado < 0}
          destacado
        />
        <Cifra
          rotulo="En duda en el sistema"
          valor={`${netoSistema >= 0 ? "+" : "-"}${pesos(Math.abs(netoSistema))}`}
          nota={`${sinLinea.length} movimiento${sinLinea.length === 1 ? "" : "s"} que el banco no muestra`}
          rojo={sinLinea.length > 0}
        />
      </section>

      {/* --- lo que esta solo en el banco --- */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-dorado-osc">
          En el banco, sin movimiento que lo explique ({pendientes.length}
          {pendientes.length > 0 ? `, ${pesos(totalBanco)}` : ""})
        </h2>

        {puedeConciliar && marcadasBanco.length >= 2 && (
          <BarraLote n={marcadasBanco.length} alSoltar={() => setSelBanco([])}>
            <button
              className={`${BOTON_CLARO} text-red-700`}
              disabled={enCurso}
              title="Las líneas se cargaron por error"
              onClick={async () => {
                if (!await confirmar(`Eliminar ${marcadasBanco.length} lineas de la cartola? Se cargaron por error y no tienen movimiento.`)) return;
                correrLote(() => borrarLineas(marcadasBanco), () => setSelBanco([]));
              }}
            >
              Quitar {marcadasBanco.length} líneas
            </button>
          </BarraLote>
        )}

        <div className="bg-white border border-gray-200 rounded overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-xs">
              <thead className="bg-verde text-white">
                <tr>
                  {puedeConciliar && (
                    <th scope="col" className="px-3 py-2 w-[4%]">
                      <input
                        type="checkbox"
                        aria-label="Marcar todas las líneas"
                        checked={pendientes.length > 0 && marcadasBanco.length === pendientes.length}
                        onChange={(e) => setSelBanco(e.target.checked ? pendientes.map((l) => l.id_linea) : [])}
                      />
                    </th>
                  )}
                  <th scope="col" className="text-left px-3 py-2 w-[10%]">Fecha</th>
                  <th scope="col" className="text-left px-3 py-2 w-[28%]">Descripción</th>
                  <th scope="col" className="text-right px-3 py-2 w-[12%]">Cargo</th>
                  <th scope="col" className="text-right px-3 py-2 w-[12%]">Abono</th>
                  <th scope="col" className="text-left px-3 py-2 w-[38%]">
                    Movimiento que lo explica
                  </th>
                </tr>
              </thead>
              <tbody>
                {pendientes.length === 0 && (
                  <tr>
                    <td colSpan={5 + columnaMarca} className="text-center text-gray-500 py-8">
                      Nada pendiente: todo lo del banco tiene su movimiento.
                    </td>
                  </tr>
                )}

                {pendientes.map((l) => {
                  const opciones = candidatos(l);
                  return (
                    <tr
                      key={l.id_linea}
                      className="border-t border-gray-100 hover:bg-crema"
                    >
                      {puedeConciliar && (
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            aria-label={`Marcar la linea del ${fechaCorta(l.fecha)}`}
                            checked={selBanco.includes(l.id_linea)}
                            onChange={() => alternar(setSelBanco, l.id_linea)}
                          />
                        </td>
                      )}
                      <td className="px-3 py-2 whitespace-nowrap">
                        {fechaCorta(l.fecha)}
                      </td>
                      <td className="px-3 py-2 break-words">
                        {l.descripcion}
                        {l.comentario && (
                          <span className="block text-xs text-gray-700 italic">
                            {l.comentario}
                          </span>
                        )}
                        {l.documento && (
                          <span className="block text-xs text-gray-500">
                            {l.documento}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {Number(l.cargo) ? pesos(l.cargo) : ""}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {Number(l.abono) ? pesos(l.abono) : ""}
                      </td>
                      <td className="px-3 py-2">
                        {puedeConciliar ? (
                          <div className="flex gap-1.5">
                            <select aria-label="Movimiento a cuadrar"
                              className={CAMPO}
                              value={elegido[l.id_linea] ?? ""}
                              onChange={(e) =>
                                setElegido((p) => ({
                                  ...p,
                                  [l.id_linea]: e.target.value,
                                }))
                              }
                            >
                              <option value="">
                                {opciones.length
                                  ? "Elija el movimiento"
                                  : "Sin movimiento por este monto"}
                              </option>
                              {opciones.map(({ mov, distancia }) => (
                                <option key={mov.id_mov} value={mov.id_mov}>
                                  {mov.fecha ? fechaCorta(mov.fecha) : ""}
                                  {" - "}
                                  {pesos(mov.monto)}
                                  {" - "}
                                  {mov.origen_destino ?? ""}
                                  {distancia > 0 && distancia < 900
                                    ? ` (${distancia} d)`
                                    : ""}
                                </option>
                              ))}
                            </select>
                            <button
                              className={BOTON_CLARO}
                              disabled={enCurso || !elegido[l.id_linea]}
                              onClick={() =>
                                correr(() =>
                                  enlazarLinea(
                                    l.id_linea,
                                    Number(elegido[l.id_linea])
                                  )
                                )
                              }
                            >
                              Cuadrar
                            </button>
                            <button
                              className={BOTON_CLARO}
                              disabled={enCurso}
                              title="Crear el movimiento que falta, con los datos del banco"
                              onClick={() => setPasando(l)}
                            >
                              Pasar al sistema
                            </button>
                            <button
                              className={`${BOTON_CLARO} text-red-700`}
                              disabled={enCurso}
                              title="La línea se cargo por error"
                              onClick={() => correr(() => borrarLinea(l.id_linea))}
                            >
                              Quitar
                            </button>
                          </div>
                        ) : (
                          <span className="text-gray-500">Sin cuadrar</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* --- lo que esta solo en el sistema --- */}
      <section className="space-y-2">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-dorado-osc">
          En el sistema, sin respaldo en el banco ({sinLinea.length}
          {sinLinea.length > 0 ? `, ${pesos(totalSistema)}` : ""})
        </h2>

        {puedeConciliar && marcadosSistema.length >= 2 && (
          <BarraLote n={marcadosSistema.length} alSoltar={() => setSelSistema([])}>
            <button
              className={BOTON_CLARO}
              disabled={enCurso}
              title="Se pagaron por fuera del banco: efectivo, caja chica, otra tarjeta"
              onClick={() => {
                setMotivo("");
                setMarcandoLote(true);
              }}
            >
              No pasan por el banco
            </button>
            <button
              className={`${BOTON_CLARO} text-red-700`}
              disabled={enCurso}
              title="El pago no ocurrio: vuelven a quedar pendientes"
              onClick={async () => {
                if (!await confirmar(`Devolver ${marcadosSistema.length} movimientos a pendiente? El pago no ocurrio.`)) return;
                correrLote(() => volverAPendienteLote(marcadosSistema), () => setSelSistema([]));
              }}
            >
              No se pagaron
            </button>
          </BarraLote>
        )}

        <div className="bg-white border border-gray-200 rounded overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-xs">
              <thead className="bg-verde text-white">
                <tr>
                  {puedeConciliar && (
                    <th scope="col" className="px-3 py-2 w-[4%]">
                      <input
                        type="checkbox"
                        aria-label="Marcar todos los movimientos"
                        checked={sinLinea.length > 0 && marcadosSistema.length === sinLinea.length}
                        onChange={(e) => setSelSistema(e.target.checked ? sinLinea.map((m) => m.id_mov) : [])}
                      />
                    </th>
                  )}
                  <th scope="col" className="text-left px-3 py-2 w-[12%]">Fecha</th>
                  <th scope="col" className="text-left px-3 py-2 w-[38%]">Origen / Destino</th>
                  <th scope="col" className="text-left px-3 py-2 w-[14%]">Tipo</th>
                  <th scope="col" className="text-right px-3 py-2 w-[18%]">Monto</th>
                  <th scope="col" className="text-left px-3 py-2 w-[18%]">Documento</th>
                  {puedeConciliar && <th scope="col" className="px-3 py-2 w-[22%]" />}
                </tr>
              </thead>
              <tbody>
                {sinLinea.length === 0 && (
                  <tr>
                    <td
                      colSpan={puedeConciliar ? 7 : 5}
                      className="text-center text-gray-500 py-8"
                    >
                      Todo lo registrado aparece en la cartola del banco.
                    </td>
                  </tr>
                )}

                {sinLinea.map((m) => (
                  <tr
                    key={m.id_mov}
                    className="border-t border-gray-100 hover:bg-crema"
                  >
                    {puedeConciliar && (
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label={`Marcar ${m.origen_destino ?? "el movimiento"}`}
                          checked={selSistema.includes(m.id_mov)}
                          onChange={() => alternar(setSelSistema, m.id_mov)}
                        />
                      </td>
                    )}
                    <td className="px-3 py-2 whitespace-nowrap">
                      {m.fecha ? fechaCorta(m.fecha) : ""}
                    </td>
                    <td className="px-3 py-2 truncate">{m.origen_destino}{m.partes && m.partes > 1 ? <span className="ml-1 text-xs text-dorado-osc">({m.partes} partes)</span> : null}</td>
                    <td className="px-3 py-2 text-gray-600">{m.tipo}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {pesos(m.monto)}
                    </td>
                    <td className="px-3 py-2 text-gray-600 truncate">
                      {m.documento}
                    </td>
                    {puedeConciliar && (
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1.5 justify-end">
                          <button
                            className={BOTON_CLARO}
                            disabled={enCurso}
                            title="Se pago por fuera del banco: efectivo, caja chica, otra tarjeta"
                            onClick={() => {
                              setMotivo("");
                              setMarcando(m);
                            }}
                          >
                            No pasa por el banco
                          </button>
                          <button
                            className={`${BOTON_CLARO} text-red-700`}
                            disabled={enCurso}
                            title="El pago no ocurrio: vuelve a quedar pendiente"
                            onClick={() => correr(() => volverAPendiente(m.id_mov))}
                          >
                            No se pago
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {sinBanco.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-dorado-osc">
            No pasan por el banco ({sinBanco.length})
          </h2>

          <div className="bg-white border border-gray-200 rounded overflow-hidden">
            <div className="overflow-x-auto"><table className="w-full table-fixed text-xs">
              <thead className="bg-verde text-white">
                <tr>
                  <th scope="col" className="text-left px-3 py-2 w-[12%]">Fecha</th>
                  <th scope="col" className="text-left px-3 py-2 w-[28%]">Origen / Destino</th>
                  <th scope="col" className="text-right px-3 py-2 w-[14%]">Monto</th>
                  <th scope="col" className="text-left px-3 py-2 w-[32%]">Por que</th>
                  {puedeConciliar && <th scope="col" className="px-3 py-2 w-[14%]" />}
                </tr>
              </thead>
              <tbody>
                {sinBanco.map((m) => (
                  <tr key={m.id_mov} className="border-t border-gray-100">
                    <td className="px-3 py-2 whitespace-nowrap">
                      {m.fecha ? fechaCorta(m.fecha) : ""}
                    </td>
                    <td className="px-3 py-2 truncate">{m.origen_destino}{m.partes && m.partes > 1 ? <span className="ml-1 text-xs text-dorado-osc">({m.partes} partes)</span> : null}</td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {pesos(m.monto)}
                    </td>
                    <td
                      className="px-3 py-2 text-gray-600 truncate"
                      title={m.sin_banco_motivo ?? ""}
                    >
                      {m.sin_banco_motivo}
                    </td>
                    {puedeConciliar && (
                      <td className="px-3 py-2 text-right">
                        <button
                          className={BOTON_CLARO}
                          disabled={enCurso}
                          onClick={() => correr(() => devolverMarcaDeBanco(m.id_mov))}
                        >
                          Deshacer
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table></div>
          </div>

          <p className="text-xs text-gray-500">
            Se pagaron por fuera de esta cuenta, asi que no se esperan en la
            cartola. Siguen sumando en la cartola del sistema y en el resumen por
            proyecto.
          </p>
        </section>
      )}

      {/* --- lo que ya calzo --- */}
      {cuadradas.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-dorado-osc">
            Ya cuadrado ({cuadradas.length})
          </h2>

          {puedeConciliar && marcadasCuadradas.length >= 2 && (
            <BarraLote n={marcadasCuadradas.length} alSoltar={() => setSelCuadradas([])}>
              <button
                className={BOTON_CLARO}
                disabled={enCurso}
                onClick={async () => {
                  if (!await confirmar(`Deshacer ${marcadasCuadradas.length} cuadres? Las lineas y los movimientos vuelven a quedar sueltos.`)) return;
                  correrLote(() => desenlazarLineas(marcadasCuadradas), () => setSelCuadradas([]));
                }}
              >
                Deshacer {marcadasCuadradas.length} cuadres
              </button>
            </BarraLote>
          )}

          <div className="bg-white border border-gray-200 rounded overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-xs">
                <thead className="bg-verde text-white">
                  <tr>
                    {puedeConciliar && (
                      <th scope="col" className="px-3 py-2 w-[4%]">
                        <input
                          type="checkbox"
                          aria-label="Marcar todos los cuadres"
                          checked={marcadasCuadradas.length === cuadradas.length}
                          onChange={(e) => setSelCuadradas(e.target.checked ? cuadradas.map((l) => l.id_linea) : [])}
                        />
                      </th>
                    )}
                    <th scope="col" className="text-left px-3 py-2 w-[12%]">Fecha</th>
                    <th scope="col" className="text-left px-3 py-2 w-[30%]">
                      Línea del banco
                    </th>
                    <th scope="col" className="text-right px-3 py-2 w-[14%]">Monto</th>
                    <th scope="col" className="text-left px-3 py-2 w-[32%]">Movimiento</th>
                    <th scope="col" className="px-3 py-2 w-[12%]" />
                  </tr>
                </thead>
                <tbody>
                  {cuadradas.map((l) => {
                    const m = porId.get(l.id_mov!);
                    return (
                      <tr
                        key={l.id_linea}
                        className="border-t border-gray-100 hover:bg-crema"
                      >
                        {puedeConciliar && (
                          <td className="px-3 py-2">
                            <input
                              type="checkbox"
                              aria-label={`Marcar el cuadre del ${fechaCorta(l.fecha)}`}
                              checked={selCuadradas.includes(l.id_linea)}
                              onChange={() => alternar(setSelCuadradas, l.id_linea)}
                            />
                          </td>
                        )}
                        <td className="px-3 py-2 whitespace-nowrap">
                          {fechaCorta(l.fecha)}
                        </td>
                        <td className="px-3 py-2 truncate">{l.descripcion}</td>
                        <td className="px-3 py-2 text-right tabular-nums">
                          {pesos(Number(l.cargo) + Number(l.abono))}
                        </td>
                        <td className="px-3 py-2 truncate">
                          {m ? (
                            <>
                              {m.origen_destino}
                              <span className="block text-xs text-gray-500">
                                {m.fecha ? fechaCorta(m.fecha) : ""} -{" "}
                                {pesos(m.monto)}
                              </span>
                            </>
                          ) : (
                            <span className="text-gray-500">
                              fuera del periodo
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {puedeConciliar && (
                            <button
                              className={BOTON_CLARO}
                              disabled={enCurso}
                              onClick={() =>
                                correr(() => desenlazarLinea(l.id_linea))
                              }
                            >
                              Deshacer
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </>
  );
}

// Una cifra del cuadre, con lo que significa debajo: el numero solo no dice
// nada.
function Cifra({
  rotulo,
  valor,
  nota,
  rojo,
  destacado,
}: {
  rotulo: string;
  valor: string;
  nota: string;
  rojo?: boolean;
  destacado?: boolean;
}) {
  return (
    <div
      className={`bg-white border rounded px-3 py-2 ${
        destacado ? "border-verde" : "border-gray-200"
      }`}
    >
      <div className="text-xs uppercase tracking-wide text-dorado-osc font-semibold">
        {rotulo}
      </div>
      <div
        className={`text-sm font-semibold tabular-nums ${
          rojo ? "text-red-700" : destacado ? "text-verde" : "text-negro"
        }`}
      >
        {valor}
      </div>
      <div className="text-xs text-gray-500">{nota}</div>
    </div>
  );
}

// La barra que aparece al marcar dos o mas filas: lo que se haga vale para
// todas las marcadas.
function BarraLote({
  n,
  alSoltar,
  children,
}: {
  n: number;
  alSoltar: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-2 bg-crema border border-gray-300 rounded px-3 py-1.5 text-xs"
    >
      <span className="font-semibold text-gray-800">{n} marcadas</span>
      {children}
      <button className="text-gray-600 underline ml-auto" onClick={alSoltar}>
        Soltar seleccion
      </button>
    </div>
  );
}
