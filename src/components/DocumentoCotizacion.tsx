import {
  ROTULO_DESCUENTO_1,
  ROTULO_DESCUENTO_2,
  ROTULO_DESCUENTO_3,
} from "@/lib/descuentos";
import {
  importe,
  porcentaje,
  unidades as fmtUnid,
  fecha as fmtFecha,
  sumarDias,
  textoMedidas,
} from "@/lib/formato";
import { pTxt, pNum, type Parametros } from "@/lib/parametros";
import { LOGO_PDF } from "@/lib/logo";
import { Fragment } from "react";
import HojasImprimibles, { NumeroPagina } from "@/components/HojasImprimibles";

// La cotizacion impresa, replica de rptCotizacion. Vive en un componente propio
// porque la usan dos rutas: /cotizaciones/[id]/pdf (interna, con sesion) y
// /c/[token] (publica, la que recibe el cliente). Tenerla dos veces garantizaba
// que tarde o temprano se separaran.

export interface PersonaDoc {
  nombre?: string | null;
  razon_social?: string | null;
  rut?: string | null;
  contacto?: string | null;
  cargo?: string | null;
  email?: string | null;
  telefono?: string | null;
}

export interface ItemDoc {
  // Titulo o separador de seccion que se imprime sobre la linea.
  titulo?: string | null;
  // Codigo del producto tal como estaba al emitir, no el actual: el documento
  // es una foto.
  sku?: string | null;
  descripcion: string | null;
  unidades: number;
  // Precio neto de la linea; si tiene descuento, precio_lista y descuento_pct lo explican.
  valor_unitario: number;
  precio_lista?: number | null;
  descuento_pct?: number;
  // Medidas maximas del panel (solo paneles).
  largo_max?: number | null;
  ancho_max?: number | null;
}

// Estado de pago de un pedido: lo que se debe, lo abonado y lo que falta.
export interface PagoDoc {
  estado: "Pagado" | "Pago parcial" | "Pendiente de pago";
  total: number;
  abonado: number;
  saldo: number;
}

// El pedido se imprime con el mismo documento que la cotizacion: num_cotizacion
// lleva su folio, y `pedido` y `pago` ajustan los textos y agregan el estado de pago.
export interface CotizacionDoc {
  pedido?: boolean;
  pago?: PagoDoc | null;
  // CLP o PEN: los importes salen con los decimales y el simbolo de la suya.
  moneda?: string;
  num_cotizacion: string | null;
  fecha: string;
  validez_dias: number;
  tiempo_entrega: string | null;
  // Comentario que distingue la cotizacion: va en verde sobre el detalle.
  distintivo?: string | null;
  direccion_despacho: string | null;
  cliente: PersonaDoc | null;
  vendedor: PersonaDoc | null;
  forma_pago: string | null;
  medio_pago: string | null;
  // Comision del medio de pago: no se descuenta, se recarga sobre el total.
  comision_pct: number;
  total_a_pagar: number;
  items: ItemDoc[];
  subtotal: number;
  descuento: number;
  descuento2: number;
  descuento3: number;
  total_neto: number;
  iva: number;
  total: number;
}

export default function DocumentoCotizacion({
  d,
  p,
}: {
  d: CotizacionDoc;
  p: Parametros;
}) {
  const vence = sumarDias(d.fecha.slice(0, 10), d.validez_dias ?? 7);
  const hayDesc = d.items.some(
    (it) => Number(it.descuento_pct ?? 0) > 0 && it.precio_lista != null,
  );

  // Cada parte va por separado: al imprimir se reparten en hojas y la cabecera se
  // repite en todas.
  const cabecera = (
    <>
      {/* ---- cabecera: logo y marca a la izquierda, folio en el bloque verde ---- */}
      <div className="flex justify-between items-start gap-6 mb-5">
        <div className="flex items-start gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={LOGO_PDF}
            alt="Centro Panel"
            className="h-[92px] w-auto shrink-0"
          />
          <div>
            <div className="text-xl font-bold text-verde leading-tight">
              {pTxt(p, "EmpresaMarca")}
            </div>
            <div className="text-[11px] text-gray-600">
              {pTxt(p, "EmpresaGiro")}
            </div>
            <div className="text-[11px] text-gray-600">
              {pTxt(p, "EmpresaDireccion")}
            </div>
          </div>
        </div>
        <div className="bg-verde text-white px-4 py-2.5 text-right min-w-[260px]">
          {d.pedido && (
            <div className="text-[11px] font-bold text-dorado">PEDIDO</div>
          )}
          <div className="text-xl font-bold leading-tight">
            {d.num_cotizacion}
            <NumeroPagina />
          </div>
          <div className="text-[11px] text-dorado">
            {pTxt(p, "EmpresaNombre")} &nbsp;{" "}
            {pTxt(p, "EtiquetaIdTributario", "RUT")} {pTxt(p, "EmpresaRUT")}
          </div>
          <div className="text-[11px]">
            {d.pedido ? (
              <>Fecha {fmtFecha(d.fecha)}</>
            ) : (
              <>
                Emitida {fmtFecha(d.fecha)} &nbsp; Vence {fmtFecha(vence)}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );

  const datos = (
    <>
      {/* ---- cliente / ejecutivo: un campo por linea, rotulo y valor ---- */}
      <div className="grid grid-cols-2 gap-6 mb-5">
        <div>
          <div className="bg-crema text-dorado-osc text-[11px] font-bold px-2 py-1 mb-1">
            CLIENTE
          </div>
          <Campo rotulo="Razon social" valor={d.cliente?.razon_social} />
          <Campo
            rotulo={pTxt(p, "EtiquetaIdTributario", "RUT")}
            valor={d.cliente?.rut}
          />
          <Campo rotulo="Contacto" valor={d.cliente?.contacto} />
          <Campo rotulo="Correo" valor={d.cliente?.email} />
          <Campo rotulo="Telefono" valor={d.cliente?.telefono} />
        </div>
        <div>
          <div className="bg-crema text-dorado-osc text-[11px] font-bold px-2 py-1 mb-1">
            EJECUTIVO
          </div>
          <Campo rotulo="Nombre" valor={d.vendedor?.nombre} />
          <Campo rotulo="Cargo" valor={d.vendedor?.cargo} />
          <Campo rotulo="Correo" valor={d.vendedor?.email} />
          <Campo rotulo="Telefono" valor={d.vendedor?.telefono} />
        </div>
      </div>

      {d.distintivo && (
        <div className="text-verde text-[15px] font-bold mb-1">
          {d.distintivo}
        </div>
      )}
    </>
  );

  const encabezado = (
    <tr className="bg-verde text-white text-[11px]">
      <th className="text-left px-2 py-1.5 w-[4.5rem]">SKU</th>
      <th className="text-left px-2 py-1.5">DESCRIPCION</th>
      <th className="text-right px-2 py-1.5 w-16 whitespace-nowrap">UNID.</th>
      {hayDesc && (
        <>
          <th className="text-right px-2 py-1.5 w-[4.5rem] whitespace-nowrap">
            P. LISTA
          </th>
          <th className="text-right px-2 py-1.5 w-14 whitespace-nowrap">
            DESC. %
          </th>
        </>
      )}
      <th className="text-right px-2 py-1.5 w-[4.5rem] whitespace-nowrap">
        V. UNITARIO
      </th>
      {/* El unico rotulo que no cabe en una linea; se parte en dos en el
                encabezado antes que robarle ancho a la descripcion. */}
      <th className="text-right px-2 py-1.5 w-[5.5rem]">SUBTOTAL NETO</th>
    </tr>
  );

  // Con descuento en alguna linea: P. LISTA, DESC. % y V. UNITARIO final;
  // sin descuentos queda solo el V. UNITARIO.
  // Cada fila es un solo <tr> (asi las mide HojasImprimibles); el titulo de una linea es una fila propia.
  const filas = d.items.flatMap((it, i) => {
    const linea = (
    <tr key={i} className={i % 2 ? "bg-gray-50" : ""}>
      <td className="px-2 py-1 text-gray-500 whitespace-nowrap">
        {it.sku ?? ""}
      </td>
      <td className="px-2 py-1">
        {it.descripcion}
        {textoMedidas(it.largo_max, it.ancho_max) && (
          <span className="block text-[10px] leading-tight text-gray-500">
            {textoMedidas(it.largo_max, it.ancho_max)}
          </span>
        )}
      </td>
      <td className="px-2 py-1 text-right whitespace-nowrap">
        {fmtUnid(it.unidades)}
      </td>
      {hayDesc && (
        <>
          <td className="px-2 py-1 text-right whitespace-nowrap">
            {importe(it.precio_lista ?? it.valor_unitario, d.moneda)}
          </td>
          <td className="px-2 py-1 text-right whitespace-nowrap">
            {Number(it.descuento_pct ?? 0) > 0
              ? `${porcentaje(Number(it.descuento_pct))} %`
              : ""}
          </td>
        </>
      )}
      <td className="px-2 py-1 text-right whitespace-nowrap">
        {importe(it.valor_unitario, d.moneda)}
      </td>
      <td className="px-2 py-1 text-right whitespace-nowrap">
        {importe(Number(it.unidades) * Number(it.valor_unitario), d.moneda)}
      </td>
    </tr>
    );
    if (!it.titulo) return [linea];
    return [
      <tr key={`t${i}`} data-titulo="">
        <td colSpan={hayDesc ? 7 : 5} className="px-2 pt-2 pb-1 font-bold text-verde bg-crema border-b border-dorado">
          {it.titulo}
        </td>
      </tr>,
      linea,
    ];
  });

  const totales = (
    <>
      {/* ---- totales ---- */}
      <div className="flex justify-end mb-5">
        <table className="text-[11px]">
          <tbody>
            <tr>
              <td className="text-right pr-6 py-0.5">SUBTOTAL</td>
              <td className="text-right py-0.5 w-32">
                {importe(d.subtotal, d.moneda)}
              </td>
            </tr>
            {/* Las lineas de descuento no se imprimen cuando son cero, igual
                que el IIf(Nz([DescuentoMonto],0)=0,Null,...) del informe. Cada
                una dice sobre que se aplico. */}
            {d.descuento > 0 && (
              <tr>
                <td className="text-right pr-6 py-0.5">{ROTULO_DESCUENTO_1}</td>
                <td className="text-right py-0.5">
                  {importe(d.descuento, d.moneda)}
                </td>
              </tr>
            )}
            {d.descuento2 > 0 && (
              <tr>
                <td className="text-right pr-6 py-0.5">{ROTULO_DESCUENTO_2}</td>
                <td className="text-right py-0.5">
                  {importe(d.descuento2, d.moneda)}
                </td>
              </tr>
            )}
            {d.descuento3 > 0 && (
              <tr>
                <td className="text-right pr-6 py-0.5">{ROTULO_DESCUENTO_3}</td>
                <td className="text-right py-0.5">
                  {importe(d.descuento3, d.moneda)}
                </td>
              </tr>
            )}
            <tr className="font-bold">
              <td className="text-right pr-6 py-0.5">TOTAL NETO</td>
              <td className="text-right py-0.5">
                {importe(d.total_neto, d.moneda)}
              </td>
            </tr>
            <tr>
              <td className="text-right pr-6 py-0.5">
                {pTxt(p, "NombreImpuesto", "IVA")}{" "}
                {Math.round(pNum(p, "IVA", 0.19) * 100)}%
              </td>
              <td className="text-right py-0.5">{importe(d.iva, d.moneda)}</td>
            </tr>
            <tr className="bg-verde text-white font-bold">
              <td className="text-right pr-6 py-1.5">TOTAL</td>
              <td className="text-right py-1.5 pr-2">
                {importe(d.total, d.moneda)}
              </td>
            </tr>
            {d.comision_pct > 0 && (
              <>
                <tr>
                  <td className="text-right pr-6 py-0.5">
                    RECARGO {d.medio_pago} {porcentaje(d.comision_pct)}%
                  </td>
                  <td className="text-right py-0.5">
                    {importe(d.total_a_pagar - d.total, d.moneda)}
                  </td>
                </tr>
                <tr className="bg-dorado-osc text-white font-bold">
                  <td className="text-right pr-6 py-1.5">TOTAL A PAGAR</td>
                  <td className="text-right py-1.5 pr-2">
                    {importe(d.total_a_pagar, d.moneda)}
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>
      </div>
    </>
  );

  const pie = (
    <>
      {/* ---- pie: condiciones y datos bancarios ---- */}
      <div className="grid grid-cols-2 gap-6 text-[11px] leading-relaxed">
        <div>
          <div className="text-dorado-osc font-bold mb-1">
            CONDICIONES COMERCIALES
          </div>
          {!d.pedido && (
            <p>
              Validez de la cotizacion: {d.validez_dias} dias corridos (vence el{" "}
              {fmtFecha(vence)}).
            </p>
          )}
          <p>Medio de pago: {d.medio_pago ?? pTxt(p, "MedioPagoDefecto")}</p>
          {d.forma_pago && <p>Forma de pago: {d.forma_pago}</p>}
          {d.tiempo_entrega && <p>Tiempo de entrega: {d.tiempo_entrega}</p>}
          <p>Tarifas: {pTxt(p, "NotaTarifas")}</p>
          <p>{pTxt(p, "NotaBodegaje")}</p>
          <p>{pTxt(p, "CondDescarga")}</p>
        </div>
        <div>
          <div className="text-dorado-osc font-bold mb-1">
            DATOS PARA EL DEPOSITO
          </div>
          <p>{pTxt(p, "EmpresaNombre")}</p>
          <p>
            {pTxt(p, "EtiquetaIdTributario", "RUT")}: {pTxt(p, "EmpresaRUT")}
          </p>
          <p>Banco: {pTxt(p, "Banco")}</p>
          <p>Tipo de cuenta: {pTxt(p, "TipoCuenta")}</p>
          <p>N de cuenta: {pTxt(p, "NumeroCuenta")}</p>
          <p>Correo: {pTxt(p, "CorreoConfirmacion")}</p>
        </div>
      </div>

      <div className="mt-5 text-[11px]">
        <span className="text-dorado-osc font-bold">DESPACHAR A:</span>{" "}
        {d.direccion_despacho}
      </div>

      {d.pago && (
        <div className="mt-1.5 text-[13px]">
          <span className="text-dorado-osc font-bold">ESTADO DE PAGO:</span>{" "}
          <span className="font-bold">{d.pago.estado}</span>
          {" \u00b7 "}Total {importe(d.pago.total, d.moneda)}
          {" \u00b7 "}Abonado {importe(d.pago.abonado, d.moneda)}
          {" \u00b7 "}Saldo {importe(d.pago.saldo, d.moneda)}
        </div>
      )}
    </>
  );

  return (
    <HojasImprimibles
      cabecera={cabecera}
      datos={datos}
      encabezado={encabezado}
      filas={filas}
      cola={[<Fragment key="totales">{totales}</Fragment>, <Fragment key="pie">{pie}</Fragment>]}
    />
  );
}

// Rotulo y valor en lineas propias: asi no quedan dos datos distintos pegados
// en el mismo renglon y se sabe que es cada cual. Un campo vacio se omite.
function Campo({ rotulo, valor }: { rotulo: string; valor?: string | null }) {
  if (!valor) return null;
  return (
    <div className="text-[11px] leading-snug">
      <span className="text-gray-500">{rotulo}:</span>{" "}
      <span className="text-[#1A1A1A]">{valor}</span>
    </div>
  );
}
