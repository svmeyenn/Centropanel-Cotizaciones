// Utilidades puras de la bandeja. Sin imports con "@/" para poder probarlas
// directo con Node (npm test).

// La ventana de respuesta de WhatsApp oficial, Messenger e Instagram se abre con
// el ultimo mensaje del cliente.
export function ventanaAbierta(
  ultimoEntrante: string | null,
  ahora: number = Date.now(),
  horas = 24
): boolean {
  if (!ultimoEntrante) return false;
  const t = Date.parse(ultimoEntrante);
  if (Number.isNaN(t)) return false;
  return ahora - t < horas * 3_600_000;
}

// Minutos que le quedan a la ventana; 0 si ya se cerro.
export function minutosRestantesVentana(
  ultimoEntrante: string | null,
  ahora: number = Date.now(),
  horas = 24
): number {
  if (!ultimoEntrante) return 0;
  const t = Date.parse(ultimoEntrante);
  if (Number.isNaN(t)) return 0;
  const resto = t + horas * 3_600_000 - ahora;
  return resto > 0 ? Math.ceil(resto / 60_000) : 0;
}

// Clave de idempotencia de un envio desde la web: una por intento.
export function claveWeb(): string {
  return "web:" + crypto.randomUUID();
}

// Misma expresion que OPT_OUT de WhatsApp Scheduler (src/core/rules.js) y que
// omni_es_baja en la base.
const BAJA =
  /^\s*(baja|stop|salir|no (me )?(env[ií]en?|enviar|escriban|escribas|mandes|manden)( m[aá]s)?( mensajes)?|no m[aá]s( mensajes)?)\s*[.!]*\s*$/i;

export function esBaja(texto: string | null | undefined): boolean {
  return BAJA.test(texto ?? "");
}

// Hora relativa corta para la lista: "ahora", "hace 5 min", "hace 3 h", "12-12".
export function horaRelativa(iso: string | null, ahora: number = Date.now()): string {
  if (!iso) return "";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const min = Math.floor((ahora - t) / 60_000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  if (min < 24 * 60) return `hace ${Math.floor(min / 60)} h`;
  const d = new Date(t);
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

// Recorta para el extracto de la lista.
export function extracto(texto: string | null | undefined, largo = 80): string {
  const s = (texto ?? "").replace(/\s+/g, " ").trim();
  return s.length <= largo ? s : s.slice(0, largo - 1).trimEnd() + "…";
}
