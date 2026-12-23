// Regiones de Chile y departamentos de Peru. Se guarda el texto tal cual (sin
// tabla ni codigo): los datos antiguos eran texto libre y esta lista los unifica.

export const REGIONES_CL = [
  "Región de Arica y Parinacota",
  "Región de Tarapacá",
  "Región de Antofagasta",
  "Región de Atacama",
  "Región de Coquimbo",
  "Región de Valparaíso",
  "Región Metropolitana de Santiago",
  "Región del Libertador General Bernardo O'Higgins",
  "Región del Maule",
  "Región de Ñuble",
  "Región del Biobío",
  "Región de La Araucanía",
  "Región de Los Ríos",
  "Región de Los Lagos",
  "Región de Aysén del General Carlos Ibáñez del Campo",
  "Región de Magallanes y de la Antártica Chilena",
] as const;

// Se guardan sin "Departamento de": asi los reconoce la base (_pais_del_lead).
export const DEPARTAMENTOS_PE = [
  "Amazonas", "Áncash", "Apurímac", "Arequipa", "Ayacucho", "Cajamarca", "Callao", "Cusco",
  "Huancavelica", "Huánuco", "Ica", "Junín", "La Libertad", "Lambayeque", "Lima", "Loreto",
  "Madre de Dios", "Moquegua", "Pasco", "Piura", "Puno", "San Martín", "Tacna", "Tumbes", "Ucayali",
] as const;

// Nombre corto para tablas angostas (el completo va en el title).
const CORTO_CL: Record<string, string> = {
  "Región del Libertador General Bernardo O'Higgins": "Región de O'Higgins",
  "Región de Aysén del General Carlos Ibáñez del Campo": "Región de Aysén",
  "Región de Magallanes y de la Antártica Chilena": "Región de Magallanes",
  "Región Metropolitana de Santiago": "Región Metropolitana",
};

export const regionCorta = (r: string | null | undefined): string => (r ? (CORTO_CL[r] ?? r) : "");

// "chile" -> CL, "peru" -> PE; id_pais de la base: 1 Chile, 2 Peru.
export const regionesDePais = (idPais: number | null | undefined): readonly string[] =>
  idPais === 2 ? DEPARTAMENTOS_PE : REGIONES_CL;

export const etiquetaRegion = (idPais: number | null | undefined) =>
  idPais === 2 ? "Departamento" : "Región";

const clave = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_\-.,]+/g, " ")
    .replace(/['’`´]/g, "")
    .replace(/\s+/g, " ")
    .trim();

// Quita "region (de/del/de la/de los)" o "departamento de" al comienzo.
const sinPrefijo = (c: string) =>
  c.replace(/^(region|departamento)\s+(de la |de los |de las |del |de )?/, "").trim();

const ALIAS: Record<string, string> = {
  rm: "Región Metropolitana de Santiago",
  metropolitana: "Región Metropolitana de Santiago",
  "metropolitana de santiago": "Región Metropolitana de Santiago",
  metropolitada: "Región Metropolitana de Santiago",
  santiago: "Región Metropolitana de Santiago",
  ohiggins: "Región del Libertador General Bernardo O'Higgins",
  ohiggings: "Región del Libertador General Bernardo O'Higgins",
  "libertador general bernardo ohiggins": "Región del Libertador General Bernardo O'Higgins",
  valparaiso: "Región de Valparaíso",
  arica: "Región de Arica y Parinacota",
  "arica y parinacota": "Región de Arica y Parinacota",
  tarapaca: "Región de Tarapacá",
  antofagasta: "Región de Antofagasta",
  atacama: "Región de Atacama",
  coquimbo: "Región de Coquimbo",
  maule: "Región del Maule",
  nuble: "Región de Ñuble",
  nible: "Región de Ñuble",
  biobio: "Región del Biobío",
  "bio bio": "Región del Biobío",
  araucania: "Región de La Araucanía",
  "la araucania": "Región de La Araucanía",
  aracucania: "Región de La Araucanía",
  "los rios": "Región de Los Ríos",
  "los lagos": "Región de Los Lagos",
  aysen: "Región de Aysén del General Carlos Ibáñez del Campo",
  aisen: "Región de Aysén del General Carlos Ibáñez del Campo",
  "aysen del general carlos ibanez del campo": "Región de Aysén del General Carlos Ibáñez del Campo",
  magallanes: "Región de Magallanes y de la Antártica Chilena",
  "magallanes y de la antartica chilena": "Región de Magallanes y de la Antártica Chilena",
  "magallanes y la antartica chilena": "Región de Magallanes y de la Antártica Chilena",
  cuzco: "Cusco",
};

const MAPA: Map<string, string> = (() => {
  const m = new Map<string, string>();
  for (const r of [...REGIONES_CL, ...DEPARTAMENTOS_PE]) {
    m.set(clave(r), r);
    m.set(sinPrefijo(clave(r)), r);
  }
  for (const [k, v] of Object.entries(ALIAS)) m.set(k, v);
  return m;
})();

// Devuelve el nombre canonico, o null si no se reconoce. Coincidencia exacta,
// sin busqueda aproximada: mejor dejar un valor sin tocar que asignarlo mal.
export function reconocerRegion(valor: string | null | undefined): string | null {
  if (!valor) return null;
  const c = clave(valor);
  return MAPA.get(c) ?? MAPA.get(sinPrefijo(c)) ?? null;
}

// Canonico si se reconoce; si no, el texto original (recortado), o null si viene vacio.
export function normalizarRegion(valor: string | null | undefined): string | null {
  const t = (valor ?? "").trim();
  if (!t) return null;
  return reconocerRegion(t) ?? t;
}

// Para generar la migracion de datos (tabla clave -> nombre canonico).
export const EQUIVALENCIAS_REGION: ReadonlyMap<string, string> = MAPA;
