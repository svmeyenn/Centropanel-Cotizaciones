"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { marcarAltoInteres } from "@/app/leads/edicion-lead";

// La estrella de "alto interes" de un lead: un clic la pone o la saca. Se ve en la lista y en la ficha,
// y la lista se puede filtrar por ella. Quien no puede editar leads la ve, pero no la cambia.
export default function EstrellaInteres({
  idLead,
  activa,
  puedeEditar,
  conTexto = false,
}: {
  idLead: number;
  activa: boolean;
  puedeEditar: boolean;
  conTexto?: boolean;
}) {
  const router = useRouter();
  const [marcada, setMarcada] = useState(activa);
  const [error, setError] = useState("");
  const [pendiente, empezar] = useTransition();

  // Si la pagina se recarga con otro valor (otro usuario, otro filtro), manda la base.
  const [vista, setVista] = useState(activa);
  if (vista !== activa) {
    setVista(activa);
    setMarcada(activa);
  }

  function cambiar() {
    if (!puedeEditar || pendiente) return;
    const nuevo = !marcada;
    setError("");
    setMarcada(nuevo);
    empezar(async () => {
      const r = await marcarAltoInteres(idLead, nuevo);
      if (!r.ok) {
        setMarcada(!nuevo);
        return setError(r.mensaje ?? "No se pudo guardar.");
      }
      router.refresh();
    });
  }

  const titulo = marcada
    ? puedeEditar
      ? "Alto interes: clic para quitar la estrella"
      : "Alto interes"
    : "Clic para marcar como de alto interes";

  if (!puedeEditar && !marcada) return null;

  return (
    <span className="inline-flex items-center gap-1 shrink-0">
      <button
        type="button"
        onClick={cambiar}
        disabled={!puedeEditar || pendiente}
        title={titulo}
        aria-label={titulo}
        aria-pressed={marcada}
        className={`leading-none ${marcada ? "text-dorado-osc" : "text-gray-300 hover:text-dorado"} ${puedeEditar ? "cursor-pointer" : "cursor-default"} disabled:opacity-60`}
      >
        <svg viewBox="0 0 24 24" className={conTexto ? "h-4 w-4" : "h-3.5 w-3.5"} fill={marcada ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round" aria-hidden="true">
          <path d="M12 3.2l2.6 5.5 6 .8-4.4 4.2 1.1 6-5.3-2.9-5.3 2.9 1.1-6L3.4 9.5l6-.8L12 3.2z" />
        </svg>
      </button>
      {conTexto && <span className={`font-semibold ${marcada ? "text-dorado-osc" : "text-gray-700"}`}>{marcada ? "Alto interes" : "Marcar alto interes"}</span>}
      {error && <span className="text-red-700" role="alert">{error}</span>}
    </span>
  );
}
