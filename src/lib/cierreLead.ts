import { tieneMarca, type Estado } from "@/lib/catalogoEstados";

// Estados que cierran un lead: con ellos sus cotizaciones se resuelven tambien
// (funcion lead_cerrar de la base).
export const cierraLead = (lista: Estado[], codigo: string | null | undefined): boolean =>
  codigo === "client" || tieneMarca(lista, codigo, "perdido");

// Lo que se eligio para las cotizaciones al cerrar el lead.
export interface Cierre {
  aceptada: number | null;
  motivo: number | null;
  rechazarAceptadas: boolean;
}

export interface CotizacionCierre {
  id: number;
  folio: string;
  estado: string;
  neto: number | null;
  moneda: string | null;
  con_pedido: boolean;
}
