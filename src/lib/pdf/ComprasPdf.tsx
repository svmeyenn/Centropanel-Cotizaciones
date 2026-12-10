import type { ReactElement } from "react";
import { Document, Image, Page, StyleSheet, Text, View, renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { pTxt, type Parametros } from "@/lib/parametros";
import { dinero, fecha as fmtFecha, unidades as fmtUnid } from "@/lib/formato";
import { porcentajeImpuesto, rotuloDescuento, subtotalLinea, totalesFactura } from "@/lib/factura";
import { LOGO_PDF } from "@/lib/logo";

// Los dos documentos que salen hacia el proveedor: la solicitud de cotizacion y la orden de compra.
// Mismo estilo que la cotizacion al cliente (CotizacionPdf). La solicitud no lleva precios --los pone el
// proveedor--; la orden si.

const VERDE = "#1D4E4A";
const DORADO = "#C9A84C";
const DORADO_OSC = "#7A5C10";
const CREMA = "#F8F6F0";
const TEXTO = "#1A1A1A";
const GRIS = "#6B7280";

const s = StyleSheet.create({
  pagina: { padding: 40, fontFamily: "Helvetica", fontSize: 8, color: TEXTO },
  fila: { flexDirection: "row" },
  cabecera: { flexDirection: "row", justifyContent: "space-between", marginBottom: 14 },
  logo: { height: 66, marginRight: 9 },
  marca: { fontSize: 14, fontFamily: "Helvetica-Bold", color: VERDE },
  chico: { fontSize: 7, color: GRIS },
  folio: { backgroundColor: VERDE, color: "white", padding: 8, minWidth: 190, alignItems: "flex-end", alignSelf: "flex-start" },
  folioNum: { fontSize: 14, fontFamily: "Helvetica-Bold" },
  bloques: { flexDirection: "row", marginBottom: 14 },
  bloque: { flex: 1, marginRight: 12 },
  rotuloBloque: { backgroundColor: CREMA, color: DORADO_OSC, fontSize: 7, fontFamily: "Helvetica-Bold", paddingVertical: 3, paddingHorizontal: 5, marginBottom: 3 },
  campo: { fontSize: 7.5, marginBottom: 1.5 },
  destacado: { fontSize: 9, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  tablaCab: { flexDirection: "row", backgroundColor: VERDE, color: "white", fontSize: 7, fontFamily: "Helvetica-Bold" },
  fila_: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: "#D1D5DB" },
  celda: { paddingVertical: 3, paddingHorizontal: 5 },
  cNum: { width: 22 },
  cSku: { width: 54 },
  cDesc: { flex: 1 },
  cUnid: { width: 44 },
  cCant: { width: 56, textAlign: "right" },
  cPrecio: { width: 82, textAlign: "right" },
  cTotal: { width: 82, textAlign: "right" },
  fTot: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5, paddingHorizontal: 5, borderBottomWidth: 0.5, borderBottomColor: "#D1D5DB" },
  fTotFuerte: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 4, paddingHorizontal: 5, backgroundColor: VERDE, color: "white", fontFamily: "Helvetica-Bold", fontSize: 9 },
  total: { alignSelf: "flex-end", width: 250, marginTop: 10, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: 5, fontSize: 9, fontFamily: "Helvetica-Bold" },
  nota: { marginTop: 14, fontSize: 7.5, lineHeight: 1.45 },
  aviso: { marginBottom: 10, borderWidth: 1, borderColor: DORADO, color: DORADO_OSC, padding: 5, fontSize: 8, textAlign: "center", fontFamily: "Helvetica-Bold" },
});

function Campo({ rotulo, valor }: { rotulo: string; valor?: string | null }) {
  if (!valor) return null;
  return (
    <Text style={s.campo}>
      <Text style={{ color: GRIS }}>{rotulo}: </Text>
      {valor}
    </Text>
  );
}

export interface ProveedorDoc {
  nombre: string;
  rut?: string | null;
  contacto?: string | null;
  email?: string | null;
  telefono?: string | null;
  direccion?: string | null;
}

export interface EmisorDoc {
  nombre: string;
  cargo?: string | null;
  email?: string | null;
  telefono?: string | null;
}

// Quien recibe en el destino.
export interface ContactoDoc {
  nombre?: string | null;
  telefono?: string | null;
  email?: string | null;
}

export interface SolicitudDoc {
  folio: string;
  folioNecesidad: string;
  fecha: string;
  proveedor: ProveedorDoc;
  obra: string | null;
  // Fecha de entrega en destino y direccion de destino.
  fechaEntrega: string | null;
  direccionDestino: string | null;
  contactoDestino?: ContactoDoc;
  // Despacho a la bodega de Centro Panel, o retiro en el proveedor.
  modalidad?: "Despacho" | "Retiro";
  notas: string | null;
  items: { sku?: string | null; descripcion: string; unidad: string | null; cantidad: number; nota: string | null; precio?: number | null }[];
  // Con destinatario, la solicitud sale valorizada con el costo que ese proveedor tiene registrado.
  valorizada?: boolean;
  moneda?: string;
  // IVA o IGV del mercado, para dejar la estructura de la factura lista para completar.
  impuesto: { nombre: string; pct: number };
  emisor: EmisorDoc;
}

export interface OrdenDoc {
  numero: string;
  fecha: string;
  estado: string;
  aprobada: boolean;
  moneda: string;
  proveedor: ProveedorDoc;
  obra: string | null;
  fechaEntrega: string | null;
  direccionDestino: string | null;
  contactoDestino?: ContactoDoc;
  modalidad?: "Despacho" | "Retiro";
  condicionesPago: string | null;
  notas: string | null;
  total: number;
  lineas: { sku?: string | null; descripcion: string; unidades: number; costo: number }[];
  subtotal: number;
  descuento: { tipo: "pct" | "monto"; valor: number; monto: number };
  subtotalNeto: number;
  impuesto: { nombre: string; pct: number; monto: number };
  emisor: EmisorDoc;
}

function Cabecera({ p, titulo, numero, fecha, sub }: { p: Parametros; titulo: string; numero: string; fecha: string; sub?: string }) {
  return (
    <View style={s.cabecera}>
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
        <Text style={{ fontSize: 7, color: DORADO, fontFamily: "Helvetica-Bold" }}>{titulo}</Text>
        <Text style={s.folioNum}>{numero}</Text>
        {sub ? <Text style={{ fontSize: 7, color: "white" }}>{sub}</Text> : null}
        <Text style={{ fontSize: 7, color: DORADO }}>{pTxt(p, "EmpresaNombre")}   {pTxt(p, "EtiquetaIdTributario", "RUT")} {pTxt(p, "EmpresaRUT")}</Text>
        <Text style={{ fontSize: 7 }}>Fecha {fmtFecha(fecha)}</Text>
      </View>
    </View>
  );
}

function BloqueProveedor({ pr, etiquetaId = "RUT" }: { pr: ProveedorDoc; etiquetaId?: string }) {
  return (
    <View style={s.bloque}>
      <Text style={s.rotuloBloque}>PROVEEDOR</Text>
      <Text style={s.destacado}>{pr.nombre}</Text>
      <Campo rotulo={etiquetaId} valor={pr.rut} />
      <Campo rotulo="Contacto" valor={pr.contacto} />
      <Campo rotulo="Correo" valor={pr.email} />
      <Campo rotulo="Telefono" valor={pr.telefono} />
      <Campo rotulo="Direccion" valor={pr.direccion} />
    </View>
  );
}

function BloqueEntrega({ fechaEntrega, direccion, etiquetaFecha, contacto, modalidad, proveedor }: { fechaEntrega: string | null; direccion: string | null; etiquetaFecha: string; contacto?: ContactoDoc; modalidad?: "Despacho" | "Retiro"; proveedor: ProveedorDoc }) {
  const retiro = modalidad === "Retiro";
  return (
    <View style={s.bloque}>
      <Text style={s.rotuloBloque}>{retiro ? "RETIRO EN SUS INSTALACIONES" : "DESPACHO A BODEGA CENTRO PANEL"}</Text>
      <Text style={s.destacado}>{fechaEntrega ? fmtFecha(fechaEntrega) : "Por coordinar"}</Text>
      <Text style={s.chico}>{retiro ? etiquetaFecha.replace("entrega", "retiro") : etiquetaFecha}</Text>
      <Text style={[s.campo, { marginTop: 4 }]}>
        <Text style={{ color: GRIS }}>{retiro ? "Retira Centro Panel en: " : "Direccion de destino: "}</Text>
        {(retiro ? proveedor.direccion : direccion) || "Por informar"}
      </Text>
      {retiro ? null : <Text style={[s.chico, { marginBottom: 2 }]}>Si no puede despachar, indiquelo para coordinar el retiro en sus instalaciones.</Text>}
      <Campo rotulo="Recibe" valor={retiro ? null : contacto?.nombre} />
      <Campo rotulo="Telefono" valor={retiro ? null : contacto?.telefono} />
      <Campo rotulo="Correo" valor={retiro ? null : contacto?.email} />
    </View>
  );
}

function BloqueEmisor({ e, p }: { e: EmisorDoc; p: Parametros }) {
  return (
    <View style={s.bloque}>
      <Text style={s.rotuloBloque}>CONTACTO EN {pTxt(p, "EmpresaMarca", "CENTRO PANEL").toUpperCase()}</Text>
      <Text style={s.destacado}>{e.nombre}</Text>
      <Campo rotulo="Cargo" valor={e.cargo} />
      <Campo rotulo="Correo" valor={e.email} />
      <Campo rotulo="Telefono" valor={e.telefono} />
    </View>
  );
}

// Subtotal, descuento, subtotal despues del descuento, impuesto y total: los cierres de una factura. Sin valor, la
// linea queda en blanco para que el proveedor la complete.
function BloqueTotales({ filas }: { filas: { rotulo: string; valor: string | null; fuerte?: boolean }[] }) {
  return (
    <View style={{ alignSelf: "flex-end", width: 260, marginTop: 10 }}>
      {filas.map((f, i) => (
        <View key={i} style={f.fuerte ? s.fTotFuerte : s.fTot}>
          <Text>{f.rotulo}</Text>
          <Text>{f.valor ?? "______________"}</Text>
        </View>
      ))}
    </View>
  );
}

export function SolicitudPdf({ d, p }: { d: SolicitudDoc; p: Parametros }) {
  const mon = d.moneda ?? "CLP";
  const fac = totalesFactura(
    d.items.reduce((a, it) => a + (it.precio ? subtotalLinea(it.cantidad, it.precio, mon) : 0), 0),
    { tipo: "pct", valor: 0 },
    d.impuesto.pct,
    mon
  );
  return (
    <Document title={`${d.folio} - ${d.proveedor.nombre}`} author={pTxt(p, "EmpresaNombre")}>
      <Page size="A4" style={s.pagina}>
        <Cabecera p={p} titulo="SOLICITUD DE COTIZACION" numero={d.folio} sub={`Necesidad ${d.folioNecesidad}`} fecha={d.fecha} />
        <View style={s.bloques}>
          <BloqueProveedor pr={d.proveedor} />
          <BloqueEntrega fechaEntrega={d.fechaEntrega} direccion={d.direccionDestino} contacto={d.contactoDestino} modalidad={d.modalidad} proveedor={d.proveedor} etiquetaFecha="Fecha de entrega requerida" />
          <BloqueEmisor e={d.emisor} p={p} />
        </View>

        <View style={s.tablaCab} fixed>
          <Text style={[s.celda, s.cNum]}>#</Text>
          <Text style={[s.celda, s.cSku]}>SKU</Text>
          <Text style={[s.celda, s.cDesc]}>Descripcion</Text>
          <Text style={[s.celda, s.cUnid]}>Unidad</Text>
          <Text style={[s.celda, s.cCant]}>Cantidad</Text>
          <Text style={[s.celda, s.cPrecio]}>Precio unitario</Text>
          <Text style={[s.celda, s.cTotal]}>Subtotal</Text>
        </View>
        {d.items.map((it, i) => (
          <View key={i} style={s.fila_} wrap={false}>
            <Text style={[s.celda, s.cNum]}>{i + 1}</Text>
            <Text style={[s.celda, s.cSku]}>{it.sku ?? ""}</Text>
            <View style={[s.celda, s.cDesc]}>
              <Text>{it.descripcion}</Text>
              {it.nota ? <Text style={s.chico}>{it.nota}</Text> : null}
            </View>
            <Text style={[s.celda, s.cUnid]}>{it.unidad ?? ""}</Text>
            <Text style={[s.celda, s.cCant]}>{fmtUnid(it.cantidad)}</Text>
            <Text style={[s.celda, s.cPrecio]}>{it.precio ? dinero(it.precio, mon) : ""}</Text>
            <Text style={[s.celda, s.cTotal]}>{it.precio ? dinero(subtotalLinea(it.cantidad, it.precio, mon), mon) : ""}</Text>
          </View>
        ))}
        <BloqueTotales
          filas={
            d.valorizada
              ? [
                  { rotulo: "Subtotal", valor: dinero(fac.subtotal, mon) },
                  { rotulo: "Descuento", valor: dinero(0, mon) },
                  { rotulo: "Subtotal despues del descuento", valor: dinero(fac.subtotalNeto, mon) },
                  { rotulo: `${d.impuesto.nombre} ${porcentajeImpuesto(d.impuesto.pct)}`, valor: dinero(fac.iva, mon) },
                  { rotulo: "TOTAL A PAGAR", valor: dinero(fac.total, mon), fuerte: true },
                ]
              : [
                  { rotulo: "Subtotal", valor: null },
                  { rotulo: "Descuento", valor: null },
                  { rotulo: "Subtotal despues del descuento", valor: null },
                  { rotulo: `${d.impuesto.nombre} ${porcentajeImpuesto(d.impuesto.pct)}`, valor: null },
                  { rotulo: "TOTAL A PAGAR", valor: null, fuerte: true },
                ]
          }
        />

        <Text style={s.nota}>
          {d.valorizada
            ? "Los precios indicados son los que tenemos registrados para su empresa. Le pedimos confirmarlos o indicarnos el precio vigente de cada item, junto con el plazo de entrega, las condiciones de pago y la validez de la oferta. Los precios deben incluir el despacho al destino, salvo que indique lo contrario."
            : "Le pedimos cotizar los items indicados, con entrega en la direccion y la fecha de destino senaladas. Indique en su respuesta el precio unitario de cada item, la moneda, el plazo de entrega, las condiciones de pago y la validez de la oferta. Los precios deben incluir el despacho al destino, salvo que indique lo contrario."}
        </Text>
        {d.notas ? <Text style={s.nota}>Notas: {d.notas}</Text> : null}
      </Page>
    </Document>
  );
}

export function OrdenCompraPdf({ d, p }: { d: OrdenDoc; p: Parametros }) {
  return (
    <Document title={`${d.numero} - ${d.proveedor.nombre}`} author={pTxt(p, "EmpresaNombre")}>
      <Page size="A4" style={s.pagina}>
        <Cabecera p={p} titulo="ORDEN DE COMPRA" numero={d.numero} fecha={d.fecha} />
        {!d.aprobada ? <Text style={s.aviso}>DOCUMENTO NO VALIDO: la orden aun no esta aprobada ({d.estado}).</Text> : null}
        <View style={s.bloques}>
          <BloqueProveedor pr={d.proveedor} />
          <BloqueEntrega fechaEntrega={d.fechaEntrega} direccion={d.direccionDestino} contacto={d.contactoDestino} modalidad={d.modalidad} proveedor={d.proveedor} etiquetaFecha="Fecha de entrega comprometida" />
          <BloqueEmisor e={d.emisor} p={p} />
        </View>
        {d.condicionesPago ? <Text style={[s.campo, { marginBottom: 8 }]}><Text style={{ color: GRIS }}>Condiciones de pago: </Text>{d.condicionesPago}</Text> : null}

        <View style={s.tablaCab} fixed>
          <Text style={[s.celda, s.cNum]}>#</Text>
          <Text style={[s.celda, s.cSku]}>SKU</Text>
          <Text style={[s.celda, s.cDesc]}>Descripcion</Text>
          <Text style={[s.celda, s.cCant]}>Cantidad</Text>
          <Text style={[s.celda, s.cPrecio]}>Precio unitario</Text>
          <Text style={[s.celda, s.cTotal]}>Total</Text>
        </View>
        {d.lineas.map((l, i) => (
          <View key={i} style={s.fila_} wrap={false}>
            <Text style={[s.celda, s.cNum]}>{i + 1}</Text>
            <Text style={[s.celda, s.cSku]}>{l.sku ?? ""}</Text>
            <Text style={[s.celda, s.cDesc]}>{l.descripcion}</Text>
            <Text style={[s.celda, s.cCant]}>{fmtUnid(l.unidades)}</Text>
            <Text style={[s.celda, s.cPrecio]}>{dinero(l.costo, d.moneda)}</Text>
            <Text style={[s.celda, s.cTotal]}>{dinero(l.unidades * l.costo, d.moneda)}</Text>
          </View>
        ))}
        <BloqueTotales
          filas={[
            { rotulo: "Subtotal", valor: dinero(d.subtotal, d.moneda) },
            { rotulo: rotuloDescuento(d.descuento), valor: d.descuento.monto > 0 ? `- ${dinero(d.descuento.monto, d.moneda)}` : dinero(0, d.moneda) },
            { rotulo: "Subtotal despues del descuento", valor: dinero(d.subtotalNeto, d.moneda) },
            { rotulo: `${d.impuesto.nombre} ${porcentajeImpuesto(d.impuesto.pct)}`, valor: dinero(d.impuesto.monto, d.moneda) },
            { rotulo: "TOTAL A PAGAR", valor: dinero(d.total, d.moneda), fuerte: true },
          ]}
        />
        {d.notas ? <Text style={s.nota}>Notas: {d.notas}</Text> : null}
        <Text style={s.nota}>Confirme la recepcion de esta orden y la fecha de entrega respondiendo al contacto indicado. Indique el numero de la orden en su factura.</Text>
      </Page>
    </Document>
  );
}

export function archivoSolicitudPdf(d: SolicitudDoc, p: Parametros): Promise<Buffer> {
  return renderToBuffer(<SolicitudPdf d={d} p={p} /> as unknown as ReactElement<DocumentProps>);
}

export function archivoOrdenCompraPdf(d: OrdenDoc, p: Parametros): Promise<Buffer> {
  return renderToBuffer(<OrdenCompraPdf d={d} p={p} /> as unknown as ReactElement<DocumentProps>);
}

// Se le pide al proveedor el costo vigente de una lista de productos; la columna del costo nuevo va en blanco.
export interface SolicitudCostosDoc {
  folio: string;
  fecha: string;
  etiquetaId: string;
  proveedor: ProveedorDoc;
  emisor: EmisorDoc;
  conCosto: boolean;
  plazo: string | null;
  notas: string | null;
  items: { sku: string | null; codigo: string | null; descripcion: string; categoria: string; unidad: string; costo: number | null; moneda: string }[];
}

export function SolicitudCostosPdf({ d, p }: { d: SolicitudCostosDoc; p: Parametros }) {
  const monedas = [...new Set(d.items.map((i) => i.moneda))].join(" / ");
  return (
    <Document title={`${d.folio} - ${d.proveedor.nombre}`} author={pTxt(p, "EmpresaNombre")}>
      <Page size="A4" style={[s.pagina, { paddingBottom: 50 }]}>
        <Cabecera p={p} titulo="ACTUALIZACION DE COSTOS" numero={d.folio} fecha={d.fecha} />
        <View style={s.bloques}>
          <BloqueProveedor pr={d.proveedor} etiquetaId={d.etiquetaId} />
          <BloqueEmisor e={d.emisor} p={p} />
        </View>
        <Text style={[s.nota, { marginTop: 0, marginBottom: 10 }]}>
          Estimados: les pedimos informarnos el precio vigente de los productos indicados, neto (sin impuestos) y por la unidad
          senalada, en {monedas}, junto con la fecha desde la que rige.{d.plazo ? ` Agradeceremos su respuesta antes del ${fmtFecha(d.plazo)}.` : ""}
        </Text>

        <View style={s.tablaCab} fixed>
          <Text style={[s.celda, s.cNum]}>#</Text>
          <Text style={[s.celda, s.cSku]}>SKU</Text>
          <Text style={[s.celda, s.cSku]}>Su codigo</Text>
          <Text style={[s.celda, s.cDesc]}>Descripcion</Text>
          <Text style={[s.celda, s.cUnid]}>Unidad</Text>
          {d.conCosto ? <Text style={[s.celda, s.cPrecio]}>Precio actual</Text> : null}
          <Text style={[s.celda, s.cPrecio]}>Precio nuevo</Text>
        </View>
        {d.items.map((it, i) => (
          <View key={i} wrap={false}>
            {it.categoria !== d.items[i - 1]?.categoria ? (
              <Text style={[s.celda, s.rotuloBloque, { marginBottom: 0 }]}>{it.categoria.toUpperCase()}</Text>
            ) : null}
            <View style={s.fila_}>
              <Text style={[s.celda, s.cNum]}>{i + 1}</Text>
              <Text style={[s.celda, s.cSku]}>{it.sku ?? ""}</Text>
              <Text style={[s.celda, s.cSku]}>{it.codigo ?? ""}</Text>
              <Text style={[s.celda, s.cDesc]}>{it.descripcion}</Text>
              <Text style={[s.celda, s.cUnid]}>{it.unidad}</Text>
              {d.conCosto ? <Text style={[s.celda, s.cPrecio]}>{it.costo !== null ? dinero(it.costo, it.moneda) : "-"}</Text> : null}
              <Text style={[s.celda, s.cPrecio, { borderLeftWidth: 0.5, borderLeftColor: "#D1D5DB" }]}> </Text>
            </View>
          </View>
        ))}

        <View style={{ marginTop: 14 }} wrap={false}>
          <Text style={s.campo}>Precios vigentes desde: ______________    Validez: ______________</Text>
          <Text style={[s.campo, { marginTop: 8 }]}>Plazo de entrega: ______________    Condiciones de pago: ______________</Text>
        </View>
        {d.notas ? <Text style={s.nota}>Notas: {d.notas}</Text> : null}
        <Text style={s.nota}>Puede completar este documento o enviarnos su lista de precios vigente respondiendo al contacto indicado.</Text>
      </Page>
    </Document>
  );
}

export function archivoSolicitudCostosPdf(d: SolicitudCostosDoc, p: Parametros): Promise<Buffer> {
  return renderToBuffer(<SolicitudCostosPdf d={d} p={p} /> as unknown as ReactElement<DocumentProps>);
}
