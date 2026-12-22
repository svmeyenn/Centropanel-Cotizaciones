"use client";

import { regionesDePais, reconocerRegion } from "@/lib/regiones";

// Menu de region (Chile) o departamento (Peru). Si el valor guardado no esta en
// la lista (dato antiguo), se ofrece como "Otro (valor actual)" para no perderlo.
export default function SelectorRegion({
  id,
  value,
  idPais,
  onChange,
  className,
  disabled,
}: {
  id?: string;
  value: string;
  idPais: number | null | undefined;
  onChange: (v: string) => void;
  className?: string;
  disabled?: boolean;
}) {
  const lista = regionesDePais(idPais);
  const canonico = reconocerRegion(value);
  // Valor reconocible pero escrito distinto: se muestra ya normalizado.
  const actual = canonico && (lista as readonly string[]).includes(canonico) ? canonico : value;
  const fueraDeLista = !!actual && !(lista as readonly string[]).includes(actual);
  return (
    <select
      id={id}
      className={className}
      disabled={disabled}
      value={actual}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">-- elija --</option>
      {fueraDeLista && <option value={actual}>Otro (valor actual: {actual})</option>}
      {lista.map((r) => (
        <option key={r} value={r}>
          {r}
        </option>
      ))}
    </select>
  );
}
