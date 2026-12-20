"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ES_SANDBOX } from "@/lib/supabase/esquema";
import type { AdjuntoPedido } from "@/lib/omni/tipos";

const BUCKET_OMNI = ES_SANDBOX ? "omni-adjuntos-sandbox" : "omni-adjuntos";

type Opcion = { clave: string; titulo: string; detalle: string; pedido: AdjuntoPedido };

// Que se puede adjuntar: cotizaciones del lead, sus archivos, documentos
// comerciales activos y un archivo del computador.
export default function SelectorAdjuntos({
  idLead,
  idConversacion,
  elegidos,
  onCambio,
}: {
  idLead: number | null;
  idConversacion: string;
  elegidos: AdjuntoPedido[];
  onCambio: (a: AdjuntoPedido[]) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [opciones, setOpciones] = useState<Opcion[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    let vivo = true;
    (async () => {
      setCargando(true);
      setError(null);
      const sb = createClient();
      const lista: Opcion[] = [];
      try {
        if (idLead != null) {
          const { data: cots } = await sb.rpc("clientify_cotizaciones_de", { p_contacto: idLead });
          for (const c of (cots ?? []) as { id_cotizacion: number; folio: string; estado: string }[])
            lista.push({ clave: `c${c.id_cotizacion}`, titulo: `Cotización ${c.folio}`, detalle: c.estado, pedido: { origen: "cotizacion", idOrigen: c.id_cotizacion, nombre: `${c.folio}.pdf`, mime: "application/pdf" } });
          const { data: arch } = await sb.from("lead_archivos").select("id, nombre, tipo_mime").eq("id_clientify", idLead).order("creado_en", { ascending: false }).limit(30);
          for (const a of (arch ?? []) as { id: number; nombre: string; tipo_mime: string | null }[])
            lista.push({ clave: `a${a.id}`, titulo: a.nombre, detalle: "Archivo del lead", pedido: { origen: "lead_archivo", idOrigen: a.id, nombre: a.nombre, mime: a.tipo_mime ?? undefined } });
        }
        const { data: docs } = await sb.from("documentos_comerciales").select("id, nombre, tipo_mime").eq("activo", true).order("nombre").limit(50);
        for (const d of (docs ?? []) as { id: number; nombre: string; tipo_mime: string | null }[])
          lista.push({ clave: `d${d.id}`, titulo: d.nombre, detalle: "Documento comercial", pedido: { origen: "documento", idOrigen: d.id, nombre: d.nombre, mime: d.tipo_mime ?? undefined } });
      } catch {
        if (vivo) setError("No se pudo cargar la lista de adjuntos.");
      }
      if (vivo) {
        setOpciones(lista);
        setCargando(false);
      }
    })();
    return () => {
      vivo = false;
    };
  }, [abierto, idLead]);

  const esta = (o: Opcion) => elegidos.some((e) => e.origen === o.pedido.origen && e.idOrigen === o.pedido.idOrigen);
  const alternar = (o: Opcion) =>
    onCambio(esta(o) ? elegidos.filter((e) => !(e.origen === o.pedido.origen && e.idOrigen === o.pedido.idOrigen)) : [...elegidos, o.pedido]);

  async function subir(f: File | undefined) {
    if (!f) return;
    setError(null);
    const ruta = `${idConversacion}/subidas/${crypto.randomUUID()}-${f.name.replace(/[^\w.\- ]/g, "_")}`;
    const { error: e } = await createClient().storage.from(BUCKET_OMNI).upload(ruta, f, { contentType: f.type || undefined });
    if (e) return setError("No se pudo subir el archivo: " + e.message);
    onCambio([...elegidos, { origen: "canal", nombre: f.name, mime: f.type || undefined, bucket: BUCKET_OMNI, ruta }]);
  }

  return (
    <div className="relative">
      <button type="button" aria-expanded={abierto} onClick={() => setAbierto(!abierto)} className="border border-gris-suave bg-white text-xs font-semibold px-2.5 py-1.5 rounded hover:bg-crema">
        Adjuntar{elegidos.length > 0 ? ` (${elegidos.length})` : ""}
      </button>
      {abierto && (
        <div role="dialog" aria-label="Adjuntar" className="absolute bottom-full mb-1 left-0 z-20 w-80 max-h-72 overflow-auto bg-white border border-gris-suave rounded shadow-lg p-2 text-sm">
          {cargando && <p className="text-gris text-xs p-2">Cargando…</p>}
          {error && <p className="text-red-700 text-xs p-2">{error}</p>}
          {!cargando && opciones.length === 0 && <p className="text-gris text-xs p-2">No hay nada para adjuntar.</p>}
          <ul>
            {opciones.map((o) => (
              <li key={o.clave}>
                <label className="flex items-start gap-2 p-1.5 rounded hover:bg-crema cursor-pointer">
                  <input type="checkbox" checked={esta(o)} onChange={() => alternar(o)} className="mt-1" />
                  <span>
                    <span className="block font-semibold text-xs">{o.titulo}</span>
                    <span className="block text-[11px] text-gris">{o.detalle}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <label className="block mt-2 border-t border-gris-suave pt-2 text-xs font-semibold text-verde cursor-pointer">
            Subir archivo
            <input type="file" className="sr-only" onChange={(e) => { void subir(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
        </div>
      )}
    </div>
  );
}
