"use client";

import { ETIQUETA_CANAL, type FilaBandeja } from "@/lib/omni/tipos";
import { horaRelativa } from "@/lib/omni/normalizar";

export default function ListaConversaciones({
  filas,
  seleccionada,
  cargando,
  hayMas,
  vista,
  vendedores,
  onElegir,
  onMas,
}: {
  filas: FilaBandeja[];
  seleccionada: string | null;
  cargando: boolean;
  hayMas: boolean;
  vista: "mias" | "sin_asignar" | "todas";
  vendedores: Record<number, string>;
  onElegir: (id: string) => void;
  onMas: () => void;
}) {
  if (!cargando && filas.length === 0)
    return (
      <p className="p-6 text-sm text-gris text-center">
        {vista === "sin_asignar" ? "No hay conversaciones esperando a alguien." : vista === "mias" ? "No tienes conversaciones abiertas. Las nuevas aparecen aquí apenas llegan." : "No hay conversaciones con ese filtro."}
      </p>
    );
  return (
    <ul className="divide-y divide-gris-suave overflow-y-auto" aria-label="Conversaciones">
      {filas.map((f) => (
        <li key={f.id}>
          <button
            type="button"
            onClick={() => onElegir(f.id)}
            aria-current={f.id === seleccionada ? "true" : undefined}
            className={`w-full text-left px-3 py-2.5 hover:bg-crema focus:outline-none focus-visible:ring-2 focus-visible:ring-verde ${f.id === seleccionada ? "bg-crema border-l-4 border-verde" : "border-l-4 border-transparent"}`}
          >
            <span className="flex items-center gap-2">
              <span className={`flex-1 truncate text-sm ${f.noLeidos > 0 ? "font-bold" : "font-semibold"}`}>{f.contacto}</span>
              <span className="text-[11px] text-gris shrink-0">{horaRelativa(f.ultimoEn)}</span>
            </span>
            <span className="flex items-center gap-2 mt-0.5">
              <span className="text-[11px] font-semibold text-dorado-osc shrink-0">{ETIQUETA_CANAL[f.canal]}</span>
              <span className="flex-1 truncate text-xs text-gris">{f.extracto}</span>
              {f.noLeidos > 0 && (
                <span aria-label={`${f.noLeidos} sin leer`} className="bg-verde text-white text-[10px] font-bold rounded-full min-w-5 h-5 px-1.5 flex items-center justify-center shrink-0">
                  {f.noLeidos}
                </span>
              )}
              {f.idAsignado != null && vendedores[f.idAsignado] && (
                <span title={`Asignada a ${vendedores[f.idAsignado]}`} className="bg-gris-suave text-negro text-[10px] font-bold rounded-full w-5 h-5 flex items-center justify-center shrink-0">
                  {vendedores[f.idAsignado].slice(0, 1).toUpperCase()}
                </span>
              )}
            </span>
          </button>
        </li>
      ))}
      {hayMas && (
        <li>
          <button type="button" onClick={onMas} className="w-full py-2 text-xs font-semibold text-verde underline">
            Ver más
          </button>
        </li>
      )}
      {cargando && <li className="p-3 text-xs text-gris text-center">Cargando…</li>}
    </ul>
  );
}
