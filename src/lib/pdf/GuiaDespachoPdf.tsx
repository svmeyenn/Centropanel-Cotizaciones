import type { ReactElement } from "react";
import { Document, Page, Text, View, renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import type { PersonaDoc } from "@/components/DocumentoCotizacion";
import { pTxt, type Parametros } from "@/lib/parametros";
import { fecha as fmtFecha, unidades as fmtUnid, textoMedidas } from "@/lib/formato";
import { Cabecera, Campo, s, CREMA, DORADO_OSC, GRIS } from "@/lib/pdf/CotizacionPdf";

// La guia de despacho en PDF, con el formato de la cotizacion y el pedido. Va sin
// precios: acompana la carga y la firma quien la recibe.
export interface GuiaDoc {
  numero: string;
  num_pedido: string;
  fecha: string;
  cliente: PersonaDoc | null;
  vendedor: PersonaDoc | null;
  direccion_despacho: string | null;
  modalidad: string | null;
  transportista: string | null;
  notas: string | null;
  items: {
    sku: string | null;
    descripcion: string;
    largo_max: number | null;
    ancho_max: number | null;
    pedidas: number;
    despachadas: number;
    pendientes: number;
  }[];
}

const num = { width: 62, textAlign: "right" as const };

export function GuiaDespachoPdf({ d, p }: { d: GuiaDoc; p: Parametros }) {
  const idTrib = pTxt(p, "EtiquetaIdTributario", "RUT");
  const cli: PersonaDoc = d.cliente ?? {};
  const ven: PersonaDoc = d.vendedor ?? {};

  return (
    <Document title={`Guía de despacho ${d.numero}`} author={pTxt(p, "EmpresaNombre")}>
      <Page size="A4" style={s.pagina}>
        <Cabecera
          p={p}
          rotulo="GUÍA DE DESPACHO"
          numero={d.numero}
          fechas={`Pedido ${d.num_pedido}   Fecha ${fmtFecha(d.fecha)}`}
        />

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

        <View style={{ marginBottom: 14 }}>
          <Text style={s.rotuloBloque}>DESPACHO</Text>
          <Campo rotulo="Despachar a" valor={d.direccion_despacho} />
          <Campo rotulo="Modalidad" valor={d.modalidad} />
          <Campo rotulo="Transportista" valor={d.transportista} />
          <Campo rotulo="Observaciones" valor={d.notas} />
        </View>

        <View>
          <View style={s.tablaCab} fixed>
            <Text style={[s.celda, s.cSku]}>SKU</Text>
            <Text style={[s.celda, s.cDesc]}>DESCRIPCIÓN</Text>
            <Text style={[s.celda, num]}>PEDIDO</Text>
            <Text style={[s.celda, num]}>EN ESTA GUÍA</Text>
            <Text style={[s.celda, num]}>PENDIENTE</Text>
          </View>
          {d.items.map((it, i) => (
            <View key={i} wrap={false} style={[s.fila, i % 2 ? { backgroundColor: "#F9FAFB" } : {}]}>
              <Text style={[s.celda, s.cSku, { color: GRIS }]}>{it.sku ?? ""}</Text>
              <View style={[s.celda, s.cDesc]}>
                <Text>{it.descripcion}</Text>
                {textoMedidas(it.largo_max, it.ancho_max) && (
                  <Text style={{ fontSize: 6.5, color: GRIS }}>{textoMedidas(it.largo_max, it.ancho_max)}</Text>
                )}
              </View>
              <Text style={[s.celda, num]}>{fmtUnid(it.pedidas)}</Text>
              <Text style={[s.celda, num, { fontFamily: "Helvetica-Bold", backgroundColor: CREMA }]}>{fmtUnid(it.despachadas)}</Text>
              <Text style={[s.celda, num]}>{fmtUnid(it.pendientes)}</Text>
            </View>
          ))}
        </View>

        {/* ---- recepcion conforme ---- */}
        <View style={{ marginTop: 36 }} wrap={false}>
          <Text style={{ color: DORADO_OSC, fontFamily: "Helvetica-Bold", marginBottom: 6 }}>RECIBÍ CONFORME</Text>
          <View style={s.fila}>
            {["Nombre", "Documento de identidad", "Fecha y hora", "Firma"].map((r) => (
              <View key={r} style={{ flex: 1, marginRight: 14, marginTop: 30, borderTopWidth: 0.5, borderTopColor: GRIS }}>
                <Text style={[s.chico, { marginTop: 3 }]}>{r}</Text>
              </View>
            ))}
          </View>
          <Text style={[s.chico, { marginTop: 14 }]}>Documento de control de entrega. No válido como documento tributario.</Text>
        </View>
      </Page>
    </Document>
  );
}

export function archivoGuiaDespachoPdf(d: GuiaDoc, p: Parametros): Promise<Buffer> {
  const doc = <GuiaDespachoPdf d={d} p={p} /> as unknown as ReactElement<DocumentProps>;
  return renderToBuffer(doc);
}
