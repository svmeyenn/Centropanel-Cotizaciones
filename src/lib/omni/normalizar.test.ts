import { test } from "node:test";
import assert from "node:assert/strict";
import { ventanaAbierta, minutosRestantesVentana, esBaja, claveWeb, horaRelativa, extracto } from "./normalizar.ts";

const AHORA = Date.parse("2026-12-20T12:00:00Z");
const hace = (h: number) => new Date(AHORA - h * 3_600_000).toISOString();

test("ventana abierta a 23 h y cerrada a 25 h", () => {
  assert.equal(ventanaAbierta(hace(23), AHORA), true);
  assert.equal(ventanaAbierta(hace(25), AHORA), false);
  assert.equal(ventanaAbierta(null, AHORA), false);
  assert.equal(ventanaAbierta("basura", AHORA), false);
});

test("ventana de 7 dias para Messenger con permiso human_agent", () => {
  assert.equal(ventanaAbierta(hace(48), AHORA, 24 * 7), true);
  assert.equal(ventanaAbierta(hace(24 * 8), AHORA, 24 * 7), false);
});

test("minutos restantes de la ventana", () => {
  assert.equal(minutosRestantesVentana(hace(23), AHORA), 60);
  assert.equal(minutosRestantesVentana(hace(25), AHORA), 0);
  assert.equal(minutosRestantesVentana(null, AHORA), 0);
});

test("esBaja igual que la base y WhatsApp Scheduler", () => {
  assert.equal(esBaja("No me escriban más."), true);
  assert.equal(esBaja("BAJA"), true);
  assert.equal(esBaja("  stop!  "), true);
  assert.equal(esBaja("no me escriban más hasta marzo"), false);
  assert.equal(esBaja("quiero cotizar"), false);
  assert.equal(esBaja(null), false);
});

test("claveWeb es unica y lleva el prefijo web:", () => {
  const a = claveWeb();
  assert.match(a, /^web:[0-9a-f-]{36}$/);
  assert.notEqual(a, claveWeb());
});

test("horaRelativa y extracto", () => {
  assert.equal(horaRelativa(new Date(AHORA - 5 * 60_000).toISOString(), AHORA), "hace 5 min");
  assert.equal(horaRelativa(hace(3), AHORA), "hace 3 h");
  assert.equal(horaRelativa(null, AHORA), "");
  assert.equal(extracto("a".repeat(100)).length, 80);
  assert.equal(extracto("hola   mundo"), "hola mundo");
});
