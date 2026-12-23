import { test } from "node:test";
import assert from "node:assert/strict";
import { paisDeTelefono } from "./paisTelefono.ts";

const iso = (t: string, p?: number) => paisDeTelefono(t, p)?.iso ?? null;

test("pais segun el prefijo del telefono", () => {
  assert.equal(iso("+593 99 123 4567"), "EC");
  assert.equal(iso("+1 403 555 0100"), "CA");
  assert.equal(iso("+1 305 555 0100"), "US");
  assert.equal(iso("+56 9 1234 5678"), "CL");
  assert.equal(iso("0057 300 123 4567"), "CO");
  assert.equal(iso("51987654321"), "PE");
  assert.equal(iso("987654321", 2), "PE");
  assert.equal(iso("12345"), null);
});
