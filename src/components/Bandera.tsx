import { paisDeTelefono } from "@/lib/paisTelefono";

// Bandera del mercado. Va dibujada y no como emoji: Windows no muestra las
// banderas emoji, en su lugar escribe las letras del codigo ("CL", "PE").
export default function Bandera({
  codigo,
  className = "h-3.5 w-auto",
}: {
  codigo: string;
  className?: string;
}) {
  if (codigo === "CL") {
    return (
      <svg viewBox="0 0 30 20" className={`${className} rounded-[2px] ring-1 ring-black/10`} aria-label="Chile">
        <rect width="30" height="10" fill="#FFFFFF" />
        <rect y="10" width="30" height="10" fill="#D52B1E" />
        <rect width="10" height="10" fill="#0039A6" />
        <polygon
          fill="#FFFFFF"
          points="5,2 5.68,4.07 7.85,4.07 6.09,5.36 6.76,7.43 5,6.15 3.24,7.43 3.91,5.36 2.15,4.07 4.32,4.07"
        />
      </svg>
    );
  }
  if (codigo === "PE") {
    return (
      <svg viewBox="0 0 30 20" className={`${className} rounded-[2px] ring-1 ring-black/10`} aria-label="Peru">
        <rect width="10" height="20" fill="#D91023" />
        <rect x="10" width="10" height="20" fill="#FFFFFF" />
        <rect x="20" width="10" height="20" fill="#D91023" />
      </svg>
    );
  }
  return null;
}

// La bandera de un dato, a partir del pais que trae (1 Chile, 2 Peru). Va en cada
// fila de los listados para no confundir los datos de un mercado con los de otro.
export function BanderaDe({ idPais, className = "h-3 w-auto" }: { idPais: number | null | undefined; className?: string }) {
  const codigo = idPais === 2 ? "PE" : "CL";
  return (
    <span className="inline-flex shrink-0 align-middle mr-1.5" title={codigo === "PE" ? "Peru" : "Chile"}>
      <Bandera codigo={codigo} className={className} />
    </span>
  );
}

// El pais del contacto segun su telefono: bandera para Chile y Peru, nombre para el resto.
export function PaisContacto({ telefono, idPais }: { telefono: string | null | undefined; idPais: number | null | undefined }) {
  const p = paisDeTelefono(telefono, idPais);
  if (!p) return <span className="text-gray-500">Sin identificar</span>;
  return (
    <span className="inline-flex items-center gap-1 max-w-full" title={p.supuesto ? `${p.nombre} (supuesto: el telefono no trae prefijo)` : p.nombre}>
      {(p.iso === "CL" || p.iso === "PE") && <Bandera codigo={p.iso} className="h-3 w-auto shrink-0" />}
      <span className="truncate">{p.nombre}{p.supuesto ? " ?" : ""}</span>
    </span>
  );
}

// Color que identifica cada mercado en la franja de la cabecera.
export function colorMercado(codigo: string | null) {
  if (codigo === "CL") return "#0039A6";
  if (codigo === "PE") return "#D91023";
  return "#C9A84C";
}
