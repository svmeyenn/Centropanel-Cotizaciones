import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { bandejaActiva, salidaWebActiva } from "@/lib/omni/flags";
import { ETIQUETA_CANAL, ETIQUETA_ESTADO_CONV, type CanalTipo, type EstadoConversacion } from "@/lib/omni/tipos";
import AccionesLead360, { type CanalElegible } from "./AccionesLead360";

export type FiltroLinea = "todo" | "mensajes" | "compromisos" | "cotizaciones";
const FILTROS: { valor: FiltroLinea; texto: string }[] = [
  { valor: "todo", texto: "Todo" },
  { valor: "mensajes", texto: "Mensajes" },
  { valor: "compromisos", texto: "Compromisos" },
  { valor: "cotizaciones", texto: "Cotizaciones" },
];
// Cotizaciones = lo que quedo anotado al enviarlas (actividad con canal) y lo programado.
const CLASES: Record<FiltroLinea, string[] | null> = {
  todo: null,
  mensajes: ["mensaje"],
  compromisos: ["compromiso"],
  cotizaciones: ["actividad", "programado"],
};
const POR_PAGINA = 50;

type Fila = { cuando: string; clase: string; canal: string | null; direccion: string | null; texto: string | null; estado: string | null; ref_conversacion: string | null };

const hora = new Intl.DateTimeFormat("es-CL", { dateStyle: "short", timeStyle: "short", timeZone: "America/Santiago" });

// Ficha 360: canales del contacto, conversaciones y linea de tiempo unica del lead.
// Solo existe con el interruptor de la bandeja encendido.
export default async function Lead360({
  idLead,
  puedeEscribir,
  filtro,
  cantidad,
  base,
}: {
  idLead: number;
  puedeEscribir: boolean;
  filtro: FiltroLinea;
  cantidad: number;
  base: string;
}) {
  if (!(await bandejaActiva())) return null;
  const sb = (await createClient()) as unknown as SupabaseClient;
  const clases = CLASES[filtro];
  let q = sb
    .from("v_omni_linea_tiempo")
    .select("cuando, clase, canal, direccion, texto, estado, ref_conversacion")
    .eq("id_clientify", idLead)
    .order("cuando", { ascending: false })
    .limit(cantidad + 1);
  if (clases) q = q.in("clase", clases);

  const [linea, convs, idens, canales, salidaWeb] = await Promise.all([
    q,
    sb.from("omni_conversaciones")
      .select("id, estado, ultimo_mensaje_en, no_leidos, id_asignado, omni_canales(tipo, nombre)")
      .eq("id_clientify", idLead)
      .order("ultimo_mensaje_en", { ascending: false, nullsFirst: false }),
    sb.from("omni_identidades").select("id, tipo, valor, estado").eq("id_clientify", idLead),
    sb.from("omni_canales").select("id, tipo, nombre, compartido, id_vendedor_dueno").eq("activo", true)
      .in("tipo", ["whatsapp_cloud", "whatsapp_escritorio", "correo"]),
    salidaWebActiva(),
  ]);

  const filas = ((linea.data ?? []) as Fila[]);
  const hayMas = filas.length > cantidad;
  const pagina = filas.slice(0, cantidad);
  const uno = <T,>(x: T | T[] | null): T | null => (Array.isArray(x) ? (x[0] ?? null) : x);

  const elegibles: CanalElegible[] = ((canales.data ?? []) as { id: string; tipo: CanalTipo; nombre: string; compartido: boolean }[]).map((c) => ({
    id: c.id,
    etiqueta: c.tipo === "whatsapp_cloud" ? "Por WhatsApp oficial" : c.tipo === "correo" ? `Por correo (${c.nombre})` : `Por WhatsApp de ${c.nombre}`,
  }));

  return (
    <section id="conversaciones-360" className="bg-white border border-gray-200 rounded overflow-hidden scroll-mt-4">
      <h2 className="bg-verde text-white px-3 py-1.5 text-xs font-semibold tracking-wide flex items-center justify-between">
        <span>CONVERSACIONES</span>
      </h2>

      <AccionesLead360 idLead={idLead} canales={elegibles} puedeEscribir={puedeEscribir} salidaWeb={salidaWeb} />

      {((idens.data ?? []) as { id: string; tipo: string; valor: string; estado: string }[]).length > 0 && (
        <div className="px-3 py-2 border-b border-gray-100 text-xs text-gray-700 flex flex-wrap gap-x-4 gap-y-1">
          {((idens.data ?? []) as { id: string; tipo: string; valor: string }[]).map((i) => (
            <span key={i.id}><span className="text-gray-500">{i.tipo === "telefono" ? "Teléfono" : i.tipo === "email" ? "Correo" : i.tipo}:</span> {i.valor}</span>
          ))}
        </div>
      )}

      {((convs.data ?? []) as unknown[]).length > 0 && (
        <ul className="divide-y divide-gray-100 border-b border-gray-100">
          {((convs.data ?? []) as { id: string; estado: EstadoConversacion; ultimo_mensaje_en: string | null; no_leidos: number; omni_canales: { tipo: CanalTipo; nombre: string } | { tipo: CanalTipo; nombre: string }[] }[]).map((c) => {
            const k = uno(c.omni_canales);
            return (
              <li key={c.id} className="px-3 py-1.5 text-xs flex items-center justify-between gap-2">
                <Link href={`/bandeja?c=${c.id}`} className="text-verde font-medium hover:underline">
                  {k ? ETIQUETA_CANAL[k.tipo] : "Canal"}{k?.nombre ? ` · ${k.nombre}` : ""}
                </Link>
                <span className="text-gray-500">
                  {ETIQUETA_ESTADO_CONV[c.estado]}
                  {c.no_leidos > 0 ? ` · ${c.no_leidos} sin leer` : ""}
                  {c.ultimo_mensaje_en ? ` · ${hora.format(new Date(c.ultimo_mensaje_en))}` : ""}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      <nav aria-label="Filtrar la línea de tiempo" className="px-3 py-1.5 border-b border-gray-100 flex gap-1 text-xs">
        {FILTROS.map((f) => (
          <Link
            key={f.valor}
            href={`${base}?tl=${f.valor}#conversaciones-360`}
            scroll={false}
            aria-current={f.valor === filtro ? "true" : undefined}
            className={`px-2 py-0.5 rounded border ${f.valor === filtro ? "bg-verde text-white border-verde" : "border-gray-300 text-gray-700 hover:bg-gray-50"}`}
          >
            {f.texto}
          </Link>
        ))}
      </nav>

      {pagina.length === 0 ? (
        <p className="px-3 py-3 text-xs text-gray-500">Todavía no hay mensajes con este lead en la Bandeja.</p>
      ) : (
        <ol className="divide-y divide-gray-100">
          {pagina.map((f, i) => (
            <li key={`${f.cuando}-${i}`} className="px-3 py-1.5 text-xs">
              <div className="flex items-center gap-2 text-[11px] text-gray-500">
                <span className="tabular-nums">{hora.format(new Date(f.cuando))}</span>
                <span>
                  {f.clase === "mensaje"
                    ? `${f.canal && f.canal in ETIQUETA_CANAL ? ETIQUETA_CANAL[f.canal as CanalTipo] : f.canal} · ${f.direccion === "entrante" ? "Recibido" : f.direccion === "saliente" ? "Enviado" : "Interno"}`
                    : f.clase === "compromiso" ? "Compromiso" : f.clase === "programado" ? "Programado" : "Registro"}
                </span>
                {f.estado && f.clase !== "mensaje" && <span>· {f.estado}</span>}
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-gray-800">{f.texto}</p>
            </li>
          ))}
        </ol>
      )}
      {hayMas && (
        <div className="px-3 py-2 border-t border-gray-100">
          <Link href={`${base}?tl=${filtro}&n=${cantidad + POR_PAGINA}#conversaciones-360`} scroll={false} className="text-xs text-verde hover:underline">
            Ver más antiguos
          </Link>
        </div>
      )}
    </section>
  );
}

export const POR_PAGINA_LINEA = POR_PAGINA;
