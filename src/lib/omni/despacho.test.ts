import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { clasificarError, enviarFila, type FilaSalida, type DepsEnvio } from "./despachoNucleo.ts";
import { ErrorMeta, sincronizarPlantillas } from "./whatsappCloud.ts";

const deps: DepsEnvio = {
  urlFirmada: async (b, r) => `https://firmada.test/${b}/${r}?t=1`,
  tokenPagina: async (id) => (id === "pag1" ? "TOKEN_PAGINA" : null),
  graphVersion: "v99.0",
};

const fila = (o: Partial<FilaSalida> = {}): FilaSalida => ({
  id_salida: "s1", id_mensaje: "m1", id_canal: "c1", tipo_canal: "whatsapp_cloud", externo: {}, destino: "56911112222",
  tipo: "texto", cuerpo: "Hola", plantilla: null, adjuntos: [], meta: {}, ids_cotizacion: [], intentos: 1, ...o,
});

type Llamada = { url: string; init: RequestInit };
let llamadas: Llamada[] = [];
const original = globalThis.fetch;

function simular(respuestas: { status: number; body: unknown }[]) {
  llamadas = [];
  let i = 0;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    llamadas.push({ url: String(url), init });
    const r = respuestas[Math.min(i++, respuestas.length - 1)];
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

beforeEach(() => {
  process.env.WA_CLOUD_TOKEN = "TOKEN_WA";
  process.env.WA_CLOUD_PHONE_ID = "123";
  process.env.WA_CLOUD_WABA_ID = "waba9";
  process.env.META_GRAPH_VERSION = "v99.0";
});
afterEach(() => { globalThis.fetch = original; });

test("200 -> enviado, con el wamid y sin secretos en la URL", async () => {
  simular([{ status: 200, body: { messages: [{ id: "wamid.AAA" }] } }]);
  const r = await enviarFila(fila(), deps);
  assert.deepEqual(r, { estado: "enviado", idExterno: "wamid.AAA", partes: ["wamid.AAA"] });
  assert.equal(llamadas[0].url, "https://graph.facebook.com/v99.0/123/messages");
  assert.equal((llamadas[0].init.headers as Record<string, string>).Authorization, "Bearer TOKEN_WA");
  assert.deepEqual(JSON.parse(String(llamadas[0].init.body)), { messaging_product: "whatsapp", to: "56911112222", type: "text", text: { body: "Hola", preview_url: false } });
});

test("500 -> reintentar", async () => {
  simular([{ status: 500, body: { error: { message: "Error interno" } } }]);
  const r = await enviarFila(fila(), deps);
  assert.equal(r.estado, "reintentar");
});

test("error de red -> reintentar", async () => {
  globalThis.fetch = (async () => { throw new TypeError("fetch failed"); }) as typeof fetch;
  const r = await enviarFila(fila(), deps);
  assert.equal(r.estado, "reintentar");
});

test("400 con codigo 131047 -> fallido con el texto de ventana", async () => {
  simular([{ status: 400, body: { error: { message: "Re-engagement message", code: 131047 } } }]);
  const r = await enviarFila(fila(), deps);
  assert.deepEqual(r, { estado: "fallido", error: "Fuera de la ventana de 24 horas: usa una plantilla." });
});

test("400 de politica (permisos) no se reintenta", async () => {
  simular([{ status: 403, body: { error: { message: "Sin permiso", code: 10 } } }]);
  assert.equal((await enviarFila(fila(), deps)).estado, "fallido");
});

test("limite de velocidad (429) se reintenta", () => {
  assert.equal(clasificarError(new ErrorMeta("Demasiadas", 429, 130429)).estado, "reintentar");
});

test("sin configurar: no sale nada y queda fallido con motivo claro", async () => {
  delete process.env.WA_CLOUD_TOKEN;
  simular([{ status: 200, body: {} }]);
  const r = await enviarFila(fila(), deps);
  assert.equal(r.estado, "fallido");
  assert.equal(llamadas.length, 0);
});

test("documento adjunto: URL firmada, nombre y leyenda; texto va de leyenda", async () => {
  simular([{ status: 200, body: { messages: [{ id: "wamid.DOC" }] } }]);
  const r = await enviarFila(fila({ adjuntos: [{ id: "a1", nombre: "COT-10.pdf", mime: "application/pdf", bucket: "omni-adjuntos-sandbox", ruta: "c/m/COT-10.pdf" }] }), deps);
  assert.equal(r.estado, "enviado");
  const b = JSON.parse(String(llamadas[0].init.body));
  assert.equal(b.type, "document");
  assert.equal(b.document.link, "https://firmada.test/omni-adjuntos-sandbox/c/m/COT-10.pdf?t=1");
  assert.equal(b.document.filename, "COT-10.pdf");
  assert.equal(b.document.caption, "Hola");
});

test("plantilla: lleva nombre, idioma y variables", async () => {
  simular([{ status: 200, body: { messages: [{ id: "wamid.T" }] } }]);
  await enviarFila(fila({ tipo: "plantilla", plantilla: "seguimiento", meta: { variables: ["Ana", "Luis"] } }), deps);
  const b = JSON.parse(String(llamadas[0].init.body));
  assert.equal(b.template.name, "seguimiento");
  assert.equal(b.template.language.code, "es_CL");
  assert.deepEqual(b.template.components[0].parameters.map((p: { text: string }) => p.text), ["Ana", "Luis"]);
});

test("Messenger: RESPONSE normal y MESSAGE_TAG con etiqueta HUMAN_AGENT", async () => {
  simular([{ status: 200, body: { message_id: "mid.1" } }]);
  const f = fila({ tipo_canal: "messenger", externo: { page_id: "pag1" }, destino: "PSID1" });
  assert.equal((await enviarFila(f, deps)).estado, "enviado");
  assert.equal(JSON.parse(String(llamadas[0].init.body)).messaging_type, "RESPONSE");
  assert.equal(llamadas[0].url, "https://graph.facebook.com/v99.0/pag1/messages");
  await enviarFila({ ...f, meta: { etiqueta_meta: "HUMAN_AGENT" } }, deps);
  const b = JSON.parse(String(llamadas[1].init.body));
  assert.equal(b.messaging_type, "MESSAGE_TAG");
  assert.equal(b.tag, "HUMAN_AGENT");
});

test("Messenger sin permiso de pagina -> fallido; correo aun no habilitado -> fallido", async () => {
  const sin = await enviarFila(fila({ tipo_canal: "instagram", externo: { page_id: "otra" } }), deps);
  assert.equal(sin.estado, "fallido");
  const correo = await enviarFila(fila({ tipo_canal: "correo" }), deps);
  assert.equal(correo.estado, "fallido");
});

test("sincronizarPlantillas cuenta las variables del cuerpo", async () => {
  simular([{ status: 200, body: { data: [{ name: "seg", language: "es_CL", category: "UTILITY", status: "APPROVED", components: [{ type: "BODY", text: "Hola {{1}}, te escribe {{2}}" }] }] } }]);
  const p = await sincronizarPlantillas();
  assert.deepEqual(p, [{ nombre: "seg", idioma: "es_CL", categoria: "UTILITY", estado: "APPROVED", variables: 2 }]);
  assert.ok(llamadas[0].url.includes("/waba9/message_templates"));
});
