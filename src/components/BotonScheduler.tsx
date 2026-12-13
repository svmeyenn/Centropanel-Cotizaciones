"use client";

import { useEffect, useState, useTransition } from "react";
import { listaParaScheduler } from "@/app/leads/scheduler";
import type { FiltroLeads } from "@/lib/filtrosLeads";

// Lleva leads a WhatsApp Scheduler, la aplicacion de escritorio: deja la lista en el portapapeles y la
// abre. Va en dos pasos porque el navegador solo abre otra aplicacion como respuesta directa a un clic.
export default function BotonScheduler({ filtro }: { filtro: FiltroLeads }) {
  const [lista, setLista] = useState<{ texto: string; cantidad: number; recortada: boolean } | null>(null);
  const [aviso, setAviso] = useState("");
  const [pendiente, comenzar] = useTransition();

  // Si cambian las casillas o el filtro, la lista preparada ya no corresponde.
  const clave = JSON.stringify(filtro);
  useEffect(() => {
    setLista(null);
    setAviso("");
  }, [clave]);
  useEffect(() => {
    function alCambiar(e: Event) {
      const t = e.target as HTMLElement | null;
      if (t?.matches("input[data-sel-lead], input[data-sel-todos]")) setLista(null);
    }
    document.addEventListener("change", alCambiar);
    return () => document.removeEventListener("change", alCambiar);
  }, []);

  function preparar() {
    setAviso("");
    const ids = [...document.querySelectorAll<HTMLInputElement>("input[data-sel-lead]:checked")].map((c) =>
      Number(c.value)
    );
    comenzar(async () => {
      const r = await listaParaScheduler(ids.length > 0 ? { ids } : { filtro });
      if (r.ok) setLista(r);
      else setAviso(r.mensaje);
    });
  }

  function copiar() {
    if (!lista) return;
    navigator.clipboard.writeText(lista.texto).then(
      () => setAviso("Lista copiada. Si la aplicacion no se abre, peguela en \"Para quien\"."),
      () => setAviso("El navegador no dejo copiar la lista.")
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      {lista ? (
        <a href="whatsapp-scheduler://leads" onClick={copiar} className="bg-verde text-white font-semibold px-3 py-1 rounded whitespace-nowrap">
          Abrir WhatsApp Scheduler ({lista.cantidad})
        </a>
      ) : (
        <button type="button" onClick={preparar} disabled={pendiente} className="text-verde underline whitespace-nowrap disabled:opacity-50">
          {pendiente ? "Preparando..." : "Enviar a WhatsApp Scheduler"}
        </button>
      )}
      <span className="text-gray-500" role="status">
        {aviso || (lista?.recortada ? "Van los primeros 500." : "")}
      </span>
    </span>
  );
}
