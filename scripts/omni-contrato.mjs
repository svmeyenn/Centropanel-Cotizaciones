// Prueba de contrato de la bandeja contra SANDBOX. Nunca corre contra public.
// Uso: NEXT_PUBLIC_DB_SCHEMA=sandbox NEXT_PUBLIC_SUPABASE_URL=... NEXT_PUBLIC_SUPABASE_ANON_KEY=...
//      OMNI_PRUEBA_EMAIL=... OMNI_PRUEBA_CLAVE=... node scripts/omni-contrato.mjs
// (el usuario de prueba es un vendedor del sandbox; las claves las define Stephan, no van en el repositorio)
import { createClient } from "@supabase/supabase-js";

if (process.env.NEXT_PUBLIC_DB_SCHEMA !== "sandbox") {
  console.error("Aborta: NEXT_PUBLIC_DB_SCHEMA debe ser sandbox.");
  process.exit(1);
}
const { NEXT_PUBLIC_SUPABASE_URL: url, NEXT_PUBLIC_SUPABASE_ANON_KEY: anon, OMNI_PRUEBA_EMAIL: email, OMNI_PRUEBA_CLAVE: clave } = process.env;
if (!url || !anon || !email || !clave) { console.error("Faltan variables de entorno."); process.exit(1); }

const sb = createClient(url, anon, { db: { schema: "sandbox" } });
const { error: eAuth } = await sb.auth.signInWithPassword({ email, password: clave });
if (eAuth) { console.error("Login:", eAuth.message); process.exit(1); }

let fallas = 0;
const ok = (c, m) => { console.log(c ? "ok   " : "FALLA", m); if (!c) fallas++; };

const { data: convs, error } = await sb.from("omni_conversaciones").select("id, id_canal, estado").limit(1);
ok(!error, "listar conversaciones (RLS)");
if (convs?.[0]) {
  const id = convs[0].id;
  const clave1 = "web:contrato-" + Date.now();
  const a = await sb.rpc("omni_encolar", { p_conversacion: id, p_clave: clave1, p_cuerpo: "prueba de contrato" });
  const b = await sb.rpc("omni_encolar", { p_conversacion: id, p_clave: clave1, p_cuerpo: "prueba de contrato" });
  ok(!a.error && a.data === b.data, "enviar es idempotente por clave");
  const c = await sb.rpc("omni_cambiar_estado", { p_conv: id, p_estado: "pendiente" });
  ok(!c.error, "cambiar estado");
  if (a.data) { const x = await sb.rpc("omni_cancelar", { p_mensaje: a.data }); ok(!x.error, "cancelar lo encolado"); }
} else console.log("Sin conversaciones en sandbox: cargar semilla (WP-X2).");
const ins = await sb.from("omni_mensajes").insert({}).select();
ok(!!ins.error, "insert directo en omni_mensajes rechazado");
process.exit(fallas ? 1 : 0);
