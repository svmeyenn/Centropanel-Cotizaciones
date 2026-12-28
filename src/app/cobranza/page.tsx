import Link from "next/link";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import BotonExportarFilas from "@/components/BotonExportarFilas";
import { conPais, contextoMercado, requerirVendedor } from "@/lib/sesion";
import { nombreImpuesto } from "@/lib/impuesto";
import { createClient } from "@/lib/supabase/server";
import { BanderaDe } from "@/components/Bandera";
import { importe, monedaDelPais, resumenMontos, porcentaje, fecha as fmtFecha } from "@/lib/formato";
import { uno } from "@/lib/relaciones";

export const dynamic = "force-dynamic";

type Estado = "Pagado" | "Falta el pie" | "Con saldo";

const FILTROS: { clave: string; texto: string }[] = [
  { clave: "", texto: "Todos" },
  { clave: "pie", texto: "Falta el pie" },
  { clave: "saldo", texto: "Con saldo" },
  { clave: "pagado", texto: "Pagados" },
  { clave: "sinfactura", texto: "Sin facturar" },
];

// Estado de pago de cada pedido, en una sola pantalla. El listado de pedidos
// mira la produccion; esta mira la caja: quien debe, cuanto y desde cuando.
export default async function Pagina({
  searchParams,
}: {
  searchParams: Promise<{ f?: string }>;
}) {
  const v = await requerirVendedor();
  const { f: filtro = "" } = await searchParams;
  const supabase = await createClient();
  const { idPaisActivo, accesibles } = await contextoMercado(v);
  const impuesto = nombreImpuesto(accesibles, idPaisActivo);

  const { data: pedidos } = await conPais(
    supabase
      .from("pedidos")
      .select(
        "id, num_pedido, fecha, estado, clientes:entidades!pedidos_entidad_fk(razon_social), vendedores(nombre), formas_pago(descripcion), medios_pago(nombre)"
      ),
    idPaisActivo
  ).order("id", { ascending: false });

  const ids = (pedidos ?? []).map((p) => Number(p.id));

  const [{ data: cuentas }, { data: pagos }, { data: facturas }] = await Promise.all([
    ids.length
      ? supabase.from("v_pedido_cuenta").select("*").in("id", ids)
      : Promise.resolve({ data: [] as Record<string, unknown>[] }),
    ids.length
      ? supabase
          .from("pagos_pedido")
          .select("id_pedido, fecha, monto")
          .in("id_pedido", ids)
          .order("fecha", { ascending: false })
      : Promise.resolve({ data: [] as { id_pedido: number; fecha: string }[] }),
    ids.length
      ? supabase
          .from("facturas")
          .select("id_pedido, numero, fecha, tipo")
          .in("id_pedido", ids)
          .order("fecha")
      : Promise.resolve({
          data: [] as {
            id_pedido: number;
            numero: string;
            fecha: string;
            tipo: string;
          }[],
        }),
  ]);

  const cuentaDe = new Map(
    (cuentas ?? []).map((c) => [Number(c.id), c as Record<string, unknown>])
  );
  // Fecha del ultimo abono: dice si la cobranza esta viva o quedo detenida.
  const ultimoPago = new Map<number, string>();
  for (const g of pagos ?? []) {
    const k = Number(g.id_pedido);
    if (!ultimoPago.has(k)) ultimoPago.set(k, g.fecha as string);
  }

  // Facturado es lo que ya tiene documento tributario, no lo vendido: un
  // pedido pagado sigue pendiente de facturar hasta que se emite. Como se
  // factura contra los depositos, un pedido puede llevar varios folios.
  const foliosDe = new Map<number, string[]>();
  for (const f of facturas ?? []) {
    const k = Number(f.id_pedido);
    const folio =
      (f.tipo as string) === "Nota de credito"
        ? `NC ${f.numero as string}`
        : (f.numero as string);
    foliosDe.set(k, [...(foliosDe.get(k) ?? []), folio]);
  }

  const filas = (pedidos ?? []).map((p) => {
    const c = cuentaDe.get(Number(p.id));
    const total = Number(c?.total ?? 0);
    const abonado = Number(c?.abonado ?? 0);
    const saldo = Number(c?.saldo ?? 0);
    const pieCubierto = Boolean(c?.pie_cubierto);
    const estado: Estado =
      saldo <= 0 ? "Pagado" : !pieCubierto ? "Falta el pie" : "Con saldo";
    return {
      id: Number(p.id),
      num: p.num_pedido as string,
      fecha: p.fecha as string,
      cliente: uno<{ razon_social: string }>(p.clientes)?.razon_social ?? "",
      vendedor: uno<{ nombre: string }>(p.vendedores)?.nombre ?? "",
      forma: uno<{ descripcion: string }>(p.formas_pago)?.descripcion ?? "",
      medio: uno<{ nombre: string }>(p.medios_pago)?.nombre ?? "",
      total,
      pie: Number(c?.pie_monto ?? 0),
      abonado,
      saldo,
      avance: total > 0 ? (abonado / total) * 100 : 0,
      estado,
      ultimo: ultimoPago.get(Number(p.id)) ?? null,
      folios: foliosDe.get(Number(p.id)) ?? [],
      facturado: Number(c?.facturado ?? 0),
      porFacturar: Number(c?.por_facturar ?? 0),
      cerrado: c?.cerrado_at != null,
      saldoCierre: Number(c?.saldo_impago_cierre ?? 0),
      moneda: monedaDelPais(Number(c?.id_pais)),
      idPais: Number(c?.id_pais),
    };
  });

  const visibles = filas.filter((r) =>
    filtro === "pie"
      ? r.estado === "Falta el pie"
      : filtro === "saldo"
        ? r.estado === "Con saldo"
        : filtro === "pagado"
          ? r.estado === "Pagado"
          : filtro === "sinfactura"
            ? r.porFacturar > 0
            : true
  );

  return (
    <div className="min-h-screen">
      <Cabecera
        titulo="Estado de pago"
        subtitulo="Cuanto se cobro y cuanto falta en cada pedido"
      />
      <div className="max-w-[120rem] mx-auto p-6 space-y-4">
        <BarraNavegacion>
          <Link
            href="/pedidos"
            className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
          >
            Pedidos
          </Link>
        </BarraNavegacion>

        {/* Las seis cifras en una linea: se leen de un vistazo y en el orden
            en que se miran, de lo vendido a lo facturado. */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2">
          <Tarjeta titulo="Pedidos" valor={String(visibles.length)} />
          <Tarjeta titulo="Total pedidos" valor={resumenMontos(visibles.map((r) => [r.moneda, r.total]))} />
          <Tarjeta
            titulo="Por cobrar"
            valor={resumenMontos(visibles.map((r) => [r.moneda, Math.max(r.saldo, 0)]))}
            destacado
          />
          <Tarjeta
            titulo="Pendiente de factura"
            valor={resumenMontos(visibles.map((r) => [r.moneda, r.porFacturar]))}
          />
          <Tarjeta titulo="Abonado" valor={resumenMontos(visibles.map((r) => [r.moneda, r.abonado]))} />
          <Tarjeta
            titulo="Facturado"
            valor={resumenMontos(visibles.map((r) => [r.moneda, r.facturado]))}
          />
        </div>

        <div className="flex flex-wrap gap-2 items-center">
          {FILTROS.map((x) => (
            <Link
              key={x.clave || "todos"}
              href={x.clave ? `/cobranza?f=${x.clave}` : "/cobranza"}
              className={
                (filtro === x.clave
                  ? "bg-verde text-white "
                  : "border border-gray-300 text-gray-700 hover:bg-white ") +
                "text-xs font-semibold px-2.5 py-1 rounded"
              }
            >
              {x.texto}
            </Link>
          ))}
          <BotonExportarFilas
            nombre="estado-de-pago"
            titulos={[
              "Pedido",
              "Fecha",
              "Cliente",
              "Vendedor",
              "Forma de pago",
              "Medio de pago",
              "Total",
              "Pie",
              "Abonado",
              "Saldo",
              "Estado",
              "Ultimo pago",
              "Factura",
            ]}
            filas={visibles.map((r) => [
              r.num,
              r.fecha,
              r.cliente,
              r.vendedor,
              r.forma,
              r.medio,
              r.total,
              r.pie,
              r.abonado,
              r.saldo,
              r.estado,
              r.ultimo,
              r.folios.join(" / "),
            ])}
            className="ml-auto"
          />
          <span className="text-xs text-gray-500">
            {visibles.length} de {filas.length}
          </span>
        </div>

        <div className="bg-white border border-gray-200 rounded overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-verde text-white">
                <tr>
                  <th scope="col" className="text-left px-3 py-2">N pedido</th>
                  <th scope="col" className="text-left px-3 py-2">Razon social</th>
                  <th scope="col" className="text-left px-3 py-2">Fecha</th>
                  <th scope="col" className="text-left px-3 py-2">Condicion</th>
                  <th scope="col" className="text-right px-3 py-2">Total</th>
                  <th scope="col" className="text-right px-3 py-2">Pie</th>
                  <th scope="col" className="text-right px-3 py-2">Abonado</th>
                  <th scope="col" className="text-right px-3 py-2">Saldo</th>
                  <th scope="col" className="text-left px-3 py-2 w-32">Avance</th>
                  <th scope="col" className="text-left px-3 py-2">Ultimo abono</th>
                  <th scope="col" className="text-left px-3 py-2">Estado</th>
                  <th scope="col" className="text-left px-3 py-2">Factura</th>
                </tr>
              </thead>
              <tbody>
                {visibles.length === 0 && (
                  <tr>
                    <td colSpan={12} className="text-center text-gray-500 py-8">
                      {filas.length === 0
                        ? "Todavia no hay pedidos."
                        : "Ningun pedido en ese estado."}
                    </td>
                  </tr>
                )}
                {visibles.map((r) => (
                  <tr
                    key={r.id}
                    className="border-t border-gray-100 hover:bg-crema"
                  >
                    <td className="px-3 py-2">
                      <BanderaDe idPais={r.idPais} />
                      <Link
                        href={`/pedidos/${r.id}`}
                        className="text-verde font-semibold underline"
                      >
                        {r.num}
                      </Link>
                      {r.cerrado && (
                        <span className="ml-2 inline-block rounded px-1.5 py-0.5 text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-300">
                          {r.saldoCierre > 0 ? `Cerrado con saldo ${importe(r.saldoCierre, r.moneda)}` : "Cerrado"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2">{r.cliente}</td>
                    <td className="px-3 py-2">{fmtFecha(r.fecha)}</td>
                    <td className="px-3 py-2 text-gray-600">
                      {r.forma}
                      {r.medio ? ` · ${r.medio}` : ""}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {importe(r.total, r.moneda)}
                    </td>
                    <td className="px-3 py-2 text-right text-gray-600">
                      {r.pie > 0 ? importe(r.pie, r.moneda) : "--"}
                    </td>
                    <td className="px-3 py-2 text-right">{importe(r.abonado, r.moneda)}</td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {importe(Math.max(r.saldo, 0), r.moneda)}
                    </td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 bg-gray-200 rounded overflow-hidden">
                          <div
                            className={
                              r.estado === "Pagado"
                                ? "h-full bg-green-600"
                                : r.estado === "Falta el pie"
                                  ? "h-full bg-amber-500"
                                  : "h-full bg-verde"
                            }
                            style={{
                              width: `${Math.min(Math.max(r.avance, 0), 100)}%`,
                            }}
                          />
                        </div>
                        <span className="text-gray-500">
                          {porcentaje(r.avance)} %
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-gray-600">
                      {r.ultimo ? fmtFecha(r.ultimo) : "sin abonos"}
                    </td>
                    <td className="px-3 py-2">
                      {r.estado === "Pagado" ? (
                        <span className="text-green-700 font-semibold">
                          Pagado
                        </span>
                      ) : r.estado === "Falta el pie" ? (
                        <span className="text-amber-700 font-semibold">
                          Falta el pie
                        </span>
                      ) : (
                        <span className="text-gray-700">Con saldo</span>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      {/* Los folios del pedido, y si todavia falta emitir,
                          cuanto. Un pedido facturado a medias no es un pedido
                          facturado. */}
                      {r.folios.length > 0 && (
                        <span
                          className="text-gray-700"
                          title={r.folios.join(" / ")}
                        >
                          {r.folios.slice(0, 2).join(" / ")}
                          {r.folios.length > 2 ? ` +${r.folios.length - 2}` : ""}
                        </span>
                      )}
                      {r.porFacturar > 0 && (
                        <span className="text-amber-700 block">
                          faltan {importe(r.porFacturar, r.moneda)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <p className="text-xs text-gray-500">
          El total incluye {impuesto} y el recargo del medio de pago, que es lo que el
          cliente tiene que transferir. Facturado es lo que ya tiene factura
          emitida: un pedido pagado sigue pendiente de factura hasta que se
          registre. Un pedido con el pie pendiente no puede pedir insumos a los
          proveedores, salvo que un administrador lo autorice en el pedido.
        </p>
      </div>
    </div>
  );
}

function Tarjeta({
  titulo,
  valor,
  destacado,
}: {
  titulo: string;
  valor: string;
  destacado?: boolean;
}) {
  return (
    <div className={`rounded p-2.5 ${destacado ? "bg-crema" : "bg-gray-50"}`}>
      <div className="text-xs leading-tight text-gray-500">{titulo}</div>
      <div
        className={`font-bold text-sm whitespace-nowrap ${destacado ? "text-verde" : "text-gray-800"}`}
      >
        {valor}
      </div>
    </div>
  );
}
