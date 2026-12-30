// Los filtros de la lista de leads, en un solo lugar: los usan la pantalla y el
// cambio masivo de propietario, que tiene que alcanzar exactamente los mismos
// leads que el usuario esta viendo.

import { patronTelefono } from "@/lib/formato";
import { CATALOGO_POR_DEFECTO, estadosParaFiltros } from "@/lib/catalogoEstados";

export interface FiltroLeads {
  q: string;
  estado: string;
  // Correo del propietario; varios separados por coma (una persona puede figurar
  // con mas de uno), o SIN_PROPIETARIO.
  dueno: string;
  linea: string;
  // Solo los de telefono con prefijo de otro pais (ni Chile ni Peru).
  extranjeros?: boolean;
  // Atajos que vienen del inicio: "sin_contactar" o "sin_seguimiento".
  gestion?: string;
  // Antiguedad: contra que fecha se mide y cuantos dias. Lo usa la depuracion.
  campo?: "creado" | "toque";
  dias?: number;
  // Leads en espera del cliente: no cuentan en los pendientes del inicio, y por
  // eso tampoco en estos atajos.
  enEspera?: number[];
  // Solo los marcados con estrella (alto interes): aqui van sus ids, que da la base.
  soloAltoInteres?: number[];
}

export const SIN_PROPIETARIO = "__sin__";

// Dias sin contacto desde los que un lead o una cotizacion entra en "Sin seguimiento". La base usa el
// mismo numero (inicio_gestion y panel_leads).
export const DIAS_SIN_SEGUIMIENTO = 7;


// Lo que depende de los estados que se configuran: donde entra un lead nuevo y
// cuales cuentan como vivos. Quien llama lo saca del catalogo; sin el valen los
// de origen.
export interface EstadosParaFiltros {
  nuevo: string;
  enSeguimiento: string[];
}
const POR_DEFECTO: EstadosParaFiltros = estadosParaFiltros(CATALOGO_POR_DEFECTO);

export const GESTIONES: Record<string, string> = {
  sin_contactar: "Sin contactar",
  sin_seguimiento: "Sin seguimiento (vivos, sin nada comprometido y sin contacto hace mas de 7 dias)",
};

interface Consulta {
  or(filtro: string): Consulta;
  eq(columna: string, valor: string | boolean): Consulta;
  like(columna: string, patron: string): Consulta;
  in(columna: string, valores: string[]): Consulta;
  is(columna: string, valor: null): Consulta;
  lt(columna: string, valor: string): Consulta;
  not(columna: string, operador: string, valor: string): Consulta;
}

export function aplicarFiltrosLeads<T>(consulta: T, f: FiltroLeads, estados: EstadosParaFiltros = POR_DEFECTO): T {
  let c = consulta as unknown as Consulta;
  // Los caracteres que usa el filtro para separar condiciones se sacan del
  // texto buscado: si no, "Perez, Juan" rompe la consulta.
  const busqueda = f.q.replace(/[,()%*]/g, " ").trim();
  if (busqueda) {
    const patron = `%${busqueda}%`;
    const fono = patronTelefono(f.q.trim());
    c = c.or(
      `nombre_completo.ilike.${patron},email.ilike.${patron},telefono.ilike.${patron},empresa.ilike.${patron},campana.ilike.${patron}` +
        (fono ? `,telefono.imatch.${fono}` : "")
    );
  }
  // Un lead con una cotizacion enviada ya es una oportunidad, diga lo que diga
  // el CRM: se filtra y se muestra por el estado efectivo.
  if (f.estado) c = c.eq("estado_efectivo", f.estado);
  if (f.extranjeros) c = c.like("telefono", "+%").not("telefono", "like", "+56%").not("telefono", "like", "+51%");
  if (f.dueno === SIN_PROPIETARIO) c = c.is("propietario_email", null);
  else if (f.dueno.includes(",")) c = c.in("propietario_email", f.dueno.split(",").filter(Boolean));
  else if (f.dueno) c = c.eq("propietario_email", f.dueno);
  if (f.gestion === "sin_contactar") c = c.eq("estado_efectivo", estados.nuevo);
  // Sin seguimiento: vivos, sin nada comprometido y sin contacto hace mas de 7 dias.
  if (f.gestion === "sin_seguimiento") {
    const limite7 = new Date(Date.now() - DIAS_SIN_SEGUIMIENTO * 86400000).toISOString();
    c = c
      .in("estado_efectivo", estados.enSeguimiento)
      .eq("con_compromiso", false)
      .or(`ultimo_toque.is.null,ultimo_toque.lt.${limite7}`);
  }
  if (f.gestion && f.enEspera && f.enEspera.length > 0)
    c = c.not("id_clientify", "in", `(${f.enEspera.join(",")})`);
  if (f.linea === "paneles" || f.linea === "casas") c = c.eq("linea", f.linea);
  // Sin ninguno marcado, el filtro no debe dejar pasar a todos: se pide un id que no existe.
  if (f.soloAltoInteres) c = c.in("id_clientify", f.soloAltoInteres.length > 0 ? f.soloAltoInteres.map(String) : ["-1"]);

  // Antiguedad. "Creado" mira cuando entro el lead; "toque", cuando se le hizo
  // caso por ultima vez --y un lead que nunca se toco cuenta desde que entro--.
  if (f.dias && f.dias > 0) {
    const limite = new Date(Date.now() - f.dias * 86400000).toISOString();
    if (f.campo === "creado") c = c.lt("creado_clientify", limite);
    else c = c.or(`ultimo_toque.lt.${limite},and(ultimo_toque.is.null,creado_clientify.lt.${limite})`);
  }
  return c as unknown as T;
}
