"use client";

// La pregunta que va siempre antes de cerrar los compromisos de un lead que se
// pierde. Null mientras no se responda.
export default function PreguntaTareas({
  texto,
  valor,
  onChange,
  deshabilitado = false,
}: {
  texto: string;
  valor: boolean | null;
  onChange: (cerrar: boolean) => void;
  deshabilitado?: boolean;
}) {
  return (
    <fieldset className="text-xs w-full">
      <legend className="font-semibold text-dorado-osc">{texto}</legend>
      {[true, false].map((v) => (
        <label key={String(v)} className="inline-flex items-center gap-1 mr-3">
          <input type="radio" checked={valor === v} disabled={deshabilitado} onChange={() => onChange(v)} />
          <span>{v ? "Sí, cerrarlos" : "No, dejarlos abiertos"}</span>
        </label>
      ))}
    </fieldset>
  );
}
