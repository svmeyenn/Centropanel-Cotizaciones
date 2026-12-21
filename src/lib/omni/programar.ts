// WP-C11: arma los adjuntos que lleva a la cola un mensaje programado desde la ficha del lead.
// `nombresAdjuntos` viene en el orden de mensajes_programados: primero los folios de las
// cotizaciones, luego los archivos del lead y al final los documentos de la biblioteca.
export type AdjuntoOmni = { origen: "cotizacion" | "lead_archivo" | "documento"; id_origen: number; nombre: string };

export function adjuntosDeProgramado(d: {
  idsCotizacion: number[];
  idsArchivo: number[];
  idsDocumento?: number[];
  nombresAdjuntos: string[];
}): AdjuntoOmni[] {
  const docs = d.idsDocumento ?? [];
  const nombre = (i: number, resguardo: string) => d.nombresAdjuntos[i]?.trim() || resguardo;
  let i = 0;
  const salida: AdjuntoOmni[] = [];
  for (const id of d.idsCotizacion) salida.push({ origen: "cotizacion", id_origen: id, nombre: nombre(i++, `Cotización ${id}`) });
  for (const id of d.idsArchivo) salida.push({ origen: "lead_archivo", id_origen: id, nombre: nombre(i++, `Archivo ${id}`) });
  for (const id of docs) salida.push({ origen: "documento", id_origen: id, nombre: nombre(i++, `Documento ${id}`) });
  return salida;
}

type Canal = { id: string; tipo: string; compartido: boolean; id_vendedor_dueno: number | null };

// Por defecto el WhatsApp oficial (compartido); si no hay, el número de escritorio de quien programa.
export function elegirCanalWhatsapp(canales: Canal[], idVendedor: number): Canal | null {
  const nube = canales.find((c) => c.tipo === "whatsapp_cloud" && c.compartido);
  if (nube) return nube;
  return canales.find((c) => c.tipo === "whatsapp_escritorio" && c.id_vendedor_dueno === idVendedor) ?? null;
}
