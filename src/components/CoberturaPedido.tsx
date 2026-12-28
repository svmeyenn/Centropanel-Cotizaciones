import { createClient } from "@/lib/supabase/server";

type Fila = { descripcion: string; unidad: string | null; requerido: number; en_solicitud: number; en_oc: number };

const n = (x: number) => new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(x);

// Por material: lo que pide el pedido frente a lo que ya esta en solicitudes y en ordenes de compra.
export default async function CoberturaPedido({ idNm }: { idNm: number }) {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("nm_cobertura", { p_nm: idNm });
  const filas = (data ?? []) as Fila[];
  if (error || filas.length === 0) return null;
  const hayFalta = filas.some((f) => Number(f.requerido) > Number(f.en_solicitud));
  return (
    <details className="bg-white border border-gray-200 rounded text-xs" open={hayFalta}>
      <summary className="px-3 py-2 font-semibold text-verde cursor-pointer">
        Cobertura de materiales{hayFalta && <span className="ml-2 text-amber-700">falta pedir material</span>}
      </summary>
      <div className="overflow-x-auto border-t border-gray-200">
        <table className="w-full">
          <thead className="bg-gray-50 text-gray-600">
            <tr>
              {["Material", "Requerido", "En solicitud", "En orden de compra", "Falta en solicitud", "Sin orden de compra"].map((t, i) => (
                <th scope="col" key={t} className={`px-3 py-1 font-semibold ${i ? "text-right" : "text-left"}`}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filas.map((f, k) => {
              const req = Number(f.requerido);
              const sc = Number(f.en_solicitud);
              const oc = Number(f.en_oc);
              const falta = req - sc;
              return (
                <tr key={k} className="border-t border-gray-100">
                  <td className="px-3 py-1">{f.descripcion}{f.unidad ? ` (${f.unidad})` : ""}</td>
                  <td className="px-3 py-1 text-right">{n(req)}</td>
                  <td className="px-3 py-1 text-right">{n(sc)}</td>
                  <td className="px-3 py-1 text-right">{n(oc)}</td>
                  <td className={`px-3 py-1 text-right font-semibold ${falta > 0 ? "text-amber-700" : "text-gray-500"}`}>
                    {falta > 0 ? n(falta) : falta < 0 ? `sobra ${n(-falta)}` : "—"}
                  </td>
                  <td className="px-3 py-1 text-right">{sc > oc ? n(sc - oc) : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
