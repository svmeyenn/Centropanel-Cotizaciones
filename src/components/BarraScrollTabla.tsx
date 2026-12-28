"use client";

import { useEffect, useRef, useState } from "react";

// Barra para desplazar de lado una tabla ancha, puesta justo debajo de sus titulos: asi no hay que bajar
// hasta el final de la lista para mover las columnas. Va como una fila mas del encabezado; se queda quieta
// a la izquierda (sticky) y se mueve junto con el contenedor de la tabla.
export default function BarraScrollTabla({ columnas }: { columnas: number }) {
  const fila = useRef<HTMLTableRowElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  const [medidas, setMedidas] = useState({ visible: 0, total: 0 });

  useEffect(() => {
    const tabla = fila.current?.closest("table");
    const caja = tabla?.parentElement;
    if (!tabla || !caja) return;
    const medir = () => setMedidas({ visible: caja.clientWidth, total: tabla.scrollWidth });
    const seguir = () => {
      if (barra.current && barra.current.scrollLeft !== caja.scrollLeft) barra.current.scrollLeft = caja.scrollLeft;
    };
    medir();
    const vigia = new ResizeObserver(medir);
    vigia.observe(caja);
    vigia.observe(tabla);
    caja.addEventListener("scroll", seguir);
    return () => {
      vigia.disconnect();
      caja.removeEventListener("scroll", seguir);
    };
  }, []);

  return (
    <tr ref={fila} className="bg-white" hidden={medidas.total > 0 && medidas.total <= medidas.visible}>
      <th scope="col" colSpan={columnas} className="p-0">
        <div
          ref={barra}
          className="sticky left-0 overflow-x-scroll"
          style={{ width: medidas.visible || "100%" }}
          onScroll={(e) => {
            const caja = fila.current?.closest("table")?.parentElement;
            if (caja && caja.scrollLeft !== e.currentTarget.scrollLeft) caja.scrollLeft = e.currentTarget.scrollLeft;
          }}
          aria-hidden="true"
        >
          <div style={{ width: medidas.total, height: 1 }} />
        </div>
      </th>
    </tr>
  );
}
