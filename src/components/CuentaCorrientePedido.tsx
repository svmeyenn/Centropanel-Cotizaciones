"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { importe, pesos, decimalesDe, porcentaje, fecha as fmtFecha, hoyISO } from "@/lib/formato";
import {
  registrarPago,
  anularPago,
  definirGastoFinanciero,
  type DatosPago,
} from "@/app/pedidos/acciones";

export interface Cuenta {
  subtotal: number;
  descuento_monto: number;
  descuento2_monto: number;
  descuento3_monto: number;
  total_neto: number;
  iva: number;
  total_sin_comision: number;
  comision_pct: number;
  comision_monto: number;
  total: number;
  pie_pct: number;
  pie_monto: number;
  abonado: number;
  saldo: number;
  pie_cubierto: boolean;
  // Lo que ya tiene documento tributario y lo que falta por documentar. La
  // venta se factura contra los depositos, asi que no van juntos con el cobro.
  facturado: number;
  por_facturar: number;
}

export interface PagoVista {
  id: number;
  fecha: string;
  monto: number;
  medio: string | null;
  referencia: string | null;
  quien: string | null;
  // Lo que cobro el procesador por este pago, con IVA incluido; vacio = por definir.
  gasto: number | null;
  requiereGasto: boolean;
  sugerido: number;
}

const MEDIOS = [
  "Transferencia",
  "Efectivo",
  "Cheque",
  "Tarjeta",
  "Link de Pago",
  "Otro",
];

// Cuenta corriente del pedido: lo pactado, lo abonado y lo que falta. El pie
// no es informativo: mientras no este cubierto, el pedido no puede pedir
// insumos a los proveedores.
export default function CuentaCorrientePedido({
  idPedido,
  formaPago,
  medioPago,
  cuenta,
  impuesto = "IVA",
  tasaIva = 0,
  pagos,
  puedeCrear,
  esAdmin,
  moneda = "CLP",
  gastoPorMedio = {},
}: {
  // Medios de pago que llevan gasto financiero, con la tasa (%) con que se sugiere.
  gastoPorMedio?: Record<string, number>;
  idPedido: number;
  moneda?: string;
  formaPago: string | null;
  medioPago: string | null;
  cuenta: Cuenta;
  // IVA en Chile, IGV en Peru.
  impuesto?: string;
  tasaIva?: number;
  pagos: PagoVista[];
  puedeCrear: boolean;
  esAdmin: boolean;
}) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  // El gasto financiero que se esta editando: un administrador o supervisor lo define cuando llega la liquidacion.
  const [editandoGasto, setEditandoGasto] = useState<number | null>(null);
  const [valorGasto, setValorGasto] = useState("");
  const [d, setD] = useState<DatosPago>({
    fecha: hoyISO(),
    monto: 0,
    medio: "Transferencia",
    referencia: "",
    notas: "",
  });
  const [gastoTexto, setGastoTexto] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  const input = "border border-gray-300 rounded px-2 py-1 text-sm w-full";
  const faltaPie = Math.max(cuenta.pie_monto - cuenta.abonado, 0);
  // El gasto financiero se define al registrar el pago, si el medio lo lleva y quien registra es administrador o supervisor.
  const llevaGasto = esAdmin && d.medio in gastoPorMedio;
  const gastoSugerido = llevaGasto ? Math.round((d.monto * gastoPorMedio[d.medio]) / 100) : 0;

  return (
    <div className="bg-white border border-gray-200 rounded overflow-hidden">
      <div className="bg-verde text-white text-xs font-semibold px-3 py-2">
        CUENTA CORRIENTE
      </div>

      <div className="p-3 space-y-3">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Dato titulo={`Total con ${impuesto}`} valor={importe(cuenta.total, moneda)} destacado />
          <Dato
            titulo={`Pie exigido (${porcentaje(cuenta.pie_pct)} %)`}
            valor={importe(cuenta.pie_monto, moneda)}
          />
          <Dato titulo="Abonado" valor={importe(cuenta.abonado, moneda)} />
          <Dato titulo="Saldo" valor={importe(cuenta.saldo, moneda)} />
        </div>

        {(formaPago || medioPago) && (
          <p className="text-xs text-gray-500">
            {formaPago}
            {formaPago && medioPago ? " \u00b7 " : ""}
            {medioPago}
          </p>
        )}

        {cuenta.comision_pct > 0 && (
          <p className="text-xs text-gray-600">
            Total sin comision {importe(cuenta.total_sin_comision, moneda)} + recargo{" "}
            {porcentaje(cuenta.comision_pct)} % ({importe(cuenta.comision_monto, moneda)})
            = {importe(cuenta.total, moneda)}. El recargo hace que el neto llegue completo.
          </p>
        )}

        {cuenta.pie_monto > 0 &&
          (cuenta.pie_cubierto ? (
            <div className="bg-green-50 border border-green-200 text-green-900 text-xs rounded p-3">
              <strong>Pie cubierto.</strong> El pedido ya puede pedir insumos a
              los proveedores.
            </div>
          ) : (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 text-xs rounded p-3">
              <strong>Falta el pie: {importe(faltaPie, moneda)}.</strong> Hasta que se
              registre --o un administrador lo autorice en el recuadro de compras--, no se generan solicitudes a proveedores: comprar antes
              seria financiar la producción con caja propia.
            </div>
          ))}

        {cuenta.pie_monto === 0 && (
          <p className="text-xs text-gray-500">
            Esta forma de pago no exige pie, asi que se puede comprar de
            inmediato.
          </p>
        )}

        {error && (
          <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded p-3">
            {error}
          </div>
        )}

        {puedeCrear &&
          (abierto ? (
            <div className="bg-crema border border-dorado rounded p-3 space-y-2">
              <div className="text-sm font-semibold text-verde">
                Registrar pago
              </div>
              <div className="grid md:grid-cols-4 gap-2">
                <label className="text-xs">
                  <span className="block text-dorado-osc font-semibold mb-1">
                    Fecha
                  </span>
                  <input
                    type="date"
                    className={input}
                    value={d.fecha}
                    onChange={(e) => setD({ ...d, fecha: e.target.value })}
                  />
                </label>
                <label className="text-xs">
                  <span className="block text-dorado-osc font-semibold mb-1">
                    Monto
                  </span>
                  {decimalesDe(moneda) > 0 ? (
                    // Con centimos el navegador entrega el numero ya leido: no se
                    // adivina si la coma o el punto son decimales.
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className={`${input} text-right`}
                      value={d.monto || ""}
                      onChange={(e) => setD({ ...d, monto: Number(e.target.value) || 0 })}
                    />
                  ) : (
                    <input
                      type="text"
                      inputMode="numeric"
                      className={`${input} text-right`}
                      value={pesos(d.monto)}
                      onChange={(e) =>
                        setD({
                          ...d,
                          monto: Number(e.target.value.replace(/\D/g, "")) || 0,
                        })
                      }
                    />
                  )}
                  {faltaPie > 0 && (
                    <button
                      onClick={() => setD({ ...d, monto: faltaPie })}
                      className="bg-verde text-white text-xs font-semibold px-2 py-0.5 rounded mt-0.5"
                    >
                      usar el pie que falta ({importe(faltaPie, moneda)})
                    </button>
                  )}
                </label>
                <label className="text-xs">
                  <span className="block text-dorado-osc font-semibold mb-1">
                    Medio
                  </span>
                  <select
                    className={input}
                    value={d.medio}
                    onChange={(e) => setD({ ...d, medio: e.target.value })}
                  >
                    {MEDIOS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  <span className="block text-dorado-osc font-semibold mb-1">
                    Referencia
                  </span>
                  <input
                    className={input}
                    placeholder="N de transferencia, cheque..."
                    value={d.referencia}
                    onChange={(e) => setD({ ...d, referencia: e.target.value })}
                  />
                </label>
              </div>
              {llevaGasto && (
                <label className="text-xs block md:w-1/2">
                  <span className="block text-dorado-osc font-semibold mb-1">
                    Gasto financiero de este pago, con {impuesto} incluido (opcional)
                  </span>
                  <input
                    inputMode="decimal"
                    className={`${input} text-right`}
                    placeholder={gastoSugerido > 0 ? `sugerido ${importe(gastoSugerido, moneda)}` : "0"}
                    value={gastoTexto}
                    onChange={(e) => setGastoTexto(e.target.value)}
                  />
                  <span className="block text-xs text-gray-600 mt-0.5">
                    Lo que cobra el procesador. Si aún no llega la liquidación, dejelo vacío y se define después; mientras tanto el margen real queda provisorio.
                    {gastoSugerido > 0 && (
                      <button type="button" className="ml-1 text-verde underline" onClick={() => setGastoTexto(String(gastoSugerido))}>
                        usar el sugerido
                      </button>
                    )}
                  </span>
                </label>
              )}
              <div className="flex gap-2">
                <button
                  onClick={() =>
                    empezar(async () => {
                      setError(null);
                      const texto = gastoTexto.trim();
                      const gasto = llevaGasto && texto !== "" ? Number(texto.replace(/\./g, "").replace(",", ".")) : null;
                      if (gasto != null && (!Number.isFinite(gasto) || gasto < 0)) {
                        setError("El gasto financiero no es valido.");
                        return;
                      }
                      const r = await registrarPago(idPedido, { ...d, gasto });
                      if (r?.error) {
                        setError(r.error);
                        return;
                      }
                      setAbierto(false);
                      setGastoTexto("");
                      setD({ ...d, monto: 0, referencia: "" });
                      router.refresh();
                    })
                  }
                  disabled={pendiente || !d.monto}
                  className="bg-verde text-white text-xs font-semibold px-3 py-1 rounded disabled:opacity-40"
                >
                  {pendiente ? "Grabando..." : "Grabar pago"}
                </button>
                <button
                  onClick={() => setAbierto(false)}
                  className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => {
                setError(null);
                setD({ ...d, monto: faltaPie > 0 ? faltaPie : 0 });
                setAbierto(true);
              }}
              className="bg-verde text-white text-xs font-semibold px-3 py-1 rounded"
            >
              Registrar pago
            </button>
          ))}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th scope="col" className="text-left px-3 py-2 w-28">Fecha</th>
                <th scope="col" className="text-right px-3 py-2 w-32">Monto</th>
                <th scope="col" className="text-left px-3 py-2">Medio</th>
                <th scope="col" className="text-left px-3 py-2">Referencia</th>
                <th scope="col" className="text-left px-3 py-2">Registro</th>
                {esAdmin && <th scope="col" className="text-left px-3 py-2 w-44">Gasto financiero</th>}
                {esAdmin && <th scope="col" className="px-3" />}
              </tr>
            </thead>
            <tbody>
              {pagos.length === 0 && (
                <tr>
                  <td
                    colSpan={esAdmin ? 7 : 5}
                    className="text-center text-gray-500 py-6"
                  >
                    Sin pagos registrados.
                  </td>
                </tr>
              )}
              {pagos.map((p) => (
                <tr key={p.id} className="border-t border-gray-100">
                  <td className="px-3 py-2">{fmtFecha(p.fecha)}</td>
                  <td className="px-3 py-2 text-right font-semibold">
                    {importe(p.monto, moneda)}
                  </td>
                  <td className="px-3 py-2">{p.medio ?? ""}</td>
                  <td className="px-3 py-2 text-gray-600">
                    {p.referencia ?? ""}
                  </td>
                  <td className="px-3 py-2 text-gray-500">{p.quien ?? ""}</td>
                  {esAdmin && (
                    <td className="px-3 py-2">
                      {editandoGasto === p.id ? (
                        <span className="inline-flex items-center gap-1">
                          <input
                            aria-label="Gasto financiero"
                            autoFocus
                            inputMode="decimal"
                            className="border border-gray-300 rounded px-1.5 py-0.5 w-24 text-right"
                            value={valorGasto}
                            onChange={(e) => setValorGasto(e.target.value)}
                          />
                          <button
                            type="button"
                            className="bg-verde text-white font-semibold px-2 py-0.5 rounded"
                            onClick={() =>
                              empezar(async () => {
                                const n = valorGasto.trim() === "" ? null : Number(valorGasto.replace(/\./g, "").replace(",", "."));
                                const r = await definirGastoFinanciero(p.id, idPedido, n);
                                if (r?.error) setError(r.error);
                                else {
                                  setEditandoGasto(null);
                                  router.refresh();
                                }
                              })
                            }
                          >
                            OK
                          </button>
                          <button type="button" className="border border-gray-300 px-1.5 py-0.5 rounded" onClick={() => setEditandoGasto(null)}>
                            x
                          </button>
                        </span>
                      ) : (
                        <span>
                          {p.gasto != null ? (
                            <>
                              {importe(p.gasto, moneda)}
                              <span className="block text-xs text-gray-500">sin {impuesto}: {importe(Math.round(p.gasto / (1 + tasaIva)), moneda)}</span>
                            </>
                          ) : p.requiereGasto ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-xs font-semibold">Por definir</span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                          <button
                            type="button"
                            className="ml-2 text-verde underline"
                            onClick={() => {
                              setError(null);
                              setEditandoGasto(p.id);
                              setValorGasto(p.gasto != null ? String(p.gasto) : p.sugerido > 0 ? String(p.sugerido) : "");
                            }}
                          >
                            {p.gasto != null ? "Editar" : "Definir"}
                          </button>
                        </span>
                      )}
                    </td>
                  )}
                  {esAdmin && (
                    <td className="px-2 py-2 text-right">
                      <button
                        onClick={() =>
                          empezar(async () => {
                            const r = await anularPago(p.id, idPedido);
                            if (r?.error) setError(r.error);
                            else router.refresh();
                          })
                        }
                        className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
                      >
                        anular
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function Dato({
  titulo,
  valor,
  destacado,
}: {
  titulo: string;
  valor: string;
  destacado?: boolean;
}) {
  return (
    <div className={`rounded p-3 ${destacado ? "bg-crema" : "bg-gray-50"}`}>
      <div className="text-xs text-gray-500">{titulo}</div>
      <div
        className={`font-bold ${destacado ? "text-verde" : "text-gray-800"}`}
      >
        {valor}
      </div>
    </div>
  );
}
