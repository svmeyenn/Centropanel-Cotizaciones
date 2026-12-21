import { test } from "node:test";
import assert from "node:assert/strict";
import { adjuntosDeProgramado, elegirCanalWhatsapp } from "./programar.ts";

test("adjuntos: cotizaciones, luego archivos, luego documentos, con su nombre", () => {
  const r = adjuntosDeProgramado({
    idsCotizacion: [10, 11], idsArchivo: [5], idsDocumento: [2],
    nombresAdjuntos: ["COT-10", "COT-11", "plano.pdf", "catalogo.pdf"],
  });
  assert.deepEqual(r.map((a) => [a.origen, a.id_origen, a.nombre]), [
    ["cotizacion", 10, "COT-10"], ["cotizacion", 11, "COT-11"], ["lead_archivo", 5, "plano.pdf"], ["documento", 2, "catalogo.pdf"],
  ]);
});

test("adjuntos: sin nombres usa un resguardo y sin adjuntos devuelve vacío", () => {
  assert.equal(adjuntosDeProgramado({ idsCotizacion: [], idsArchivo: [], nombresAdjuntos: [] }).length, 0);
  assert.equal(adjuntosDeProgramado({ idsCotizacion: [7], idsArchivo: [], nombresAdjuntos: [] })[0].nombre, "Cotización 7");
});

test("canal: prefiere el WhatsApp oficial compartido; si no, el de escritorio propio", () => {
  const nube = { id: "n", tipo: "whatsapp_cloud", compartido: true, id_vendedor_dueno: null };
  const mio = { id: "m", tipo: "whatsapp_escritorio", compartido: false, id_vendedor_dueno: 3 };
  const ajeno = { id: "a", tipo: "whatsapp_escritorio", compartido: false, id_vendedor_dueno: 4 };
  assert.equal(elegirCanalWhatsapp([ajeno, mio, nube], 3)?.id, "n");
  assert.equal(elegirCanalWhatsapp([ajeno, mio], 3)?.id, "m");
  assert.equal(elegirCanalWhatsapp([ajeno], 3), null);
});
