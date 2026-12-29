"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { fecha as fmtFecha, hoyISO, importe, rut, unidades as fmtUnid } from "@/lib/formato";
import { cuentaDespachos, facturarDespachos, subirArchivoFactura, ultimosFolios, type CuentaDespachos } from "@/app/pedidos/acciones";

export interface DatosFacturacion {
  moneda: string;
  etiquetaId: string;
  impuesto: string;
  cliente: string;
  clienteRut: string | null;
  entregaEfectiva: string | null;
}

// Facturar uno o varios despachos. El documento lo emite el sistema de facturacion
// electronica: aqui se muestra lo que debe decir y se registra su numero.
export default function FacturarDespachos({
  idPedido,
  despachos,
  datos,
  cerrar,
}: {
  idPedido: number;
  despachos: { id: number; fecha: string; guia: string | null }[];
  datos: DatosFacturacion;
  cerrar: () => void;
}) {
  const router = useRouter();
  const [pendiente, empezar] = useTransition();
  const [cuenta, setCuenta] = useState<CuentaDespachos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tipo, setTipo] = useState<"Factura" | "Boleta">("Factura");
  const [numero, setNumero] = useState("");
  const [fecha, setFecha] = useState(hoyISO());
  const [entrega, setEntrega] = useState("");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [ultimos, setUltimos] = useState<Record<string, string | null> | null>(null);
  const [copiado, setCopiado] = useState(false);
  // Si el numero quedo grabado y solo fallo el archivo, no se vuelve a registrar.
  const [grabado, setGrabado] = useState(false);
  const ids = despachos.map((d) => d.id).join(",");

  useEffect(() => {
    let vigente = true;
    setCuenta(null);
    setError(null);
    cuentaDespachos(idPedido, ids.split(",").map(Number)).then((r) => {
      if (!vigente) return;
      if ("error" in r) setError(r.error);
      else setCuenta(r.cuenta);
    });
    ultimosFolios(idPedido).then((u) => vigente && setUltimos(u));
    return () => {
      vigente = false;
    };
  }, [idPedido, ids]);

  const { moneda, etiquetaId, impuesto } = datos;
  const identificador = datos.clienteRut ? (etiquetaId === "RUT" ? rut(datos.clienteRut) : datos.clienteRut) : "sin registrar";
  const guias = despachos.map((d) => d.guia ?? `despacho del ${fmtFecha(d.fecha)}`).join(", ");

  async function copiar() {
    if (!cuenta) return;
    const texto = [
      datos.cliente,
      `${etiquetaId}: ${identificador}`,
      `Guías: ${guias}`,
      "",
      ...cuenta.lineas.map((l) => `${l.cantidad}\t${[l.sku, l.descripcion].filter(Boolean).join(" ")}\t${l.neto}`),
      cuenta.anticipo ? `\tMenos anticipo facturado\t${-cuenta.anticipo}` : null,
      "",
      `Neto\t${cuenta.neto}`,
      `${impuesto}\t${cuenta.iva}`,
      `Total\t${cuenta.total}`,
    ].filter((x) => x !== null).join("\n");
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
    } catch {
      setError("El navegador no permitió copiar.");
    }
  }

  function registrar() {
    empezar(async () => {
      setError(null);
      const r = await facturarDespachos(idPedido, ids.split(",").map(Number), numero, fecha, tipo, entrega);
      if ("error" in r) return setError(r.error);
      if (archivo) {
        const fd = new FormData();
        fd.append("archivo", archivo);
        const s = await subirArchivoFactura(r.id, idPedido, fd);
        if (s?.error) {
          setGrabado(true);
          setError(`Documento grabado, pero el archivo no se pudo subir: ${s.error}. Adjúntelo en Facturación.`);
          router.refresh();
          return;
        }
      }
      cerrar();
      router.refresh();
    });
  }

  const input = "border border-gray-300 rounded px-2 py-1 text-sm w-full bg-white";

  return (
    <div className="border border-dorado rounded p-3 space-y-3 bg-crema">
      <div className="text-xs">
        <div className="font-semibold text-sm">Facturar {despachos.length === 1 ? "despacho" : `${despachos.length} despachos`}</div>
        <div className="text-gray-700">
          {datos.cliente} · {etiquetaId} {identificador} · Guías: {guias}
        </div>
      </div>

      {error && <div role="alert" className="bg-red-50 border border-red-200 text-red-700 text-xs rounded p-2">{error}</div>}
      {!cuenta && !error && <p className="text-xs text-gray-600">Calculando...</p>}

      {cuenta && (
        <>
          <div className="overflow-x-auto bg-white border border-gray-200 rounded">
            <table className="w-full text-xs">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className="text-right px-2 py-1.5 w-20">Cantidad</th>
                  <th scope="col" className="text-left px-2 py-1.5">Producto</th>
                  <th scope="col" className="text-right px-2 py-1.5 w-32">Neto</th>
                </tr>
              </thead>
              <tbody>
                {cuenta.lineas.map((l, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="px-2 py-1.5 text-right tabular-nums">{fmtUnid(l.cantidad)}</td>
                    <td className="px-2 py-1.5">
                      {l.sku && <span className="text-gray-500 mr-1">{l.sku}</span>}
                      {l.descripcion}
                    </td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{importe(l.neto, moneda)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-gray-300">
                {cuenta.anticipo !== 0 && <Total rotulo="Menos anticipo facturado" valor={importe(-cuenta.anticipo, moneda)} />}
                <Total rotulo="Neto" valor={importe(cuenta.neto, moneda)} />
                <Total rotulo={impuesto} valor={importe(cuenta.iva, moneda)} />
                <Total rotulo="Total a facturar" valor={importe(cuenta.total, moneda)} fuerte />
              </tfoot>
            </table>
          </div>
          <button type="button" onClick={copiar} className="bg-white border border-gray-300 text-xs px-3 py-1 rounded">
            {copiado ? "Copiado" : "Copiar detalle"}
          </button>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-xs">
              <span className="block text-dorado-osc font-semibold mb-0.5">Documento</span>
              <select className={input} value={tipo} onChange={(e) => setTipo(e.target.value as "Factura" | "Boleta")}>
                <option value="Factura">Factura</option>
                <option value="Boleta">Boleta</option>
              </select>
            </label>
            <label className="text-xs">
              <span className="block text-dorado-osc font-semibold mb-0.5">Número emitido</span>
              <input className={input} value={numero} onChange={(e) => setNumero(e.target.value)} />
              {ultimos?.[tipo] && <span className="block text-gray-500 mt-0.5">Último folio: {ultimos[tipo]}</span>}
            </label>
            <label className="text-xs">
              <span className="block text-dorado-osc font-semibold mb-0.5">Fecha</span>
              <input type="date" className={input} value={fecha} onChange={(e) => setFecha(e.target.value)} />
            </label>
            {!datos.entregaEfectiva && (
              <label className="text-xs">
                <span className="block text-dorado-osc font-semibold mb-0.5">Fecha en que se entregó</span>
                <input type="date" className={input} value={entrega} onChange={(e) => setEntrega(e.target.value)} />
              </label>
            )}
            <label className="text-xs sm:col-span-2">
              <span className="block text-dorado-osc font-semibold mb-0.5">Archivo del documento (opcional)</span>
              <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
            </label>
          </div>
        </>
      )}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={registrar}
          disabled={pendiente || grabado || !cuenta || !numero.trim()}
          className="bg-verde text-white text-xs font-semibold px-3 py-1 rounded disabled:opacity-40"
        >
          {pendiente ? "Registrando..." : "Registrar documento"}
        </button>
        <button type="button" onClick={cerrar} disabled={pendiente} className="bg-white border border-gray-300 text-xs px-3 py-1 rounded">
          {grabado ? "Cerrar" : "Cancelar"}
        </button>
      </div>
    </div>
  );
}

function Total({ rotulo, valor, fuerte }: { rotulo: string; valor: string; fuerte?: boolean }) {
  return (
    <tr className={fuerte ? "font-bold text-verde" : ""}>
      <td colSpan={2} className="px-2 py-1 text-right">{rotulo}</td>
      <td className="px-2 py-1 text-right tabular-nums">{valor}</td>
    </tr>
  );
}
