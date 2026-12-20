// Tipos de la bandeja omnicanal. Los nombres y las uniones calcan el SQL de
// supabase/omni/0001_base.sql: si cambia uno, cambia el otro.

export type CanalTipo =
  | "whatsapp_escritorio"
  | "whatsapp_cloud"
  | "correo"
  | "messenger"
  | "instagram"
  | "formulario_meta"
  | "formulario_web"
  | "llamada"
  | "nota";

export type EstadoConversacion = "abierta" | "pendiente" | "resuelta" | "pospuesta";
export type Direccion = "entrante" | "saliente" | "interno";
export type TipoMensaje =
  | "texto" | "imagen" | "video" | "audio" | "documento" | "sticker" | "ubicacion"
  | "contacto" | "plantilla" | "reaccion" | "formulario" | "llamada" | "nota" | "sistema";
export type AutorTipo = "cliente" | "vendedor" | "asistente" | "sistema";
export type EstadoMensaje =
  | "recibido" | "borrador" | "en_cola" | "enviado" | "entregado" | "leido"
  | "fallido" | "desconocido" | "cancelado";
export type EstadoIdentidad = "resuelta" | "ambigua" | "sin_lead";
export type CanalBaja = "whatsapp" | "correo" | "messenger" | "instagram" | "todos";

export const ETIQUETA_CANAL: Record<CanalTipo, string> = {
  whatsapp_escritorio: "WhatsApp",
  whatsapp_cloud: "WhatsApp oficial",
  correo: "Correo",
  messenger: "Messenger",
  instagram: "Instagram",
  formulario_meta: "Formulario Meta",
  formulario_web: "Formulario web",
  llamada: "Llamada",
  nota: "Nota",
};

export const ETIQUETA_ESTADO_CONV = {
  abierta: "Abierta",
  pendiente: "Esperando al cliente",
  resuelta: "Resuelta",
  pospuesta: "Pospuesta",
} as const;

export const ETIQUETA_ENTREGA = {
  borrador: "Borrador",
  en_cola: "Por enviar",
  enviado: "Enviado",
  entregado: "Entregado",
  leido: "Leído",
  fallido: "No se envió",
  desconocido: "Sin confirmar",
  cancelado: "Cancelado",
  recibido: "",
} as const;

export interface OmniCanal {
  id: string;
  tipo: CanalTipo;
  nombre: string;
  identificador: string;
  id_pais: number;
  id_vendedor_dueno: number | null;
  compartido: boolean;
  captura_desconocidos: boolean;
  id_agente: string | null;
  activo: boolean;
}

export interface OmniIdentidad {
  id: string;
  tipo: "telefono" | "email" | "psid" | "igsid";
  valor: string;
  id_clientify: number | null;
  estado: EstadoIdentidad;
  candidatos: number[];
  nombre_visible: string | null;
}

export interface OmniConversacion {
  id: string;
  id_canal: string;
  id_identidad: string;
  id_clientify: number | null;
  id_pais: number;
  estado: EstadoConversacion;
  pospuesta_hasta: string | null;
  id_asignado: number | null;
  ultimo_mensaje_en: string | null;
  ultimo_entrante_en: string | null;
  ultimo_saliente_en: string | null;
  primera_respuesta_en: string | null;
  no_leidos: number;
}

export interface OmniAdjunto {
  id: string;
  id_mensaje: string;
  nombre: string;
  mime: string;
  tamano: number | null;
  bucket: string | null;
  ruta: string | null;
  origen: "canal" | "cotizacion" | "lead_archivo" | "documento";
  id_origen: number | null;
}

export interface OmniMensaje {
  id: string;
  id_conversacion: string;
  clave: string;
  direccion: Direccion;
  tipo: TipoMensaje;
  cuerpo: string | null;
  autor_tipo: AutorTipo;
  id_autor: number | null;
  estado: EstadoMensaje;
  error: string | null;
  plantilla: string | null;
  ids_cotizacion: number[];
  ocurrido_en: string;
  meta: Record<string, unknown>;
}

// Lo que la lista de la bandeja necesita por fila.
export interface FilaBandeja {
  id: string;
  canal: CanalTipo;
  nombreCanal: string;
  contacto: string; // nombre del lead, o nombre visible, o el valor (teléfono / correo)
  idLead: number | null;
  empresa: string | null;
  estado: EstadoConversacion;
  idAsignado: number | null;
  noLeidos: number;
  extracto: string;
  ultimoEn: string | null;
}

export interface MensajeVista extends OmniMensaje {
  adjuntos: OmniAdjunto[];
}

export interface DetalleConversacion extends OmniConversacion {
  canal: Pick<OmniCanal, "id" | "tipo" | "nombre" | "id_vendedor_dueno" | "compartido" | "id_agente">;
  identidad: Pick<OmniIdentidad, "id" | "tipo" | "valor" | "estado" | "candidatos" | "nombre_visible">;
  contacto: string;
  baja: { canal: CanalBaja; desde: string } | null;
  agente: { equipo: string; ultimoLatido: string } | null;
}

export interface AdjuntoPedido {
  origen: "cotizacion" | "lead_archivo" | "documento" | "canal";
  idOrigen?: number;
  nombre: string;
  mime?: string;
  bucket?: string;
  ruta?: string;
}
