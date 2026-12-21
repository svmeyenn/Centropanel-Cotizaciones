"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import ListaConversaciones from "@/components/omni/ListaConversaciones";
import HiloConversacion from "@/components/omni/HiloConversacion";
import Compositor from "@/components/omni/Compositor";
import { useOmniEnVivo, type EventoOmni } from "@/components/omni/useOmniEnVivo";
import {
  abrirConversacion, asignarConversacion, cambiarEstadoConversacion, cancelarMensaje, listarConversaciones,
  marcarLeida, reintentarMensaje,
} from "@/app/bandeja/acciones";
import {
  ETIQUETA_CANAL, ETIQUETA_ESTADO_CONV, type CanalTipo, type DetalleConversacion, type EstadoConversacion,
  type FilaBandeja, type MensajeVista,
} from "@/lib/omni/tipos";

type Vista = "mias" | "sin_asignar" | "todas";

// Pantalla de la bandeja: lista, hilo y compositor. En el celular se ve una
// columna a la vez.
export default function Bandeja({
  yo,
  puedeVerTodas,
  salidaWeb,
  vendedores,
  filasIniciales,
  hayMasInicial,
  abrirId,
}: {
  yo: { id: number; nombre: string; cargo: string | null; email: string; telefono: string | null };
  puedeVerTodas: boolean;
  salidaWeb: boolean;
  vendedores: { id: number; nombre: string }[];
  filasIniciales: FilaBandeja[];
  hayMasInicial: boolean;
  // Conversacion que se abre al entrar (viene de la ficha del lead: /bandeja?c=<id>).
  abrirId?: string;
}) {
  const [vista, setVista] = useState<Vista>("mias");
  const [estado, setEstado] = useState<EstadoConversacion | "">("abierta");
  const [canal, setCanal] = useState<CanalTipo | "">("");
  const [q, setQ] = useState("");
  const [filas, setFilas] = useState(filasIniciales);
  const [hayMas, setHayMas] = useState(hayMasInicial);
  const [cargando, setCargando] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [conv, setConv] = useState<DetalleConversacion | null>(null);
  const [mensajes, setMensajes] = useState<MensajeVista[]>([]);
  const [hayMasMsgs, setHayMasMsgs] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, empezar] = useTransition();
  const [sinVivo, setSinVivo] = useState(false);
  const primera = useRef(true);
  const selRef = useRef<string | null>(null);
  selRef.current = sel;
  const nombres = Object.fromEntries(vendedores.map((v) => [v.id, v.nombre]));

  const cargarLista = useCallback(
    async (mas = false) => {
      setCargando(true);
      const r = await listarConversaciones({
        vista, estado: estado || undefined, canal: canal || undefined, q: q || undefined,
        antesDe: mas ? filas[filas.length - 1]?.ultimoEn ?? undefined : undefined,
      });
      setCargando(false);
      if (!r.ok) return setError(r.mensaje);
      setError(null);
      setFilas((prev) => (mas ? [...prev, ...r.filas] : r.filas));
      setHayMas(r.hayMas);
    },
    [vista, estado, canal, q, filas]
  );

  // Cambia el filtro: se vuelve a pedir la lista (la primera carga ya viene del servidor).
  useEffect(() => {
    if (primera.current) { primera.current = false; return; }
    const t = setTimeout(() => void cargarLista(false), q ? 300 : 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vista, estado, canal, q]);

  const abrir = useCallback(async (id: string, silencioso = false) => {
    const r = await abrirConversacion(id);
    if (!r.ok) return silencioso ? undefined : setError(r.mensaje);
    if (selRef.current !== id) return;
    setConv(r.conversacion);
    setMensajes(r.mensajes);
    setHayMasMsgs(r.hayMas);
    if (r.conversacion.no_leidos > 0) { await marcarLeida(id); void cargarLista(false); }
  }, [cargarLista]);

  function elegir(id: string) {
    setSel(id); selRef.current = id; setAviso(null); setError(null); setConv(null); setMensajes([]);
    void abrir(id);
  }

  useEffect(() => {
    if (abrirId) elegir(abrirId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function anteriores() {
    if (!sel || mensajes.length === 0) return;
    const r = await abrirConversacion(sel, mensajes[0].ocurrido_en);
    if (!r.ok) return setError(r.mensaje);
    setMensajes((p) => [...r.mensajes, ...p]);
    setHayMasMsgs(r.hayMas);
  }

  // Aviso en vivo: se refresca la lista (como mucho cada 2 s) y, si es la conversacion abierta, el hilo.
  const ultimoRefresco = useRef(0);
  const alEvento = useCallback((e: EventoOmni) => {
    const ahora = Date.now();
    if (ahora - ultimoRefresco.current > 2000) { ultimoRefresco.current = ahora; void cargarLista(false); }
    if (e.conv && e.conv === selRef.current) void abrir(e.conv, true);
    if (e.evento === "mensaje_entrante" && document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted")
      new Notification("Mensaje nuevo", { body: "Mensaje nuevo en la bandeja" });
  }, [cargarLista, abrir]);
  const { conectado } = useOmniEnVivo(yo.id, alEvento);

  // Sin conexion en vivo por mas de 10 s: se avisa y se sondea cada 30 s.
  useEffect(() => {
    if (conectado) { setSinVivo(false); return; }
    const t = setTimeout(() => setSinVivo(true), 10_000);
    return () => clearTimeout(t);
  }, [conectado]);
  useEffect(() => {
    if (!sinVivo) return;
    const i = setInterval(() => { void cargarLista(false); if (selRef.current) void abrir(selRef.current, true); }, 30_000);
    return () => clearInterval(i);
  }, [sinVivo, cargarLista, abrir]);

  function accion(f: () => Promise<{ ok: boolean; mensaje?: string }>) {
    empezar(async () => {
      const r = await f();
      if (!r.ok) setError(r.mensaje ?? "No se pudo.");
      else { setError(null); if (sel) await abrir(sel, true); void cargarLista(false); }
    });
  }

  function posponer(opcion: string) {
    const d = new Date();
    if (opcion === "1h") d.setHours(d.getHours() + 1);
    else if (opcion === "manana") { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
    else if (opcion === "lunes") { d.setDate(d.getDate() + ((8 - d.getDay()) % 7 || 7)); d.setHours(9, 0, 0, 0); }
    else return;
    if (sel) accion(() => cambiarEstadoConversacion(sel, "pospuesta", d.toISOString()));
  }

  const pestana = (v: Vista, t: string) => (
    <button key={v} type="button" onClick={() => setVista(v)} aria-pressed={vista === v}
      className={`px-3 py-1.5 text-xs font-semibold rounded ${vista === v ? "bg-verde text-white" : "bg-white border border-gris-suave text-negro hover:bg-crema"}`}>
      {t}
    </button>
  );

  return (
    <div className="grid md:grid-cols-[22rem_1fr] border border-gris-suave rounded bg-white overflow-hidden h-[calc(100vh-9rem)] min-h-[28rem]">
      <section aria-label="Lista" className={`${sel ? "hidden md:flex" : "flex"} flex-col min-h-0 border-r border-gris-suave`}>
        <div className="p-2 space-y-2 border-b border-gris-suave">
          <div className="flex gap-1.5">
            {pestana("mias", "Mías")}
            {pestana("sin_asignar", "Sin asignar")}
            {puedeVerTodas && pestana("todas", "Todas")}
          </div>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nombre o número" aria-label="Buscar" className="w-full border border-gris-suave rounded px-2 py-1 text-sm" />
          <div className="flex gap-1.5">
            <select value={estado} onChange={(e) => setEstado(e.target.value as EstadoConversacion | "")} aria-label="Estado" className="flex-1 border border-gris-suave rounded px-1.5 py-1 text-xs">
              <option value="">Todos los estados</option>
              {(Object.keys(ETIQUETA_ESTADO_CONV) as EstadoConversacion[]).map((e) => <option key={e} value={e}>{ETIQUETA_ESTADO_CONV[e]}</option>)}
            </select>
            <select value={canal} onChange={(e) => setCanal(e.target.value as CanalTipo | "")} aria-label="Canal" className="flex-1 border border-gris-suave rounded px-1.5 py-1 text-xs">
              <option value="">Todos los canales</option>
              {(["whatsapp_escritorio", "whatsapp_cloud", "correo", "messenger", "instagram"] as CanalTipo[]).map((c) => <option key={c} value={c}>{ETIQUETA_CANAL[c]}</option>)}
            </select>
          </div>
        </div>
        {error && !conv && <p role="alert" className="p-3 text-xs text-red-700">{error}</p>}
        <div className="flex-1 min-h-0 overflow-y-auto">
          <ListaConversaciones filas={filas} seleccionada={sel} cargando={cargando} hayMas={hayMas} vista={vista} vendedores={nombres} onElegir={elegir} onMas={() => void cargarLista(true)} />
        </div>
        {sinVivo && <p role="status" className="p-2 text-[11px] text-dorado-osc bg-crema border-t border-gris-suave">Sin conexión en vivo. Actualizando cada 30 segundos.</p>}
        <div className="p-2 border-t border-gris-suave">
          <BotonAvisos />
        </div>
      </section>

      <section aria-label="Conversación" className={`${sel ? "flex" : "hidden md:flex"} flex-col min-h-0`}>
        {!sel || (!conv && !error) ? (
          <p className="m-auto text-sm text-gris">{sel ? "Cargando…" : "Elige una conversación para verla."}</p>
        ) : !conv ? (
          <p role="alert" className="m-auto text-sm text-red-700">{error}</p>
        ) : (
          <>
            <header className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-gris-suave">
              <button type="button" onClick={() => { setSel(null); setConv(null); }} className="md:hidden text-xs font-semibold underline text-verde">← Volver</button>
              <div className="min-w-0">
                <h2 className="font-bold text-sm truncate">
                  {conv.id_clientify != null ? <Link href={`/leads/${conv.id_clientify}`} className="hover:underline">{conv.contacto}</Link> : conv.contacto}
                </h2>
                <p className="text-[11px] text-gris">{ETIQUETA_CANAL[conv.canal.tipo]} · {conv.identidad.valor} · {ETIQUETA_ESTADO_CONV[conv.estado]}</p>
              </div>
              <div className="ml-auto flex flex-wrap items-center gap-1.5">
                <select aria-label="Asignar a" value={conv.id_asignado ?? ""} disabled={ocupado}
                  onChange={(e) => e.target.value && accion(() => asignarConversacion(conv.id, Number(e.target.value)))}
                  className="border border-gris-suave rounded px-1.5 py-1 text-xs">
                  <option value="">Asignar a…</option>
                  {vendedores.map((v) => <option key={v.id} value={v.id}>{v.nombre}</option>)}
                </select>
                <select aria-label="Estado de la conversación" value="" disabled={ocupado}
                  onChange={(e) => {
                    const o = e.target.value;
                    if (o === "resuelta" || o === "pendiente" || o === "abierta") accion(() => cambiarEstadoConversacion(conv.id, o));
                    else if (o === "fecha") { const f = window.prompt("Fecha para retomarla (AAAA-MM-DD HH:MM)"); if (f) accion(() => cambiarEstadoConversacion(conv.id, "pospuesta", f.replace(" ", "T"))); }
                    else posponer(o);
                  }}
                  className="border border-gris-suave rounded px-1.5 py-1 text-xs">
                  <option value="">Estado…</option>
                  {conv.estado !== "resuelta" && <option value="resuelta">Marcar resuelta</option>}
                  {conv.estado !== "pendiente" && <option value="pendiente">Esperando al cliente</option>}
                  <option value="1h">Posponer 1 hora</option>
                  <option value="manana">Posponer a mañana 9:00</option>
                  <option value="lunes">Posponer al lunes 9:00</option>
                  <option value="fecha">Posponer: elegir fecha…</option>
                  {conv.estado !== "abierta" && <option value="abierta">Reabrir</option>}
                </select>
              </div>
            </header>
            {error && <p role="alert" className="px-4 py-1.5 text-xs text-red-700 bg-red-50">{error}</p>}
            {aviso && <p role="status" className="px-4 py-1.5 text-xs text-dorado-osc bg-crema">{aviso}</p>}
            <HiloConversacion conv={conv} mensajes={mensajes} hayMas={hayMasMsgs} ocupado={ocupado} onMas={() => void anteriores()}
              onReintentar={(id) => accion(() => reintentarMensaje(id))} onCancelar={(id) => accion(() => cancelarMensaje(id))}
              onCambio={() => { void abrir(conv.id, true); void cargarLista(false); }} />
            <Compositor conv={conv} salidaWeb={salidaWeb} yo={yo} nombreLead={conv.contacto}
              onEnviado={(a) => { setAviso(a ?? null); void abrir(conv.id, true); void cargarLista(false); }} />
          </>
        )}
      </section>
    </div>
  );
}

// El permiso de avisos del navegador se pide solo con este boton, nunca al cargar.
function BotonAvisos() {
  const [perm, setPerm] = useState<NotificationPermission | "no">(typeof Notification === "undefined" ? "no" : Notification.permission);
  if (perm === "no" || perm === "granted") return perm === "granted" ? <p className="text-[11px] text-gris">Avisos del navegador activados.</p> : null;
  return (
    <button type="button" onClick={async () => setPerm(await Notification.requestPermission())} className="text-[11px] font-semibold text-verde underline">
      Avisarme de mensajes nuevos
    </button>
  );
}
