"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import VentanaQuitarProveedor from "@/components/VentanaQuitarProveedor";
import { sacarProveedorDeSolicitud } from "@/app/necesidades/acciones";

// Saca al proveedor de una sola solicitud; sigue invitado a las demas de la necesidad.
export default function BotonSacarDeSolicitud({ idNm, idSc, idPart, proveedor, folio }: { idNm: number; idSc: number; idPart: number; proveedor: string; folio: string }) {
  const [abierto, setAbierto] = useState(false);
  const router = useRouter();
  return (
    <>
      <button
        type="button"
        className="border border-red-300 bg-white text-red-700 text-[11px] font-semibold px-2 py-0.5 rounded min-h-[44px]"
        onClick={() => setAbierto(true)}
      >
        Sacar de esta solicitud
      </button>
      {abierto && (
        <VentanaQuitarProveedor
          proveedor={proveedor}
          donde={folio}
          onCerrar={() => setAbierto(false)}
          onConfirmar={async (motivo) => {
            const r = await sacarProveedorDeSolicitud(idNm, idSc, idPart, motivo);
            if (r.ok) {
              setAbierto(false);
              router.refresh();
            }
            return r;
          }}
        />
      )}
    </>
  );
}
