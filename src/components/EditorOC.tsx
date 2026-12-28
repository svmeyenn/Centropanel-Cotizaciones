"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import VentanaNuevaMateria from "@/components/VentanaNuevaMateria";
import type { ItemBuscado } from "@/app/necesidades/acciones";
import {
  agregarItemOC,
  buscarItemsOC,
  costoItemOC,
  type ItemOC,
  anularOC,
  anularCascadaOC,
  asignarMaestraOC,
  aprobarOC,
  borrarLineaOC,
  borrarOC,
  enviarAprobacion,
  facturarOC,
  actualizarCabeceraOC,
  guardarCabeceraOC,
  guardarLineaOC,
  marcarEnviadaOC,
  rechazarOC,
  recibirOC,
  reversarAprobacionOC,
  reversarFacturaDocOC,
  reversarGuiaOC,
  reversarPagoOC,
  anularPagoOC,
  reversarRecepcionesOC,
  solicitarPagoOC,
  solicitarAnticipoOC,
} from "@/app/compras/acciones";
import { dinero, fecha as fmtFecha, unidades as fmtUnid } from "@/lib/formato";
import { porcentajeImpuesto, rotuloDescuento } from "@/lib/factura";
import { confirmar, pedirTexto } from "@/components/dialogos";

export interface OcDatos {
  id: number;
  id_pais: number;
  num_oc: string;
  estado: string;
  fecha_entrega: string | null;
  direccion_entrega: string | null;
  modalidad_entrega: "Despacho" | "Retiro";
  contacto_entrega: string | null;
  telefono_entrega: string | null;
  email_entrega: string | null;
  condiciones_pago: string | null;
  anticipo_pct: number;
  anticipo_monto: number;
  notas: string | null;
  total: number;
  id_partida: number | null;
  motivo_rechazo: string | null;
  moneda: string;
  subtotal: number;
  descuento_tipo: "pct" | "monto";
  descuento_valor: number;
  descuento_monto: number;
  subtotal_neto: number;
  iva_pct: number;
  iva_monto: number;
  impuesto: "IVA" | "IGV";
}
export interface Linea {
  id: number;
  sku?: string | null;
  descripcion: string;
  unidades: number;
  costo_unitario: number;
  recibido: number;
  // Linea de cargo (flete u otro): sin producto ni materia prima, no se recibe.
  esCargo?: boolean;
  // El proveedor de la orden no tiene este item en su maestra.
  sinMaestra?: boolean;
}

const input = "border border-gray-300 rounded px-2 py-1 text-xs w-full";
const boton = "bg-verde text-white text-xs font-semibold px-3 py-1 rounded disabled:opacity-40";
const botonGris = "bg-gray-200 text-gray-700 text-xs font-semibold px-3 py-1 rounded disabled:opacity-40";
const num = (t: string) => Number(t.replace(/\./g, "").replace(",", ".")) || 0;
const hoyLocal = () => new Date().toLocaleDateString("en-CA");
const ESTADOS_RECIBIBLES = ["Aprobada", "Enviada", "Recibida parcial", "Recibida", "Facturada", "Pagada"];

export interface GuiaOC {
  id: number;
  numero: string | null;
  fecha: string;
  notas: string | null;
  id_factura: number | null;
  lineas: { descripcion: string; cantidad: number }[];
}
export interface FacturaOC {
  id: number;
  numero: string;
  fecha: string;
  neto: number;
  iva: number;
  total: number;
  cierra_oc: boolean;
}
export interface PagoOC {
  id_mov: number;
  monto: number;
  fecha: string | null;
  estado_pago: string;
  documento: string | null;
  comentario: string | null;
  anticipo_oc: boolean;
  id_oc_factura: number | null;
}

export default function EditorOC({
  oc,
  lineas,
  partidas,
  guias,
  facturas,
  pagos,
  cuentas,
  categorias,
  puedeAprobar,
  puedeCrear,
  esAdmin,
  esAdministrador,
  puedePagar,
}: {
  oc: OcDatos;
  lineas: Linea[];
  partidas: { id: number; nombre: string }[];
  guias: GuiaOC[];
  facturas: FacturaOC[];
  pagos: PagoOC[];
  cuentas: { id: number; alias: string }[];
  categorias: { id: number; nombre: string }[];
  puedeAprobar: boolean;
  puedeCrear: boolean;
  esAdmin: boolean;
  // Reversar un pago hecho lo exige la base (solo Administrador); anular uno pendiente exige permiso de pagar gastos.
  esAdministrador: boolean;
  puedePagar: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();
  const m = oc.moneda;
  const borrador = oc.estado === "Borrador";
  // Emitida --pendiente, aprobada o enviada--: la entrega, la direccion y las notas aun se pueden corregir.
  const emitida = ["Pendiente aprobacion", "Aprobada", "Enviada"].includes(oc.estado);
  const editaCab = borrador || emitida;
  const [editando, setEditando] = useState(false);

  const [cab, setCab] = useState({
    id_partida: oc.id_partida ? String(oc.id_partida) : "",
    fecha_entrega: oc.fecha_entrega ?? "",
    direccion_entrega: oc.direccion_entrega ?? "",
    modalidad_entrega: oc.modalidad_entrega,
    contacto_entrega: oc.contacto_entrega ?? "",
    telefono_entrega: oc.telefono_entrega ?? "",
    email_entrega: oc.email_entrega ?? "",
    descuento_tipo: oc.descuento_tipo,
    descuento_valor: oc.descuento_valor ? String(oc.descuento_valor) : "",
    condiciones_pago: oc.condiciones_pago ?? "",
    anticipo_pct: oc.anticipo_pct ? String(oc.anticipo_pct) : "",
    anticipo_monto: oc.anticipo_monto ? String(oc.anticipo_monto) : "",
    notas: oc.notas ?? "",
  });
  const [ant, setAnt] = useState({ monto: "", motivo: "" });
  const [nl, setNl] = useState({ id: 0, descripcion: "", unidades: "1", costo: "" });
  // Item de la maestra elegido para la linea nueva; sin item, la linea es de texto libre.
  const [sel, setSel] = useState<ItemBuscado | null>(null);
  const [busca, setBusca] = useState("");
  const [encontrados, setEncontrados] = useState<ItemOC[]>([]);
  const [creando, setCreando] = useState(false);
  useEffect(() => {
    if (sel || busca.trim().length < 2) {
      setEncontrados([]);
      return;
    }
    let vigente = true;
    const t = setTimeout(() => {
      buscarItemsOC(oc.id, busca).then((r) => vigente && setEncontrados(r));
    }, 250);
    return () => {
      vigente = false;
      clearTimeout(t);
    };
  }, [busca, sel, oc.id]);
  function elegir(it: ItemBuscado, costo = 0) {
    setSel(it);
    setBusca("");
    setEncontrados([]);
    setNl((n) => ({ ...n, descripcion: it.descripcion, costo: costo > 0 ? String(costo) : "" }));
    // Recien creado: aun no hay costo que mostrar; si el proveedor ya lo tiene, se completa solo.
    if (costo === 0)
      costoItemOC(oc.id, { tipo: it.tipo, id: it.id }).then(({ costo: c, error }) => {
        if (error) return setError(`No se pudo traer el costo del proveedor: ${error}`);
        if (c > 0) setNl((n) => (n.descripcion === it.descripcion ? { ...n, costo: String(c) } : n));
      });
  }
  function limpiarLinea() {
    setSel(null);
    setBusca("");
    setNl({ id: 0, descripcion: "", unidades: "1", costo: "" });
  }
  const [rec, setRec] = useState<Record<number, string>>({});
  const [guia, setGuia] = useState("");
  const [fechaGuia, setFechaGuia] = useState(hoyLocal());
  const [notasGuia, setNotasGuia] = useState("");
  const dec = m === "CLP" ? 0 : 2;
  const redondear = (n: number) => Number(n.toFixed(dec));
  const facturado = facturas.reduce((a, f) => a + f.total, 0);
  const cerrada = facturas.some((f) => f.cierra_oc);
  const pctFact = oc.total > 0 ? Math.round((100 * facturado) / oc.total) : 0;
  const pagadoDe = (idFactura: number | null) =>
    pagos.filter((p) => p.id_oc_factura === idFactura && (p.fecha || p.estado_pago === "Pagado")).reduce((a, p) => a + p.monto, 0);
  // Saldo de cada factura: primero lo pagado y ligado a ella; despues los pagos sin factura (anticipos y a cuenta)
  // se reparten entre las facturas, por fecha e id, hasta agotarse. `facturas` ya llega ordenada por fecha e id.
  const saldos = (() => {
    const mapa = new Map<number, number>();
    let libre = pagos.filter((p) => p.id_oc_factura == null).reduce((a, p) => a + p.monto, 0);
    for (const f of facturas) {
      const resto = f.total - pagos.filter((p) => p.id_oc_factura === f.id).reduce((a, p) => a + p.monto, 0);
      const absorbe = Math.min(Math.max(resto, 0), libre);
      libre -= absorbe;
      mapa.set(f.id, resto - absorbe);
    }
    return mapa;
  })();
  const saldoDe = (f: FacturaOC) => saldos.get(f.id) ?? f.total;
  // Guias que cubre la factura nueva: por defecto todas las que aun no tienen factura.
  const guiasLibres = guias.filter((g) => !g.id_factura);
  const [guiasSel, setGuiasSel] = useState<number[] | null>(null);
  const selIds = guiasSel ?? guiasLibres.map((g) => g.id);
  const factorNeto = oc.subtotal > 0 ? oc.subtotal_neto / oc.subtotal : 1;
  const sumaGuias = guias
    .filter((g) => selIds.includes(g.id))
    .reduce(
      (a, g) =>
        a +
        g.lineas.reduce((b, l) => b + l.cantidad * (lineas.find((x) => x.descripcion === l.descripcion)?.costo_unitario ?? 0), 0),
      0
    );
  const totalSugerido =
    selIds.length > 0 && sumaGuias > 0
      ? redondear(sumaGuias * factorNeto * (1 + oc.iva_pct))
      : Math.max(0, redondear(oc.total - facturado));
  const [fac, setFac] = useState({ numero: "", fecha: hoyLocal(), total: "", neto: "", iva: "", cierra: false });
  const facTotal = fac.total !== "" ? num(fac.total) : totalSugerido;
  const facNetoCalc = redondear(facTotal / (1 + oc.iva_pct));
  const facNeto = fac.neto !== "" ? num(fac.neto) : facNetoCalc;
  const facIva = fac.iva !== "" ? num(fac.iva) : redondear(facTotal - facNeto);
  const solicitado = pagos.reduce((a, p) => a + p.monto, 0);
  // Con un pago pendiente de la misma factura, pedir otro exige habilitarlo a proposito.
  const [pagoHabilitado, setPagoHabilitado] = useState(false);
  const facturasConSaldo = facturas.filter((f) => saldoDe(f) > 0.009);
  const [pago, setPago] = useState<{ monto: string; cuenta: string; categoria: string; documento: string; factura: number | null }>({
    monto: "",
    cuenta: "",
    categoria: "",
    documento: "",
    factura: null,
  });
  // 0 = sin factura (a cuenta).
  const facSel = pago.factura !== null ? pago.factura : (facturasConSaldo[0]?.id ?? 0);
  const facPago = facturas.find((f) => f.id === facSel);
  const pagoSugerido = facPago ? Math.max(0, redondear(saldoDe(facPago))) : Math.max(0, redondear(oc.total - solicitado));
  const pagoMonto = pago.monto !== "" ? pago.monto : String(pagoSugerido);
  const pendienteDeFactura = pagos.some((p) => !p.fecha && p.estado_pago !== "Pagado" && p.id_oc_factura === (facSel || null));

  function ejecutar(f: () => Promise<{ error?: string } | undefined>, despues?: () => void) {
    setError(null);
    empezar(async () => {
      const r = await f();
      if (r?.error) setError(r.error);
      else {
        despues?.();
        router.refresh();
      }
    });
  }

  const pendienteRecibir = lineas.some((l) => !l.esCargo && l.recibido < l.unidades);
  const recibible = ESTADOS_RECIBIBLES.includes(oc.estado) && pendienteRecibir;
  // Se puede facturar antes de recibir, desde que la orden esta aprobada.
  const facturable = ["Aprobada", "Enviada", "Recibida parcial", "Recibida"].includes(oc.estado);
  const pagable =
    ["Aprobada", "Enviada", "Recibida parcial", "Recibida", "Facturada"].includes(oc.estado) ||
    (oc.estado === "Pagada" && facturasConSaldo.length > 0);
  const anulable = ["Borrador", "Pendiente aprobacion", "Rechazada", "Aprobada", "Enviada"].includes(oc.estado);

  return (
    <div className="space-y-4">
      {error && <div className="bg-red-50 border border-red-200 text-red-700 text-sm rounded p-3">{error}</div>}
      {oc.estado === "Rechazada" && (
        <div className="bg-red-50 border border-red-200 text-red-800 text-sm rounded p-3">
          Rechazada: {oc.motivo_rechazo}. Anule esta orden y cree una nueva con los cambios.
        </div>
      )}
      {oc.estado === "Pendiente aprobacion" && !puedeAprobar && (
        <div className="bg-amber-50 border border-amber-200 text-amber-800 text-sm rounded p-3">
          Esperando la aprobacion de quien corresponde. No puede salir ni pagarse hasta entonces.
        </div>
      )}

      {/* acciones del flujo */}
      <div className="flex flex-wrap gap-2">
        {borrador && puedeCrear && (
          <button className={boton} disabled={pendiente} onClick={() => ejecutar(() => enviarAprobacion(oc.id))}>
            Enviar a aprobacion
          </button>
        )}
        {oc.estado === "Pendiente aprobacion" && puedeAprobar && (
          <>
            <button className={boton} disabled={pendiente} onClick={() => ejecutar(() => aprobarOC(oc.id))}>
              Aprobar
            </button>
            <button
              className={botonGris}
              disabled={pendiente}
              onClick={async () => {
                const motivo = await pedirTexto("Motivo del rechazo:");
                if (motivo) ejecutar(() => rechazarOC(oc.id, motivo));
              }}
            >
              Rechazar
            </button>
          </>
        )}
        {oc.estado === "Aprobada" && esAdmin && (
          <button
            className={botonGris}
            disabled={pendiente}
            onClick={async () => {
              const motivo = await pedirTexto("Motivo para reversar la aprobacion:");
              if (motivo) ejecutar(() => reversarAprobacionOC(oc.id, motivo));
            }}
          >
            Reversar aprobacion
          </button>
        )}
        {oc.estado === "Aprobada" && puedeCrear && (
          <button className={boton} disabled={pendiente} onClick={() => ejecutar(() => marcarEnviadaOC(oc.id))}>
            Marcar como enviada al proveedor
          </button>
        )}
        {editaCab && puedeCrear && (
          <button className={botonGris} disabled={pendiente} onClick={() => setEditando(!editando)}>
            {editando ? "Cerrar edicion" : "Editar cabecera"}
          </button>
        )}
        {guias.length > 0 && !guias.some((g) => g.id_factura) && esAdmin && (
          <button
            className={botonGris}
            disabled={pendiente}
            onClick={async () => {
              const motivo = await pedirTexto("Motivo para reversar todas las guias (se borran sus recepciones y la orden vuelve a Enviada):");
              if (motivo) ejecutar(() => reversarRecepcionesOC(oc.id, motivo));
            }}
          >
            Reversar todas las guias
          </button>
        )}
        {/* El Administrador anula en cualquier estado y con todo lo que salio de la orden;
            el resto, solo mientras no tiene recepciones ni pagos. */}
        {esAdmin && oc.estado !== "Anulada" && (
          <button
            className={botonGris}
            disabled={pendiente}
            onClick={async () => {
              const motivo = await pedirTexto(
                "Motivo de la anulacion. Se anula la orden y se eliminan sus egresos pendientes y recepciones; si salio de una solicitud, esta queda adjudicada y sin orden. Los pagos hechos hay que reversarlos antes en Egresos."
              );
              if (motivo) ejecutar(() => anularCascadaOC(oc.id, motivo));
            }}
          >
            Anular
          </button>
        )}
        {anulable && puedeCrear && !esAdmin && (
          <button
            className={botonGris}
            disabled={pendiente}
            onClick={async () => await confirmar("Anular la orden?") && ejecutar(() => anularOC(oc.id))}
          >
            Anular
          </button>
        )}
        {borrador && (esAdmin || puedeCrear) && (
          <button
            className="text-red-700 text-xs underline px-2"
            disabled={pendiente}
            onClick={async () =>
              await confirmar("Eliminar el borrador?") && ejecutar(() => borrarOC(oc.id), () => router.push("/compras"))
            }
          >
            Eliminar borrador
          </button>
        )}
        <a href={`/compras/${oc.id}/pdf`} className={`${botonGris} inline-block`}>
          Ver / imprimir
        </a>
      </div>

      {/* datos */}
      <div className="bg-white border border-gray-200 rounded p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
        <label className="text-xs">
          <span className="block font-semibold mb-1">Partida</span>
          <select className={input} disabled={!(editando && borrador)} value={cab.id_partida} onChange={(e) => setCab({ ...cab, id_partida: e.target.value })}>
            <option value="">-- sin partida --</option>
            {partidas.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">Fecha de entrega en destino</span>
          <input type="date" className={input} disabled={!(editando && editaCab)} value={cab.fecha_entrega} onChange={(e) => setCab({ ...cab, fecha_entrega: e.target.value })} />
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">Entrega</span>
          <select className={input} disabled={!(editando && editaCab)} value={cab.modalidad_entrega} onChange={(e) => setCab({ ...cab, modalidad_entrega: e.target.value as "Despacho" | "Retiro", direccion_entrega: e.target.value === "Retiro" ? "" : cab.direccion_entrega })}>
            <option value="Despacho">Despacho a la bodega de Centro Panel</option>
            <option value="Retiro">Retiro en el proveedor</option>
          </select>
        </label>
        <label className="text-xs md:col-span-2">
          <span className="block font-semibold mb-1">Direccion de destino</span>
          <input className={input} disabled={!(editando && editaCab) || cab.modalidad_entrega === "Retiro"} value={cab.direccion_entrega} onChange={(e) => setCab({ ...cab, direccion_entrega: e.target.value })} maxLength={300} placeholder={cab.modalidad_entrega === "Retiro" ? "Retira Centro Panel en el proveedor" : "Si queda vacia, la bodega de Centro Panel"} />
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">Contacto en destino</span>
          <input className={input} disabled={!(editando && editaCab)} value={cab.contacto_entrega} onChange={(e) => setCab({ ...cab, contacto_entrega: e.target.value })} maxLength={120} />
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">Telefono del contacto</span>
          <input className={input} disabled={!(editando && editaCab)} value={cab.telefono_entrega} onChange={(e) => setCab({ ...cab, telefono_entrega: e.target.value })} maxLength={40} />
        </label>
        <label className="text-xs md:col-span-2">
          <span className="block font-semibold mb-1">Correo del contacto</span>
          <input type="email" className={input} disabled={!(editando && editaCab)} value={cab.email_entrega} onChange={(e) => setCab({ ...cab, email_entrega: e.target.value })} maxLength={120} />
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">Descuento</span>
          <select className={input} disabled={!(editando && borrador)} value={cab.descuento_tipo} onChange={(e) => setCab({ ...cab, descuento_tipo: e.target.value as "pct" | "monto" })}>
            <option value="pct">En porcentaje (%)</option>
            <option value="monto">Monto fijo</option>
          </select>
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">{cab.descuento_tipo === "pct" ? "Descuento (%)" : "Descuento (monto)"}</span>
          <input className={input} inputMode="decimal" disabled={!(editando && borrador)} value={cab.descuento_valor} onChange={(e) => setCab({ ...cab, descuento_valor: e.target.value })} />
        </label>
        <label className="text-xs md:col-span-2">
          <span className="block font-semibold mb-1">Condiciones de pago</span>
          <input className={input} disabled={!(editando && borrador)} value={cab.condiciones_pago} onChange={(e) => setCab({ ...cab, condiciones_pago: e.target.value })} />
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">Pago anticipado (%)</span>
          <input className={input} inputMode="decimal" disabled={!(editando && borrador)} value={cab.anticipo_pct} onChange={(e) => setCab({ ...cab, anticipo_pct: e.target.value })} placeholder="0" title="Al aprobar la orden, este porcentaje sale a pagar sin esperar la factura ni la recepcion" />
        </label>
        <label className="text-xs">
          <span className="block font-semibold mb-1">Anticipo en monto</span>
          <input className={input} inputMode="decimal" disabled={!(editando && borrador)} value={cab.anticipo_monto} onChange={(e) => setCab({ ...cab, anticipo_monto: e.target.value, anticipo_pct: e.target.value ? "" : cab.anticipo_pct })} placeholder="0" title="Monto fijo que sale a pagar al aprobar la orden. Reemplaza al porcentaje" />
        </label>
        <label className="text-xs md:col-span-4">
          <span className="block font-semibold mb-1">Notas para el proveedor</span>
          <textarea className={input} rows={2} disabled={!(editando && editaCab)} value={cab.notas} onChange={(e) => setCab({ ...cab, notas: e.target.value })} />
        </label>
        {editando && emitida && (
          <div className="md:col-span-4 flex flex-wrap items-center gap-3">
            <button className={boton} disabled={pendiente} onClick={() => ejecutar(() => actualizarCabeceraOC(oc.id, { fecha_entrega: cab.fecha_entrega, direccion_entrega: cab.direccion_entrega, notas: cab.notas, contacto_entrega: cab.contacto_entrega, telefono_entrega: cab.telefono_entrega, email_entrega: cab.email_entrega, modalidad_entrega: cab.modalidad_entrega }), () => setEditando(false))}>
              Grabar entrega, direccion, contacto y notas
            </button>
            <span className="text-gray-500 text-xs">
              {oc.estado === "Enviada" ? "La orden ya se envio: si cambia algo, vuelva a enviarla al proveedor." : "Las condiciones de pago y la partida solo cambian en borrador."}
            </span>
          </div>
        )}
        {editando && borrador && (
          <div className="md:col-span-4">
            <button
              className={boton}
              disabled={pendiente}
              onClick={() =>
                ejecutar(() =>
                  guardarCabeceraOC(oc.id, { ...cab, id_partida: cab.id_partida ? Number(cab.id_partida) : null, descuento_valor: num(cab.descuento_valor), anticipo_pct: num(cab.anticipo_pct), anticipo_monto: num(cab.anticipo_monto) }),
                  () => setEditando(false)
                )
              }
            >
              Grabar datos
            </button>
          </div>
        )}
      </div>

      {/* lineas */}
      <div className="bg-white border border-gray-200 rounded">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-verde text-white">
              <tr>
                <th scope="col" className="text-left px-3 py-2">SKU</th>
                <th scope="col" className="text-left px-3 py-2">Descripcion</th>
                <th scope="col" className="text-right px-3 py-2">Unidades</th>
                <th scope="col" className="text-right px-3 py-2">Costo unit.</th>
                <th scope="col" className="text-right px-3 py-2">Subtotal</th>
                <th scope="col" className="text-right px-3 py-2">Recibido</th>
                {recibible && <th scope="col" className="text-right px-3 py-2">Recibir ahora</th>}
                {borrador && <th scope="col" className="px-3" />}
              </tr>
            </thead>
            <tbody>
              {lineas.map((l) => (
                <tr key={l.id} className="border-t border-gray-100">
                  <td className="px-3 py-2 font-mono text-xs text-gray-600 whitespace-nowrap">{l.sku ?? ""}</td>
                  <td className="px-3 py-2">
                    {l.descripcion}
                    {l.esCargo && <span className="block text-xs text-gray-500">Cargo adicional</span>}
                    {l.sinMaestra && (
                      <span className="block text-xs text-amber-700">
                        No esta en la maestra del proveedor.
                        {puedeCrear && (
                          <button className="ml-1.5 underline disabled:opacity-40" disabled={pendiente} onClick={() => ejecutar(() => asignarMaestraOC(oc.id, [l.id]))}>
                            Agregar a su maestra
                          </button>
                        )}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">{fmtUnid(l.unidades)}</td>
                  <td className="px-3 py-2 text-right">{dinero(l.costo_unitario, m)}</td>
                  <td className="px-3 py-2 text-right">{dinero(l.unidades * l.costo_unitario, m)}</td>
                  <td className="px-3 py-2 text-right">{fmtUnid(l.recibido)}</td>
                  {recibible && (
                    <td className="px-3 py-2 text-right">
                      {l.esCargo ? (
                        ""
                      ) : l.recibido < l.unidades ? (
                        <input aria-label={fmtUnid(l.unidades - l.recibido)}
                          className={`${input} w-20 text-right`}
                          inputMode="decimal"
                          placeholder={fmtUnid(l.unidades - l.recibido)}
                          value={rec[l.id] ?? ""}
                          onChange={(e) => setRec({ ...rec, [l.id]: e.target.value })}
                        />
                      ) : (
                        "completa"
                      )}
                    </td>
                  )}
                  {borrador && (
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button
                        className="text-verde hover:underline mr-3"
                        onClick={() =>
                          setNl({ id: l.id, descripcion: l.descripcion, unidades: String(l.unidades), costo: String(l.costo_unitario) })
                        }
                      >
                        Editar
                      </button>
                      <button className="text-red-700 hover:underline" onClick={() => ejecutar(() => borrarLineaOC(oc.id, l.id))}>
                        Borrar
                      </button>
                    </td>
                  )}
                </tr>
              ))}
              {lineas.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-3 py-6 text-center text-gray-500">
                    Sin lineas.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot className="bg-gray-50">
              {[
                { r: "Subtotal", v: dinero(oc.subtotal, m) },
                { r: rotuloDescuento({ tipo: oc.descuento_tipo, valor: oc.descuento_valor }), v: oc.descuento_monto > 0 ? `- ${dinero(oc.descuento_monto, m)}` : dinero(0, m) },
                { r: "Subtotal despues del descuento", v: dinero(oc.subtotal_neto, m) },
                { r: `${oc.impuesto} ${porcentajeImpuesto(oc.iva_pct)}`, v: dinero(oc.iva_monto, m) },
              ].map((f, i) => (
                <tr key={f.r} className={i === 0 ? "border-t border-gray-200" : ""}>
                  <td colSpan={4} className="px-3 py-1 text-right">{f.r}</td>
                  <td className="px-3 py-1 text-right tabular-nums">{f.v}</td>
                  <td colSpan={1 + (recibible ? 1 : 0) + (borrador ? 1 : 0)} />
                </tr>
              ))}
              <tr className="border-t-2 border-gray-300 font-bold">
                <td colSpan={4} className="px-3 py-2 text-right">TOTAL A PAGAR</td>
                <td className="px-3 py-2 text-right tabular-nums">{dinero(oc.total, m)}</td>
                <td colSpan={1 + (recibible ? 1 : 0) + (borrador ? 1 : 0)} />
              </tr>
            </tfoot>
          </table>
        </div>
        {borrador && (
          <div className="border-t border-gray-200 p-3 grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
            <div className="text-xs md:col-span-2 relative">
              <label htmlFor="oc-linea-desc" className="block font-semibold mb-1">{nl.id ? "Editar linea" : "Nueva linea"}</label>
              {nl.id ? (
                <input id="oc-linea-desc" className={input} value={nl.descripcion} onChange={(e) => setNl({ ...nl, descripcion: e.target.value })} />
              ) : sel ? (
                <div className="flex items-center gap-2 border border-gray-300 rounded px-2 py-1 bg-gray-50">
                  <span className="flex-1 truncate">
                    {sel.sku && <span className="text-gray-500 mr-1">{sel.sku}</span>}
                    {sel.descripcion}
                  </span>
                  <button type="button" className="text-gray-500 hover:text-red-700" onClick={limpiarLinea} aria-label="Quitar item elegido">
                    &times;
                  </button>
                </div>
              ) : (
                <>
                  <input
                    id="oc-linea-desc"
                    className={input}
                    value={busca || nl.descripcion}
                    placeholder="Buscar materia prima o producto por nombre o SKU, o escribir texto libre"
                    autoComplete="off"
                    onChange={(e) => {
                      setBusca(e.target.value);
                      setNl({ ...nl, descripcion: e.target.value });
                    }}
                  />
                  {busca.trim().length >= 2 && (
                    <ul className="absolute z-30 left-0 right-0 bottom-full mb-1 max-h-60 overflow-auto bg-white border border-gray-300 rounded shadow-lg">
                      {encontrados.map((it) => (
                        <li key={`${it.tipo}-${it.id}`}>
                          <button type="button" className="w-full text-left px-2 py-1.5 hover:bg-crema" onClick={() => elegir(it, it.costo > 0 ? it.costo : it.costo_ref)}>
                            {it.sku && <span className="text-gray-500 mr-1">{it.sku}</span>}
                            {it.descripcion}
                            {it.unidad && <span className="text-gray-500"> · {it.unidad}</span>}
                            {it.tipo === "producto" && <span className="text-gray-500"> · producto</span>}
                            {it.en_maestra ? (
                              <span className="ml-1 text-verde font-semibold">· {it.costo > 0 ? dinero(it.costo, m) : "en su maestra, sin costo"}</span>
                            ) : (
                              <span className="ml-1 text-amber-700">
                                · {it.costo_ref > 0 ? `costo maestra ${dinero(it.costo_ref, m)}, ` : ""}no esta en la maestra del proveedor
                              </span>
                            )}
                          </button>
                        </li>
                      ))}
                      {puedeCrear && (
                        <li>
                          <button type="button" className="w-full text-left px-2 py-1.5 text-dorado-osc font-semibold hover:bg-crema border-t border-gray-200" onClick={() => setCreando(true)}>
                            No esta? Crear la materia prima &laquo;{busca.trim()}&raquo;
                          </button>
                        </li>
                      )}
                    </ul>
                  )}
                </>
              )}
            </div>
            <label className="text-xs">
              <span className="block font-semibold mb-1">Unidades</span>
              <input className={input} inputMode="decimal" value={nl.unidades} onChange={(e) => setNl({ ...nl, unidades: e.target.value })} />
            </label>
            <label className="text-xs">
              <span className="block font-semibold mb-1">Costo unitario</span>
              <input className={input} inputMode="decimal" value={nl.costo} onChange={(e) => setNl({ ...nl, costo: e.target.value })} />
            </label>
            <button
              className={boton}
              disabled={pendiente}
              onClick={() =>
                ejecutar(
                  () =>
                    sel && !nl.id
                      ? agregarItemOC(oc.id, { tipo: sel.tipo, id: sel.id }, { unidades: num(nl.unidades), costo_unitario: nl.costo.trim() === "" ? null : num(nl.costo) })
                      : guardarLineaOC(oc.id, nl.id || null, { descripcion: nl.descripcion, unidades: num(nl.unidades), costo_unitario: num(nl.costo) }),
                  limpiarLinea
                )
              }
            >
              {nl.id ? "Actualizar linea" : "Agregar linea"}
            </button>
          </div>
        )}
      </div>

      {recibible && puedeCrear && (
        <div className="bg-white border border-gray-200 rounded p-3 flex flex-wrap items-end gap-3">
          <label className="text-xs">
            <span className="block font-semibold mb-1">Guia de despacho</span>
            <input className={input} value={guia} onChange={(e) => setGuia(e.target.value)} />
          </label>
          <label className="text-xs">
            <span className="block font-semibold mb-1">Fecha</span>
            <input type="date" className={input} max={hoyLocal()} value={fechaGuia} onChange={(e) => setFechaGuia(e.target.value)} />
          </label>
          <label className="text-xs">
            <span className="block font-semibold mb-1">Notas</span>
            <input className={input} value={notasGuia} onChange={(e) => setNotasGuia(e.target.value)} />
          </label>
          <button
            className={boton}
            disabled={pendiente}
            onClick={() => {
              const l = Object.entries(rec)
                .map(([id, c]) => ({ id_detalle: Number(id), cantidad: num(c) }))
                .filter((x) => x.cantidad > 0);
              if (l.length === 0) return setError("Anote las cantidades recibidas.");
              ejecutar(() => recibirOC(oc.id, l, guia, fechaGuia, notasGuia), () => { setRec({}); setGuia(""); setNotasGuia(""); setFechaGuia(hoyLocal()); });
            }}
          >
            Registrar recepcion
          </button>
        </div>
      )}

      {guias.length > 0 && (
        <div className="bg-white border border-gray-200 rounded p-3 text-xs space-y-2">
          <div className="font-semibold">Guias y recepciones</div>
          {guias.map((g) => {
            const enFactura = facturas.find((f) => f.id === g.id_factura);
            return (
              <div key={g.id} className="border border-gray-200 rounded p-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold">
                    Guia {g.numero ?? "sin numero"} · {fmtFecha(g.fecha)}
                    {enFactura ? ` · en factura ${enFactura.numero}` : ""}
                  </span>
                  {esAdmin && (
                    <button
                      className="ml-auto text-red-700 underline disabled:opacity-40 disabled:no-underline"
                      disabled={pendiente || Boolean(enFactura)}
                      title={enFactura ? `Reverse primero la factura ${enFactura.numero}` : undefined}
                      onClick={async () => {
                        const motivo = await pedirTexto(`Motivo para reversar la guia ${g.numero ?? "sin numero"} (se borran sus recepciones):`);
                        if (motivo) ejecutar(() => reversarGuiaOC(oc.id, g.id, motivo));
                      }}
                    >
                      Reversar guia
                    </button>
                  )}
                </div>
                {g.notas && <div className="text-gray-600">{g.notas}</div>}
                {g.lineas.map((l, i) => (
                  <div key={i}>
                    {fmtUnid(l.cantidad)} de {l.descripcion}
                  </div>
                ))}
              </div>
            );
          })}
        </div>
      )}

      {(facturas.length > 0 || (facturable && puedeCrear)) && (
        <div className="bg-white border border-gray-200 rounded p-3 text-xs space-y-2">
          <div className="font-semibold">
            Facturas del proveedor · Facturado {dinero(facturado, m)} de {dinero(oc.total, m)} ({pctFact}%)
            {cerrada && <span className="ml-2 px-1.5 py-0.5 rounded bg-gray-200 text-gray-700 font-semibold">Cerrada</span>}
          </div>
          {facturas.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead>
                  <tr className="text-gray-500">
                    <th scope="col" className="pr-2">Numero</th>
                    <th scope="col" className="pr-2">Fecha</th>
                    <th scope="col" className="pr-2 text-right">Neto</th>
                    <th scope="col" className="pr-2 text-right">{oc.impuesto}</th>
                    <th scope="col" className="pr-2 text-right">Total</th>
                    <th scope="col" className="pr-2">Guias</th>
                    <th scope="col" className="pr-2 text-right">Pagado</th>
                    <th scope="col" className="pr-2 text-right">Pendiente</th>
                    <th scope="col" className="pr-2 text-right">Saldo</th>
                    <th scope="col" />
                  </tr>
                </thead>
                <tbody>
                  {facturas.map((f) => {
                    const pend = pagos.filter((p) => p.id_oc_factura === f.id && !p.fecha && p.estado_pago !== "Pagado").reduce((a, p) => a + p.monto, 0);
                    return (
                      <tr key={f.id} className="border-t border-gray-100">
                        <td className="pr-2 font-semibold">
                          {f.numero}
                          {f.cierra_oc ? " (cierra)" : ""}
                        </td>
                        <td className="pr-2">{fmtFecha(f.fecha)}</td>
                        <td className="pr-2 text-right">{dinero(f.neto, m)}</td>
                        <td className="pr-2 text-right">{dinero(f.iva, m)}</td>
                        <td className="pr-2 text-right">{dinero(f.total, m)}</td>
                        <td className="pr-2">{guias.filter((g) => g.id_factura === f.id).map((g) => g.numero ?? "s/n").join(", ") || "-"}</td>
                        <td className="pr-2 text-right">{dinero(pagadoDe(f.id), m)}</td>
                        <td className="pr-2 text-right">{dinero(pend, m)}</td>
                        <td className="pr-2 text-right">{dinero(saldoDe(f), m)}</td>
                        <td className="text-right">
                          {esAdmin && (
                            <button
                              className="text-red-700 underline disabled:opacity-40"
                              disabled={pendiente}
                              onClick={async () => {
                                const motivo = await pedirTexto(`Motivo para reversar la factura ${f.numero} (se borra la factura y su egreso pendiente; los pagos hechos hay que reversarlos antes):`);
                                if (motivo) ejecutar(() => reversarFacturaDocOC(oc.id, f.id, motivo));
                              }}
                            >
                              Reversar
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {facturable && puedeCrear && (
            <div className="border-t border-gray-200 pt-2 space-y-2">
              <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
                <label className="text-xs">
                  <span className="block font-semibold mb-1">Numero *</span>
                  <input className={input} value={fac.numero} onChange={(e) => setFac({ ...fac, numero: e.target.value })} />
                </label>
                <label className="text-xs">
                  <span className="block font-semibold mb-1">Fecha</span>
                  <input type="date" className={input} value={fac.fecha} onChange={(e) => setFac({ ...fac, fecha: e.target.value })} />
                </label>
                <label className="text-xs">
                  <span className="block font-semibold mb-1">Total</span>
                  <input className={input} inputMode="decimal" value={fac.total !== "" ? fac.total : String(totalSugerido)} onChange={(e) => setFac({ ...fac, total: e.target.value, neto: "", iva: "" })} />
                </label>
                <label className="text-xs">
                  <span className="block font-semibold mb-1">Neto</span>
                  <input className={input} inputMode="decimal" value={fac.neto !== "" ? fac.neto : String(facNetoCalc)} onChange={(e) => setFac({ ...fac, neto: e.target.value, iva: "" })} />
                </label>
                <label className="text-xs">
                  <span className="block font-semibold mb-1">{oc.impuesto}</span>
                  <input className={input} inputMode="decimal" value={fac.iva !== "" ? fac.iva : String(facIva)} onChange={(e) => setFac({ ...fac, iva: e.target.value })} />
                </label>
              </div>
              {guiasLibres.length > 0 && (
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold">Guias que cubre:</span>
                  {guiasLibres.map((g) => (
                    <label key={g.id} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={selIds.includes(g.id)}
                        onChange={(e) => {
                          setGuiasSel(e.target.checked ? [...selIds, g.id] : selIds.filter((x) => x !== g.id));
                          setFac((f) => ({ ...f, total: "", neto: "", iva: "" }));
                        }}
                      />
                      {g.numero ?? "sin numero"} ({fmtFecha(g.fecha)})
                    </label>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={fac.cierra} onChange={(e) => setFac({ ...fac, cierra: e.target.checked })} />
                  Ultima factura: cierra la orden
                </label>
                <button
                  className={boton}
                  disabled={pendiente}
                  onClick={() =>
                    ejecutar(
                      () =>
                        facturarOC(oc.id, {
                          numero: fac.numero,
                          fecha: fac.fecha,
                          total: facTotal,
                          neto: fac.neto !== "" ? facNeto : null,
                          iva: fac.iva !== "" ? facIva : null,
                          cierra: fac.cierra,
                          guias: selIds,
                        }),
                      () => {
                        setFac({ numero: "", fecha: hoyLocal(), total: "", neto: "", iva: "", cierra: false });
                        setGuiasSel(null);
                      }
                    )
                  }
                >
                  Registrar factura
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {pagable && (
        <div className="bg-white border border-gray-200 rounded p-3 space-y-2">
          <div className="text-xs font-semibold">Pagos</div>
          {[...facturas.map((f) => ({ id: f.id as number | null, titulo: `Factura ${f.numero}` })), { id: null as number | null, titulo: "Anticipo / a cuenta" }]
            .map((gr) => ({ ...gr, items: pagos.filter((p) => p.id_oc_factura === gr.id) }))
            .filter((gr) => gr.items.length > 0)
            .map((gr) => (
              <div key={gr.id ?? "cuenta"} className="space-y-1">
                <div className="text-xs font-semibold text-gray-600">{gr.titulo}</div>
                {gr.items.map((p) => {
                  const pagado = Boolean(p.fecha) || p.estado_pago === "Pagado";
                  return (
                    <div key={p.id_mov} className="text-xs flex flex-wrap items-center gap-2">
                      <span>
                        {dinero(p.monto, m)} · {pagado ? `pagado el ${p.fecha ? fmtFecha(p.fecha) : ""}` : "solicitado, pendiente de pago"}
                        {p.documento ? ` · ${p.documento}` : ""}
                      </span>
                      {pagado && esAdministrador && (
                        <button
                          className="text-red-700 underline disabled:opacity-40"
                          disabled={pendiente}
                          onClick={async () => {
                            const motivo = await pedirTexto("Motivo para reversar el pago (vuelve a pendiente; no puede estar conciliado con el banco):");
                            if (motivo) ejecutar(() => reversarPagoOC(oc.id, p.id_mov, motivo));
                          }}
                        >
                          Reversar pago
                        </button>
                      )}
                      {!pagado && puedePagar && (
                        <button
                          className="text-red-700 underline disabled:opacity-40"
                          disabled={pendiente}
                          onClick={async () => {
                            if (await confirmar(`Anular la solicitud de pago por ${dinero(p.monto, m)}? Se borra de Egresos.`)) ejecutar(() => anularPagoOC(oc.id, p.id_mov));
                          }}
                        >
                          Anular pago
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          {facturasConSaldo.length > 0 || facturas.length === 0 ? (
            <label className="text-xs block max-w-xs">
              <span className="block font-semibold mb-1">Factura</span>
              <select
                className={input}
                value={facSel}
                onChange={(e) => {
                  setPago({ ...pago, factura: Number(e.target.value), monto: "" });
                  setPagoHabilitado(false);
                }}
              >
                {facturasConSaldo.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.numero} (saldo {dinero(saldoDe(f), m)})
                  </option>
                ))}
                <option value={0}>Sin factura (a cuenta)</option>
              </select>
            </label>
          ) : null}
          {pendienteDeFactura && !pagoHabilitado ? (
            <div className="flex flex-wrap items-center gap-3 bg-crema border border-gray-200 rounded px-3 py-2">
              <span className="text-xs text-gray-700">
                Ya hay un pago solicitado {facPago ? `para la factura ${facPago.numero}` : "a cuenta"}. Para pedir otro, habilite la solicitud.
              </span>
              <button className={boton} disabled={pendiente} onClick={() => setPagoHabilitado(true)}>
                Habilitar nueva solicitud de pago
              </button>
            </div>
          ) : (
            <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-2 items-end">
            <label className="text-xs">
              <span className="block font-semibold mb-1">Monto</span>
              <input className={input} inputMode="decimal" value={pagoMonto} onChange={(e) => setPago({ ...pago, monto: e.target.value })} />
            </label>
            <label className="text-xs">
              <span className="block font-semibold mb-1">Cuenta</span>
              <select className={input} value={pago.cuenta} onChange={(e) => setPago({ ...pago, cuenta: e.target.value })}>
                <option value="">--</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.alias}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              <span className="block font-semibold mb-1">Categoria</span>
              <select className={input} value={pago.categoria} onChange={(e) => setPago({ ...pago, categoria: e.target.value })}>
                <option value="">--</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              <span className="block font-semibold mb-1">Documento</span>
              <input className={input} value={pago.documento} onChange={(e) => setPago({ ...pago, documento: e.target.value })} />
            </label>
            <button
              className={boton}
              disabled={pendiente}
              onClick={() =>
                ejecutar(async () => {
                  const r = await solicitarPagoOC(oc.id, {
                    monto: num(pagoMonto),
                    id_cuenta: Number(pago.cuenta),
                    id_categoria: Number(pago.categoria),
                    documento: pago.documento,
                    habilitado: pagoHabilitado,
                    id_oc_factura: facSel || null,
                  });
                  if (!("error" in r && r.error)) {
                    setPagoHabilitado(false);
                    setPago((p) => ({ ...p, monto: "" }));
                  }
                  return r;
                })
              }
            >
              Solicitar pago
            </button>
          </div>
            </>
          )}
          <div className="border-t border-gray-200 pt-2 space-y-2">
            <div className="text-xs font-semibold">Anticipo manual (solo Administrador y finanzas)</div>
            <div className="text-xs text-gray-600">
              Anticipado {dinero(pagos.filter((p) => p.anticipo_oc).reduce((a, p) => a + Number(p.monto), 0), m)} de {dinero(oc.total, m)}
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <label className="text-xs">
                <span className="block font-semibold mb-1">Monto del anticipo</span>
                <input className={input} inputMode="decimal" value={ant.monto} onChange={(e) => setAnt({ ...ant, monto: e.target.value })} />
              </label>
              <label className="text-xs grow">
                <span className="block font-semibold mb-1">Motivo (obligatorio)</span>
                <input className={input} value={ant.motivo} onChange={(e) => setAnt({ ...ant, motivo: e.target.value })} />
              </label>
              <button
                className={`${boton} min-h-[44px]`}
                disabled={pendiente}
                onClick={() =>
                  ejecutar(async () => {
                    const r = await solicitarAnticipoOC(oc.id, num(ant.monto), ant.motivo);
                    if (!("error" in r && r.error)) setAnt({ monto: "", motivo: "" });
                    return r;
                  })
                }
              >
                Solicitar anticipo
              </button>
            </div>
          </div>
          <div className="text-xs text-gray-500">
            La solicitud queda pendiente en Egresos; sale cuando quien tiene permiso de pago la paga.
          </div>
        </div>
      )}
      {creando && (
        <VentanaNuevaMateria
          idPais={oc.id_pais}
          nombreInicial={busca.trim()}
          destino="esta orden"
          alCrear={(it) => {
            setCreando(false);
            elegir(it);
          }}
          alCerrar={() => setCreando(false)}
        />
      )}
    </div>
  );
}
