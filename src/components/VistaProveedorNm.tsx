import Link from "next/link";
import { notFound } from "next/navigation";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import EnvioDocumento from "@/components/EnvioDocumento";
import BotonReversar from "@/components/BotonReversar";
import EditarSolicitud from "@/components/EditarSolicitud";
import AgregarProductoSolicitud from "@/components/AgregarProductoSolicitud";
import { reversarEnvioSolicitud } from "@/app/necesidades/acciones";
import { requerirVendedor } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { dinero, fecha as fmtFecha, monedaDelPais, unidades as fmtUnid } from "@/lib/formato";
import { COLOR_NM, cubreSolicitud, etiquetaProyecto } from "@/lib/compras";
import { numerosSolicitud } from "@/lib/numerosSolicitud";
import { impuestoDelPais, porcentajeImpuesto, rotuloDescuento, subtotalLinea, totalesFactura } from "@/lib/factura";
import { textosOrden, textosSolicitud } from "@/lib/textosCompra";
import { enviarOcPorCorreo, enviarSolicitudPorCorreo, registrarEnvioOc, registrarEnvioSolicitud, reversarEnvioOc } from "@/app/necesidades/envios";

export const dynamic = "force-dynamic";

type Det = {
  nm: { id: number; folio: string; id_pais: number; proyecto: string | null; proyecto_cliente?: string | null; estado: string; fecha_requerida: string | null; direccion_destino: string | null; contacto_destino: string | null; telefono_destino: string | null; email_destino: string | null; puede_comprar: boolean; iva_pct: number; modalidad_entrega?: "Despacho" | "Retiro" };
  items: { id: number; orden: number; sku: string | null; descripcion: string; unidad: string | null; cantidad: number; id_sc: number | null; id_materia_prima?: number | null; id_producto?: number | null }[];
  proveedores: {
    id: number;
    nombre: string;
    razon_social: string | null;
    rut: string | null;
    direccion: string | null;
    email: string | null;
    telefono: string | null;
    contacto: string | null;
    estado: string;
    moneda: string | null;
    plazo_dias: number | null;
    descuento_pct: number;
    condiciones_pago: string | null;
    validez: string | null;
    archivo_nombre: string | null;
    notas: string | null;
  }[];
  precios: { p: number; i: number; v: number }[];
  maestra: { p: number; i: number; c: number; m: string | null }[];
  excluidos?: { p: number; i: number }[];
  cantidades?: { p: number; i: number; q: number }[];
  solicitudes: { id: number; folio: string; estado: string; fecha_entrega: string | null; direccion_destino: string | null; id_padre: number | null; id_participante: number | null; id_oc: number | null; num_oc: string | null; notas?: string | null }[];
};

const ESTADOS_OC_ENVIABLES = ["Aprobada", "Enviada", "Recibida parcial", "Recibida", "Facturada", "Pagada"];
const TH = "px-3 py-1.5 text-left font-semibold";

export default async function VistaProveedorNm({ idNm, idPart, modo }: { idNm: number; idPart: number; modo: "detalle" | "enviar" }) {
  const v = await requerirVendedor();
  if (!Number.isFinite(idNm) || !Number.isFinite(idPart)) notFound();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("nm_detalle", { p_nm: idNm });
  if (error || !data) notFound();
  const det = data as Det;
  const prov = det.proveedores.find((p) => p.id === idPart);
  if (!prov) notFound();

  const precio = new Map(det.precios.filter((x) => x.p === idPart).map((x) => [x.i, Number(x.v)]));
  // Lo que este proveedor tiene asignado en su maestra, con su costo.
  const maestraProv = new Map((det.maestra ?? []).filter((x) => x.p === idPart).map((x) => [x.i, Number(x.c)]));
  // La moneda es la de su cotizacion; mientras no cotice, la de su maestra (igual que el PDF de la solicitud).
  const base = monedaDelPais(Number(det.nm.id_pais));
  const monedaMaestra = new Map((det.maestra ?? []).filter((x) => x.p === idPart).map((x) => [x.i, x.m || base]));
  const moneda = prov.moneda || (precio.size > 0 ? base : ((det.maestra ?? []).find((x) => x.p === idPart && x.m)?.m ?? base));
  // Con que se calcula cada linea: el precio cotizado y, si falta, el costo de la maestra en la misma moneda.
  const deMaestra = (id: number) => {
    const c = maestraProv.get(id) ?? 0;
    return c > 0 && monedaMaestra.get(id) === moneda ? c : null;
  };
  const valorDe = (id: number) => precio.get(id) ?? deMaestra(id);
  const excluidos = new Set((det.excluidos ?? []).filter((x) => x.p === idPart).map((x) => x.i));
  const propias = new Map((det.cantidades ?? []).filter((x) => x.p === idPart).map((x) => [x.i, Number(x.q)]));
  const cant = (i: Det["items"][number]) => propias.get(i.id) ?? Number(i.cantidad);
  const solicitudes = det.solicitudes.filter((s) => s.estado !== "Abierta" && s.estado !== "Anulada");
  const idsOc = solicitudes.filter((s) => s.id_participante === idPart && s.id_oc).map((s) => s.id_oc as number);

  const [{ data: pais }, { data: ocs }, { data: envios }] = await Promise.all([
    supabase.from("paises").select("prefijo_telefono").eq("id", det.nm.id_pais).single(),
    idsOc.length
      ? supabase.from("ordenes_compra").select("id, num_oc, estado, total, moneda, fecha_entrega").in("id", idsOc)
      : Promise.resolve({ data: [] as { id: number; num_oc: string; estado: string; total: number; moneda: string; fecha_entrega: string | null }[] }),
    supabase
      .from("nm_envios")
      .select("id, tipo, id_sc, id_oc, canal, destino, asunto, id_vendedor, creado, reversado_en, anulado_en")
      .eq("id_necesidad", idNm)
      .eq("id_participante", idPart)
      .order("creado", { ascending: false })
      .limit(100),
  ]);
  const ocPor = new Map((ocs ?? []).map((o) => [Number(o.id), o]));
  const idsVend = [...new Set((envios ?? []).map((e) => e.id_vendedor).filter(Boolean))] as number[];
  const { data: vends } = idsVend.length ? await supabase.from("vendedores").select("id, nombre").in("id", idsVend) : { data: [] };
  const vendPor = new Map((vends ?? []).map((x) => [Number(x.id), x.nombre as string]));
  const prefijo = (pais?.prefijo_telefono as string | null) ?? "56";
  const comprador = det.nm.puede_comprar;
  const emisor = { nombre: v.nombre, cargo: v.cargo, email: v.email, telefono: v.telefono };
  const folioSc = new Map(det.solicitudes.map((s) => [s.id, s.folio]));
  // El numero propio de cada solicitud para este proveedor; quien compra lo asigna al abrir la pantalla de envio.
  // Solo se listan las solicitudes que este proveedor cubre, las suyas (adjudicadas) y aquellas en que ya se le envio algo.
  const conEnvio = new Set((envios ?? []).map((e) => Number(e.id_sc)));
  const visibles = solicitudes.filter((s) => s.id_participante === idPart || conEnvio.has(s.id) || cubreSolicitud(det.items.filter((i) => i.id_sc === s.id).map((i) => i.id), maestraProv) > 0);
  const ocultas = solicitudes.length - visibles.length;
  const numeros = await numerosSolicitud(visibles.map((s) => ({ idSc: s.id, idPart })), comprador && modo === "enviar");
  const contacto = { nombre: prov.nombre, email: prov.email, telefono: prov.telefono };
  // Lo de la solicitud que no esta en su maestra ni tiene precio: no se lista, se puede agregar.
  const enSolicitud = (i: Det["items"][number]) => maestraProv.has(i.id) || precio.has(i.id);
  const bloqueAgregar = (s: Det["solicitudes"][number]) => {
    if (!comprador || prov.estado === "Declino" || (s.estado !== "Borrador" && s.estado !== "En cotizacion")) return null;
    const faltan = det.items.filter((i) => i.id_sc === s.id && !enSolicitud(i));
    if (faltan.length === 0) return null;
    return (
      <AgregarProductoSolicitud
        idNm={idNm}
        idPart={idPart}
        items={faltan.map((i) => ({ id: i.id, sku: i.sku, descripcion: i.descripcion, detalle: `${fmtUnid(i.cantidad)} ${i.unidad ?? ""}${excluidos.has(i.id) ? " (excluido)" : ""}`, libre: !i.id_materia_prima && !i.id_producto }))}
      />
    );
  };

  return (
    <div className="min-h-screen">
      <Cabecera proceso={{ tipo: "compras", etapa: "solicitud", enlaces: { necesidad: { href: `/necesidades/${idNm}`, ref: det.nm.folio } } }} titulo={prov.nombre} subtitulo={`${modo === "enviar" ? "Enviar documentos" : "Detalle"} del proveedor en ${det.nm.folio}${etiquetaProyecto(det.nm.proyecto, det.nm.proyecto_cliente) ? ` · ${etiquetaProyecto(det.nm.proyecto, det.nm.proyecto_cliente)}` : ""}`} />
      <div className="max-w-[120rem] mx-auto p-6 space-y-4 text-xs">
        <BarraNavegacion volverA={`/necesidades/${idNm}`} />
        <div className="flex gap-2">
          <Link href={`/necesidades/${idNm}/proveedor/${idPart}`} className={`px-3 py-1 rounded font-semibold ${modo === "detalle" ? "bg-verde text-white" : "border border-gray-300 bg-white text-gray-800"}`}>
            Detalle
          </Link>
          {comprador && (
            <Link href={`/necesidades/${idNm}/proveedor/${idPart}/enviar`} className={`px-3 py-1 rounded font-semibold ${modo === "enviar" ? "bg-verde text-white" : "border border-gray-300 bg-white text-gray-800"}`}>
              Enviar
            </Link>
          )}
        </div>

        <section className="bg-white border border-gray-200 rounded p-3 grid gap-x-8 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
          <Dato rotulo="Proveedor" valor={prov.razon_social || prov.nombre} extra={prov.rut} />
          <Dato rotulo="Contacto" valor={prov.contacto} extra={[prov.email, prov.telefono].filter(Boolean).join(" | ")} />
          <Dato rotulo="Entrega en destino" valor={det.nm.fecha_requerida ? fmtFecha(det.nm.fecha_requerida) : "Por coordinar"} extra={[det.nm.direccion_destino, det.nm.contacto_destino ? `Recibe: ${det.nm.contacto_destino}` : "", [det.nm.telefono_destino, det.nm.email_destino].filter(Boolean).join(" | ")].filter(Boolean).join(" · ")} />
          <Dato
            rotulo="Su cotizacion"
            valor={prov.estado === "Respondio" ? "Respondio" : prov.estado === "Declino" ? "Declino" : (envios ?? []).some((e) => e.tipo === "SC" && !e.reversado_en && !e.anulado_en) ? "Enviada, sin respuesta" : "Pendiente"}
            extra={[prov.plazo_dias != null ? `${prov.plazo_dias} dias de plazo` : "", prov.condiciones_pago ?? "", prov.validez ? `valida hasta ${fmtFecha(prov.validez)}` : ""].filter(Boolean).join(" | ")}
          />
        </section>

        {solicitudes.length === 0 && <p className="text-gray-500">La necesidad aun no tiene solicitudes.</p>}
        {ocultas > 0 && (
          <details className="text-gray-600">
            <summary className="cursor-pointer font-semibold">{ocultas} solicitud{ocultas === 1 ? "" : "es"} que este proveedor no cubre</summary>
            {solicitudes.filter((s) => !visibles.includes(s)).map((s) => (
              <div key={s.id} className="mt-2 bg-white border border-gray-200 rounded">
                <p className="px-3 py-2 font-semibold">{s.folio} · {s.estado}</p>
                {bloqueAgregar(s)}
              </div>
            ))}
          </details>
        )}

        {visibles.map((s) => {
          const items = det.items.filter((i) => i.id_sc === s.id && enSolicitud(i));
          const suyo = s.id_participante === idPart;
          const sub = items.reduce((a, i) => a + (valorDe(i.id) != null ? subtotalLinea(cant(i), valorDe(i.id)!, moneda) : 0), 0);
          const fac = totalesFactura(sub, { tipo: "pct", valor: Number(prov.descuento_pct ?? 0) }, Number(det.nm.iva_pct ?? 0), moneda);
          const sinPrecio = items.filter((i) => valorDe(i.id) == null).length;
          const estimadas = items.filter((i) => !precio.has(i.id) && valorDe(i.id) != null).length;
          const oc = suyo && s.id_oc ? ocPor.get(s.id_oc) : undefined;
          const pdf = `/necesidades/${idNm}/solicitud/${s.id}/${idPart}/pdf`;
          const num = numeros.get(`${s.id}:${idPart}`) ?? s.folio;
          const t = textosSolicitud({ folio: num, contacto: prov.contacto, proveedor: prov.nombre, fechaEntrega: s.fecha_entrega ?? det.nm.fecha_requerida, direccion: s.direccion_destino ?? det.nm.direccion_destino, modalidad: det.nm.modalidad_entrega, direccionProveedor: prov.direccion, recibe: { nombre: det.nm.contacto_destino, telefono: det.nm.telefono_destino, email: det.nm.email_destino }, emisor });
          const cubre = items.filter((i) => maestraProv.has(i.id)).length;
          const bloqueoSc = s.estado === "Adjudicada" ? "La solicitud ya esta adjudicada." : prov.estado === "Declino" ? "El proveedor declino." : cubre === 0 && det.items.some((i) => i.id_sc === s.id && excluidos.has(i.id)) ? "Se saco a este proveedor de la solicitud." : cubre === 0 ? "No tiene asignado ningun item de esta solicitud en su maestra." : null;
          const to = oc
            ? textosOrden({ numero: oc.num_oc, contacto: prov.contacto, proveedor: prov.nombre, fechaEntrega: oc.fecha_entrega ?? det.nm.fecha_requerida, direccion: det.nm.direccion_destino, modalidad: det.nm.modalidad_entrega, direccionProveedor: prov.direccion, recibe: { nombre: det.nm.contacto_destino, telefono: det.nm.telefono_destino, email: det.nm.email_destino }, emisor })
            : null;
          return (
            <section key={s.id} className="bg-white border border-gray-200 rounded">
              <header className="flex flex-wrap items-center gap-2 px-3 py-2 bg-crema border-b border-gray-200">
                <span className="font-semibold text-verde">{num}</span>
                {num !== s.folio && <span className="text-gray-500">de {s.folio}</span>}
                <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${COLOR_NM[s.estado] ?? "bg-gray-100 text-gray-700"}`}>{s.estado}</span>
                {s.estado === "Adjudicada" && <span>{suyo ? "Adjudicada a este proveedor" : "Adjudicada a otro proveedor"}</span>}
                <span className="ml-auto flex flex-wrap items-center gap-1.5">
                  {comprador && !s.id_oc && prov.estado !== "Declino" && det.nm.estado !== "Cerrada" && det.nm.estado !== "Anulada" && !(envios ?? []).some((e) => e.tipo === "SC" && Number(e.id_sc) === s.id && !e.reversado_en && !e.anulado_en) && (
                    <EditarSolicitud
                      idNm={idNm}
                      idPais={det.nm.id_pais}
                      sc={s}
                      items={items.map((i) => ({ id: i.id, descripcion: i.descripcion, unidad: i.unidad, cantidad: cant(i) }))}
                      invitados={[]}
                      proveedor={{ id: idPart, nombre: prov.nombre }}
                      className="bg-dorado text-negro text-xs font-semibold px-2 py-0.5 rounded"
                    />
                  )}
                  <a href={pdf} target="_blank" rel="noopener noreferrer" className="border border-gray-300 bg-white text-gray-800 text-xs font-semibold px-2 py-0.5 rounded">
                    PDF de la solicitud
                  </a>
                  {comprador && modo === "enviar" && s.estado === "En cotizacion" && (
                    <BotonReversar
                      confirmacion={`Reversar el envio de ${s.folio}? Vuelve a borrador. Lo que ya se envio al proveedor no se puede retirar.`}
                      accion={reversarEnvioSolicitud.bind(null, idNm, s.id)}
                    />
                  )}
                  {comprador && modo === "enviar" && (
                    <EnvioDocumento
                      etiqueta="Enviar solicitud"
                      titulo={`Enviar ${num}`}
                      proveedor={contacto}
                      prefijoTelefono={prefijo}
                      pdfUrl={pdf}
                      nombreArchivo={`${num}.pdf`}
                      asunto={t.asunto}
                      cuerpo={t.cuerpo}
                      textoWhatsApp={t.whatsapp}
                      bloqueo={bloqueoSc}
                      enviarCorreo={enviarSolicitudPorCorreo.bind(null, idNm, s.id, idPart)}
                      registrar={registrarEnvioSolicitud.bind(null, idNm, s.id, idPart, s.estado)}
                      emailRemitente={v.email}
                    />
                  )}
                </span>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50 text-gray-600">
                    <tr>
                      <th scope="col" className={TH}>Item</th>
                      <th scope="col" className={`${TH} w-20`}>Unidad</th>
                      <th scope="col" className={`${TH} w-24 text-right`}>Cantidad</th>
                      <th scope="col" className={`${TH} w-40 text-right`}>Precio de este proveedor</th>
                      <th scope="col" className={`${TH} w-32 text-right`}>Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => {
                      const pr = precio.get(i.id);
                      const valor = valorDe(i.id);
                      return (
                        <tr key={i.id} className="border-t border-gray-100">
                          <td className="px-3 py-1.5">{i.sku && <span className="font-mono text-xs text-gray-500 mr-1.5">{i.sku}</span>}{i.descripcion}</td>
                          <td className="px-3 py-1.5">{i.unidad}</td>
                          <td className="px-3 py-1.5 text-right">{fmtUnid(cant(i))}</td>
                          <td className="px-3 py-1.5 text-right">
                            {valor != null ? dinero(valor, moneda) : <span className="text-gray-500">sin precio</span>}
                            {pr == null && valor != null && <span className="block text-xs text-gray-500">segun maestra</span>}
                            {(pr != null || valor == null) && (maestraProv.get(i.id) ?? 0) > 0 && <span className="block text-xs text-gray-500">maestra: {dinero(maestraProv.get(i.id) ?? 0, monedaMaestra.get(i.id) ?? moneda)}</span>}
                          </td>
                          <td className="px-3 py-1.5 text-right tabular-nums">{valor != null ? dinero(subtotalLinea(cant(i), valor, moneda), moneda) : ""}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    {[
                      ["Subtotal", dinero(fac.subtotal, moneda)],
                      [rotuloDescuento({ tipo: "pct", valor: Number(prov.descuento_pct ?? 0) }), fac.descuento > 0 ? `- ${dinero(fac.descuento, moneda)}` : dinero(0, moneda)],
                      ["Subtotal despues del descuento", dinero(fac.subtotalNeto, moneda)],
                      [`${impuestoDelPais(Number(det.nm.id_pais))} ${porcentajeImpuesto(Number(det.nm.iva_pct ?? 0))}`, dinero(fac.iva, moneda)],
                    ].map(([r, v], i) => (
                      <tr key={r} className={i === 0 ? "border-t-2 border-gray-300" : ""}>
                        <td colSpan={4} className="px-3 py-1 text-right text-gray-600">{r}</td>
                        <td className="px-3 py-1 text-right tabular-nums">{v}</td>
                      </tr>
                    ))}
                    <tr className="border-t-2 border-gray-300 font-semibold">
                      <td colSpan={4} className="px-3 py-1.5 text-right">
                        {estimadas > 0 ? "TOTAL ESTIMADO (con precios de maestra)" : "TOTAL A PAGAR"} {sinPrecio > 0 ? `(faltan ${sinPrecio} precios)` : ""}
                      </td>
                      <td className="px-3 py-1.5 text-right tabular-nums">{dinero(fac.total, moneda)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
              {bloqueAgregar(s)}
              {oc && to && (
                <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-t border-gray-200">
                  <span className="font-semibold">Orden de compra</span>
                  <Link href={`/compras/${oc.id}`} className="text-verde underline">
                    {oc.num_oc}
                  </Link>
                  <span className="px-2 py-0.5 rounded-full bg-gray-100 text-xs font-semibold">{oc.estado}</span>
                  <span>{dinero(Number(oc.total), oc.moneda)}</span>
                  <span className="ml-auto flex flex-wrap items-center gap-1.5">
                    <a href={`/compras/${oc.id}/pdf/archivo`} target="_blank" rel="noopener noreferrer" className="border border-gray-300 bg-white text-gray-800 text-xs font-semibold px-2 py-0.5 rounded">
                      PDF de la orden
                    </a>
                    {comprador && modo === "enviar" && oc.estado === "Enviada" && (
                      <BotonReversar
                        confirmacion={`Reversar el envio de ${oc.num_oc}? Vuelve a Aprobada. Lo que ya se envio al proveedor no se puede retirar.`}
                        accion={reversarEnvioOc.bind(null, oc.id)}
                      />
                    )}
                    {comprador && modo === "enviar" && (
                      <EnvioDocumento
                        etiqueta="Enviar orden"
                        titulo={`Enviar ${oc.num_oc}`}
                        proveedor={contacto}
                        prefijoTelefono={prefijo}
                        pdfUrl={`/compras/${oc.id}/pdf/archivo`}
                        nombreArchivo={`${oc.num_oc}.pdf`}
                        asunto={to.asunto}
                        cuerpo={to.cuerpo}
                        textoWhatsApp={to.whatsapp}
                        bloqueo={ESTADOS_OC_ENVIABLES.includes(oc.estado) ? null : `La orden esta ${oc.estado.toLowerCase()}: se envia una vez aprobada.`}
                        enviarCorreo={enviarOcPorCorreo.bind(null, oc.id)}
                        registrar={registrarEnvioOc.bind(null, oc.id)}
                        emailRemitente={v.email}
                      />
                    )}
                  </span>
                </div>
              )}
            </section>
          );
        })}

        {modo === "enviar" && (
        <section className="bg-white border border-gray-200 rounded">
          <h2 className="px-3 py-2 font-semibold text-verde border-b border-gray-200">Lo enviado a este proveedor</h2>
          {(envios ?? []).length === 0 ? (
            <p className="px-3 py-3 text-gray-500">Todavia no se le ha enviado nada.</p>
          ) : (
            <div className="overflow-x-auto"><table className="w-full">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className={TH}>Fecha</th>
                  <th scope="col" className={TH}>Documento</th>
                  <th scope="col" className={TH}>Canal</th>
                  <th scope="col" className={TH}>Destino</th>
                  <th scope="col" className={TH}>Enviado por</th>
                </tr>
              </thead>
              <tbody>
                {(envios ?? []).map((e) => (
                  <tr key={e.id} className="border-t border-gray-100">
                    <td className="px-3 py-1.5 whitespace-nowrap">
                      {new Date(e.creado as string).toLocaleString("es-CL", { timeZone: "America/Santiago", dateStyle: "short", timeStyle: "short" })}
                    </td>
                    <td className="px-3 py-1.5">
                      {e.tipo === "OC" ? `Orden de compra ${e.id_oc ? (ocPor.get(Number(e.id_oc))?.num_oc ?? "") : ""}` : `Solicitud ${numeros.get(`${e.id_sc}:${idPart}`) ?? folioSc.get(Number(e.id_sc)) ?? ""}`}
                    </td>
                    <td className="px-3 py-1.5">{e.canal === "email" ? "Correo" : "WhatsApp"}{e.reversado_en ? <span className="ml-1.5 px-1.5 rounded bg-gray-200 text-gray-600 text-xs font-semibold">Reversado</span> : null}</td>
                    <td className="px-3 py-1.5">{e.destino}</td>
                    <td className="px-3 py-1.5">{vendPor.get(Number(e.id_vendedor)) ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table></div>
          )}
        </section>
        )}
      </div>
    </div>
  );
}

function Dato({ rotulo, valor, extra }: { rotulo: string; valor?: string | null; extra?: string | null }) {
  return (
    <div>
      <span className="block text-xs font-semibold text-dorado-osc uppercase tracking-wide mb-0.5">{rotulo}</span>
      <div className="font-semibold">{valor || "—"}</div>
      {extra ? <div className="text-gray-600">{extra}</div> : null}
    </div>
  );
}
