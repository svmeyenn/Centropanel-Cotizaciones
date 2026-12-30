import type { ReactElement } from "react";
import {
  Document,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
  renderToBuffer,
  type DocumentProps,
} from "@react-pdf/renderer";
import type { CotizacionDoc, PersonaDoc } from "@/components/DocumentoCotizacion";
import { pTxt, pNum, type Parametros } from "@/lib/parametros";
import {
  fecha as fmtFecha,
  importe,
  porcentaje,
  sumarDias,
  unidades as fmtUnid, textoMedidas } from "@/lib/formato";
import { LOGO_PDF } from "@/lib/logo";
import {
  ROTULO_DESCUENTO_1,
  ROTULO_DESCUENTO_2,
  ROTULO_DESCUENTO_3,
} from "@/lib/descuentos";

// La cotizacion como archivo PDF, para adjuntarla al correo y compartirla por
// WhatsApp. Replica DocumentoCotizacion --la version en pantalla-- con las
// primitivas de react-pdf; si cambia una, hay que cambiar la otra.

export const VERDE = "#1D4E4A";
const DORADO = "#C9A84C";
export const DORADO_OSC = "#7A5C10";
export const CREMA = "#F8F6F0";
const TEXTO = "#1A1A1A";
export const GRIS = "#6B7280";

export const s = StyleSheet.create({
  pagina: { padding: 40, fontFamily: "Helvetica", fontSize: 8, color: TEXTO },
  fila: { flexDirection: "row" },
  cabecera: { flexDirection: "row", justifyContent: "space-between", marginBottom: 14 },
  logo: { height: 66, marginRight: 9 },
  marca: { fontSize: 14, fontFamily: "Helvetica-Bold", color: VERDE },
  chico: { fontSize: 7, color: GRIS },
  folio: { backgroundColor: VERDE, color: "white", padding: 8, minWidth: 190, alignItems: "flex-end", alignSelf: "flex-start" },
  folioNum: { fontSize: 14, fontFamily: "Helvetica-Bold" },
  bloques: { flexDirection: "row", marginBottom: 14 },
  bloque: { flex: 1 },
  rotuloBloque: {
    backgroundColor: CREMA,
    color: DORADO_OSC,
    fontSize: 7,
    fontFamily: "Helvetica-Bold",
    paddingVertical: 3,
    paddingHorizontal: 5,
    marginBottom: 3,
  },
  campo: { fontSize: 7, marginBottom: 1.5 },
  tablaCab: { flexDirection: "row", backgroundColor: VERDE, color: "white", fontSize: 7, fontFamily: "Helvetica-Bold" },
  celda: { paddingVertical: 3, paddingHorizontal: 5 },
  cSku: { width: 58 },
  cDesc: { flex: 1 },
  cUnid: { width: 42, textAlign: "right" },
  cUnit: { width: 62, textAlign: "right" },
  cLista: { width: 62, textAlign: "right" },
  cDesc2: { width: 42, textAlign: "right" },
  cSub: { width: 80, textAlign: "right" },
  totales: { alignSelf: "flex-end", width: 250, marginTop: 12, marginBottom: 14, fontSize: 8 },
  total: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 1.5, paddingHorizontal: 5 },
  pie: { flexDirection: "row", fontSize: 7, lineHeight: 1.45 },
  tituloPie: { color: DORADO_OSC, fontFamily: "Helvetica-Bold", marginBottom: 3 },
});

export function Campo({ rotulo, valor }: { rotulo: string; valor?: string | null }) {
  if (!valor) return null;
  return (
    <Text style={s.campo}>
      <Text style={{ color: GRIS }}>{rotulo}: </Text>
      {valor}
    </Text>
  );
}

function Total({
  rotulo,
  valor,
  fondo,
  negrita,
}: {
  rotulo: string;
  valor: string;
  fondo?: string;
  negrita?: boolean;
}) {
  const fuente = negrita || fondo ? "Helvetica-Bold" : "Helvetica";
  return (
    <View
      style={[
        s.total,
        fondo ? { backgroundColor: fondo, color: "white", paddingVertical: 4 } : {},
        { fontFamily: fuente },
      ]}
    >
      <Text>{rotulo}</Text>
      <Text>{valor}</Text>
    </View>
  );
}

// Cabecera comun a cotizacion, pedido y guia de despacho: se repite en cada hoja.
export function Cabecera({
  p,
  rotulo,
  numero,
  referencia,
  fechas,
}: {
  p: Parametros;
  rotulo: string | null;
  numero: string | null;
  // Documento del que proviene, mas chico bajo el folio.
  referencia?: string;
  fechas: string;
}) {
  return (
    <View style={s.cabecera} fixed>
      <View style={s.fila}>
        {/* eslint-disable-next-line jsx-a11y/alt-text */}
        <Image src={LOGO_PDF} style={s.logo} />
        <View>
          <Text style={s.marca}>{pTxt(p, "EmpresaMarca")}</Text>
          <Text style={s.chico}>{pTxt(p, "EmpresaGiro")}</Text>
          <Text style={s.chico}>{pTxt(p, "EmpresaDireccion")}</Text>
        </View>
      </View>
      <View style={s.folio}>
        {rotulo ? <Text style={{ fontSize: 7, color: DORADO, fontFamily: "Helvetica-Bold" }}>{rotulo}</Text> : null}
        <View style={{ flexDirection: "row", alignItems: "flex-end" }}>
          <Text style={s.folioNum}>{numero}</Text>
          {/* "(Pagina n de m)" solo si el documento ocupa mas de una hoja. */}
          <Text
            style={{ fontSize: 7, marginLeft: 4, marginBottom: 2 }}
            render={({ pageNumber, totalPages }) =>
              totalPages > 1 ? `(Página ${pageNumber} de ${totalPages})` : ""
            }
          />
        </View>
        {referencia ? <Text style={{ fontSize: 8.5 }}>{referencia}</Text> : null}
        <Text style={{ fontSize: 7, color: DORADO }}>
          {pTxt(p, "EmpresaNombre")}   {pTxt(p, "EtiquetaIdTributario", "RUT")} {pTxt(p, "EmpresaRUT")}
        </Text>
        <Text style={{ fontSize: 7 }}>{fechas}</Text>
      </View>
    </View>
  );
}

export function CotizacionPdf({ d, p }: { d: CotizacionDoc; p: Parametros }) {
  const vence = sumarDias(d.fecha.slice(0, 10), d.validez_dias ?? 7);
  const hayDesc = d.items.some((it) => Number(it.descuento_pct ?? 0) > 0 && it.precio_lista != null);
  const idTrib = pTxt(p, "EtiquetaIdTributario", "RUT");
  const cli: PersonaDoc = d.cliente ?? {};
  const ven: PersonaDoc = d.vendedor ?? {};

  return (
    <Document title={d.num_cotizacion ?? (d.pedido ? "Pedido" : "Cotizacion")} author={pTxt(p, "EmpresaNombre")}>
      <Page size="A4" style={s.pagina}>
        <Cabecera
          p={p}
          rotulo={d.pedido ? "PEDIDO" : null}
          numero={d.num_cotizacion}
          fechas={d.pedido ? `Fecha ${fmtFecha(d.fecha)}` : `Emitida ${fmtFecha(d.fecha)}   Vence ${fmtFecha(vence)}`}
        />

        {/* ---- cliente / ejecutivo ---- */}
        <View style={s.bloques}>
          <View style={[s.bloque, { marginRight: 18 }]}>
            <Text style={s.rotuloBloque}>CLIENTE</Text>
            <Campo rotulo="Razón social" valor={cli.razon_social} />
            <Campo rotulo={idTrib} valor={cli.rut} />
            <Campo rotulo="Contacto" valor={cli.contacto} />
            <Campo rotulo="Correo" valor={cli.email} />
            <Campo rotulo="Teléfono" valor={cli.telefono} />
          </View>
          <View style={s.bloque}>
            <Text style={s.rotuloBloque}>EJECUTIVO</Text>
            <Campo rotulo="Nombre" valor={ven.nombre} />
            <Campo rotulo="Cargo" valor={ven.cargo} />
            <Campo rotulo="Correo" valor={ven.email} />
            <Campo rotulo="Teléfono" valor={ven.telefono} />
          </View>
        </View>

        {d.distintivo ? (
          <Text style={{ color: VERDE, fontSize: 11, fontFamily: "Helvetica-Bold", marginBottom: 3 }}>{d.distintivo}</Text>
        ) : null}

        {/* ---- items: la cabecera se repite en cada pagina que ocupa la tabla ---- */}
        <View>
        <View style={s.tablaCab} fixed>
          <Text style={[s.celda, s.cSku]}>SKU</Text>
          <Text style={[s.celda, s.cDesc]}>DESCRIPCIÓN</Text>
          <Text style={[s.celda, s.cUnid]}>UNID.</Text>
          {hayDesc && <Text style={[s.celda, s.cLista]}>P. LISTA</Text>}
          {hayDesc && <Text style={[s.celda, s.cDesc2]}>DESC. %</Text>}
          <Text style={[s.celda, s.cUnit]}>V. UNITARIO</Text>
          <Text style={[s.celda, s.cSub]}>SUBTOTAL NETO</Text>
        </View>
        {d.items.map((it, i) => (
          <View key={i} wrap={false}>
          {it.titulo ? (
            <Text style={[s.celda, { fontSize: 8.5, fontFamily: "Helvetica-Bold", color: VERDE, backgroundColor: CREMA, borderBottomWidth: 0.5, borderBottomColor: DORADO }]}>
              {it.titulo}
            </Text>
          ) : null}
          <View
            style={[s.fila, { fontSize: 8 }, i % 2 ? { backgroundColor: "#F9FAFB" } : {}]}
          >
            <Text style={[s.celda, s.cSku, { color: GRIS }]}>{it.sku ?? ""}</Text>
            <View style={[s.celda, s.cDesc]}>
              <Text>{it.descripcion}</Text>
              {textoMedidas(it.largo_max, it.ancho_max) && (
                <Text style={{ fontSize: 6.5, color: GRIS }}>{textoMedidas(it.largo_max, it.ancho_max)}</Text>
              )}
            </View>
            <Text style={[s.celda, s.cUnid]}>{fmtUnid(it.unidades)}</Text>
            {hayDesc && <Text style={[s.celda, s.cLista]}>{importe(it.precio_lista ?? it.valor_unitario, d.moneda)}</Text>}
            {hayDesc && (
              <Text style={[s.celda, s.cDesc2]}>
                {Number(it.descuento_pct ?? 0) > 0 ? `${porcentaje(Number(it.descuento_pct))} %` : ""}
              </Text>
            )}
            <Text style={[s.celda, s.cUnit]}>{importe(it.valor_unitario, d.moneda)}</Text>
            <Text style={[s.celda, s.cSub]}>
              {importe(Number(it.unidades) * Number(it.valor_unitario), d.moneda)}
            </Text>
          </View>
          </View>
        ))}
        </View>

        {/* ---- totales ---- */}
        <View style={s.totales} wrap={false}>
          <Total rotulo="SUBTOTAL" valor={importe(d.subtotal, d.moneda)} />
          {d.descuento > 0 && (
            <Total rotulo={ROTULO_DESCUENTO_1} valor={importe(d.descuento, d.moneda)} />
          )}
          {d.descuento2 > 0 && (
            <Total rotulo={ROTULO_DESCUENTO_2} valor={importe(d.descuento2, d.moneda)} />
          )}
          {d.descuento3 > 0 && (
            <Total rotulo={ROTULO_DESCUENTO_3} valor={importe(d.descuento3, d.moneda)} />
          )}
          <Total rotulo="TOTAL NETO" valor={importe(d.total_neto, d.moneda)} negrita />
          <Total
            rotulo={`${pTxt(p, "NombreImpuesto", "IVA")} ${Math.round(pNum(p, "IVA", 0.19) * 100)}%`}
            valor={importe(d.iva, d.moneda)}
          />
          <Total rotulo="TOTAL" valor={importe(d.total, d.moneda)} fondo={VERDE} />
          {d.comision_pct > 0 && (
            <>
              <Total
                rotulo={`RECARGO ${d.medio_pago ?? ""} ${porcentaje(d.comision_pct)}%`}
                valor={importe(d.total_a_pagar - d.total, d.moneda)}
              />
              <Total rotulo="TOTAL A PAGAR" valor={importe(d.total_a_pagar, d.moneda)} fondo={DORADO_OSC} />
            </>
          )}
        </View>

        {/* ---- condiciones y datos bancarios ---- */}
        <View style={s.pie} wrap={false}>
          <View style={[s.bloque, { marginRight: 18 }]}>
            <Text style={s.tituloPie}>CONDICIONES COMERCIALES</Text>
            {d.pedido ? null : (
              <Text>
                Validez de la cotización: {d.validez_dias} días corridos (vence el {fmtFecha(vence)}).
              </Text>
            )}
            <Text>Medio de pago: {d.medio_pago ?? pTxt(p, "MedioPagoDefecto")}</Text>
            {d.forma_pago ? <Text>Forma de pago: {d.forma_pago}</Text> : null}
            {d.tiempo_entrega ? <Text>Tiempo de entrega: {d.tiempo_entrega}</Text> : null}
            <Text>Tarifas: {pTxt(p, "NotaTarifas")}</Text>
            <Text>{pTxt(p, "NotaBodegaje")}</Text>
            <Text>{pTxt(p, "CondDescarga")}</Text>
          </View>
          <View style={s.bloque}>
            <Text style={s.tituloPie}>DATOS PARA EL DEPOSITO</Text>
            <Text>{pTxt(p, "EmpresaNombre")}</Text>
            <Text>{idTrib}: {pTxt(p, "EmpresaRUT")}</Text>
            <Text>Banco: {pTxt(p, "Banco")}</Text>
            <Text>Tipo de cuenta: {pTxt(p, "TipoCuenta")}</Text>
            <Text>N de cuenta: {pTxt(p, "NumeroCuenta")}</Text>
            <Text>Correo: {pTxt(p, "CorreoConfirmacion")}</Text>
          </View>
        </View>

        <Text style={{ marginTop: 14, fontSize: 7 }}>
          <Text style={{ color: DORADO_OSC, fontFamily: "Helvetica-Bold" }}>DESPACHAR A: </Text>
          {d.direccion_despacho ?? ""}
        </Text>
        {d.pago ? (
          <Text style={{ marginTop: 5, fontSize: 10 }}>
            <Text style={{ color: DORADO_OSC, fontFamily: "Helvetica-Bold" }}>ESTADO DE PAGO: </Text>
            <Text style={{ fontFamily: "Helvetica-Bold" }}>{d.pago.estado}</Text>
            {`  \u00b7  Total ${importe(d.pago.total, d.moneda)}  \u00b7  Abonado ${importe(d.pago.abonado, d.moneda)}  \u00b7  Saldo ${importe(d.pago.saldo, d.moneda)}`}
          </Text>
        ) : null}
      </Page>
    </Document>
  );
}

// El archivo listo para adjuntar o descargar.
export function archivoCotizacionPdf(d: CotizacionDoc, p: Parametros): Promise<Buffer> {
  // renderToBuffer pide un <Document> directo; CotizacionPdf lo devuelve.
  const doc = <CotizacionPdf d={d} p={p} /> as unknown as ReactElement<DocumentProps>;
  return renderToBuffer(doc);
}
