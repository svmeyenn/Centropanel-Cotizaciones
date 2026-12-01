import Link from "next/link";
import { notFound } from "next/navigation";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import EditorOC from "@/components/EditorOC";
import AdjuntosOC from "@/components/AdjuntosOC";
import EnvioDocumento from "@/components/EnvioDocumento";
import BotonReversar from "@/components/BotonReversar";
import RetiroOC from "@/components/transportes/RetiroOC";
import { cargarTransportes } from "@/lib/transportes";
import { cargarCarga } from "@/lib/carga";
import { textosOrden } from "@/lib/textosCompra";
import { impuestoDelPais } from "@/lib/factura";
import { enviarOcPorCorreo, registrarEnvioOc, reversarEnvioOc } from "@/app/necesidades/envios";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { COLOR_ESTADO, etiquetaProyecto } from "@/lib/compras";
import { fecha } from "@/lib/formato";
import { uno } from "@/lib/relaciones";

export const dynamic = "force-dynamic";

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const v = await requerirVendedor();
  const id = Number((await params).id);
  if (!Number.isFinite(id)) notFound();
  const supabase = await createClient();

  const { data: o } = await supabase
    .from("ordenes_compra")
    .select("*, proyectos(id_proyecto, nombre, cliente, direccion), entidades!ordenes_compra_id_proveedor_fkey(razon_social, nombre_referencia, email, telefono, contacto), solicitudes(num_solicitud)")
    .eq("id", id)
    .single();
  if (!o) notFound();

  // Si la orden salio de una solicitud de cotizacion de una necesidad de material, de donde viene.
  const { data: scDb } = o.id_sc
    ? await supabase.from("solicitudes_cotizacion").select("folio, id_necesidad, necesidades_material(folio)").eq("id", o.id_sc).maybeSingle()
    : { data: null };
  const origenSC = scDb
    ? { folio: scDb.folio as string, idNm: Number(scDb.id_necesidad), folioNm: uno<{ folio: string }>(scDb.necesidades_material)?.folio ?? "" }
    : null;

  const { data: adjuntosOc } = await supabase.from("oc_adjuntos").select("id, nombre, tamano, subido_en, id_guia, id_factura").eq("id_oc", id).order("subido_en");
  const [{ data: lineas }, { data: recs }, { data: pagos }, { data: partidas }, { data: cuentas }, { data: cats }, { data: aprueba }, { data: quienes }, { data: guiasDb }, { data: facturasDb }] =
    await Promise.all([
      supabase.from("oc_detalle").select("*").eq("id_oc", id).order("orden").order("id"),
      supabase.from("oc_recepciones").select("id, fecha, cantidad, guia, id_detalle, id_guia").eq("id_oc", id).order("id"),
      supabase.from("movimientos").select("id_mov, monto, fecha, estado_pago, documento, comentario, anticipo_oc, id_oc_factura").eq("id_oc", id).order("id_mov"),
      supabase.from("proyecto_partidas").select("id, nombre").eq("id_proyecto", o.id_proyecto).order("orden").order("id"),
      supabase.from("cuentas").select("id_cuenta, alias").eq("id_pais", o.id_pais).eq("activa", true).order("alias"),
      supabase
        .from("categorias")
        .select("id_categoria, nombre")
        .eq("id_pais", o.id_pais)
        .eq("tipo", "Egreso")
        .eq("borrado", false)
        .order("nombre"),
      supabase.rpc("oc_puede_aprobar", { p_oc: id }),
      supabase.from("vendedores").select("id, nombre").in("id", [o.id_solicitante ?? 0, o.id_aprobador ?? 0]),
      supabase.from("oc_guias").select("id, numero, fecha, notas, id_factura").eq("id_oc", id).order("fecha").order("id"),
      supabase.from("oc_facturas").select("id, numero, fecha, neto, iva, total, cierra_oc").eq("id_oc", id).order("fecha").order("id"),
    ]);

  // Lo que el proveedor de la orden no tiene asignado en su maestra.
  const { data: maestraProv } = await supabase.from("proveedor_items").select("id_materia_prima, id_producto, activo, costo").eq("id_proveedor", o.id_proveedor);
  const asignadas = new Set((maestraProv ?? []).filter((x) => x.activo || Number(x.costo) === 0).map((x) => `${x.id_materia_prima ?? ""}:${x.id_producto ?? ""}`));

  const desc = new Map((lineas ?? []).map((l) => [Number(l.id), l.descripcion as string]));
  const nombre = (idv: number | null) => (quienes ?? []).find((x) => Number(x.id) === idv)?.nombre;
  const proy = uno<{ id_proyecto: number; nombre: string; cliente: string | null; direccion: string | null }>(o.proyectos);
  const prov = uno<{ razon_social: string; nombre_referencia: string | null; email: string | null; telefono: string | null; contacto: string | null }>(o.entidades);
  const puedeEnviar = ["Administrador", "Supervisor", "Comprador"].includes(v.rol);
  const { data: pais } = await supabase.from("paises").select("prefijo_telefono").eq("id", o.id_pais).single();
  const textos = textosOrden({
    numero: o.num_oc,
    contacto: prov?.contacto ?? null,
    proveedor: prov?.razon_social ?? "",
    fechaEntrega: o.fecha_entrega,
    direccion: o.direccion_entrega || null,
    modalidad: (o.modalidad_entrega as "Despacho" | "Retiro") ?? "Despacho",
    direccionProveedor: (prov as { direccion?: string | null } | null)?.direccion ?? null,
    recibe: { nombre: o.contacto_entrega, telefono: o.telefono_entrega, email: o.email_entrega },
    emisor: { nombre: v.nombre, cargo: v.cargo, email: v.email, telefono: v.telefono },
  });

  return (
    <div className="min-h-screen">
      <Cabecera proceso={{ tipo: "compras", etapa: ["Recibida parcial", "Recibida", "Facturada", "Pagada"].includes(o.estado as string) ? "recepcion" : "oc", enlaces: { necesidad: origenSC ? { href: `/necesidades/${origenSC.idNm}`, ref: origenSC.folioNm } : undefined, solicitud: origenSC && o.id_sc ? { href: `/necesidades/${origenSC.idNm}/solicitud/${o.id_sc}`, ref: origenSC.folio } : undefined, oc: { ref: o.num_oc as string } } }}
        titulo={[o.num_oc, etiquetaProyecto(proy?.nombre, proy?.cliente)].filter(Boolean).join(" · ")}
        subtitulo={`Proveedor: ${uno<{ razon_social: string }>(o.entidades)?.razon_social ?? ""}`}
      />
      <div className="max-w-screen-xl mx-auto p-6 space-y-4">
        <BarraNavegacion volverA="/compras" />
        <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600">
          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${COLOR_ESTADO[o.estado] ?? ""}`}>
            {o.estado}
          </span>
          <span>Fecha {fecha(o.fecha)}</span>
          {nombre(o.id_solicitante) && <span>Solicita: {nombre(o.id_solicitante)}</span>}
          {o.aprobada_en && (
            <span>
              Aprobada por {nombre(o.id_aprobador)} el {fecha(String(o.aprobada_en).slice(0, 10))}
            </span>
          )}
          {proy && (
            <Link href={`/proyectos/${proy.id_proyecto}?tab=compras`} className="text-verde hover:underline">
              Ver proyecto
            </Link>
          )}
          {origenSC && (
            <span>
              Origen:{" "}
              <Link href={`/necesidades/${origenSC.idNm}`} className="text-verde underline font-semibold">
                {origenSC.folio} ({origenSC.folioNm})
              </Link>
            </span>
          )}
          {uno<{ num_solicitud: string }>(o.solicitudes) && (
            <span>Origen: {uno<{ num_solicitud: string }>(o.solicitudes)?.num_solicitud}</span>
          )}
        </div>
        {puedeEnviar && (
          <div className="flex flex-wrap items-center gap-2 text-xs bg-white border border-gray-200 rounded px-3 py-2">
            <span className="font-semibold text-verde">Proveedor</span>
            <span>{prov?.razon_social}</span>
            <span className="ml-auto flex items-center gap-1.5">
              <a href={`/compras/${id}/pdf/archivo`} target="_blank" rel="noopener noreferrer" className="border border-gray-300 bg-white text-gray-800 text-[11px] font-semibold px-2 py-0.5 rounded">
                PDF de la orden
              </a>
              {o.estado === "Enviada" && (
                <BotonReversar
                  confirmacion={`Reversar el envio de ${o.num_oc}? Vuelve a Aprobada. Lo que ya se envio al proveedor no se puede retirar.`}
                  accion={reversarEnvioOc.bind(null, id)}
                />
              )}
              <EnvioDocumento
                etiqueta="Enviar al proveedor"
                titulo={`Enviar ${o.num_oc}`}
                proveedor={{ nombre: prov?.razon_social ?? "", email: prov?.email ?? null, telefono: prov?.telefono ?? null }}
                prefijoTelefono={(pais?.prefijo_telefono as string | null) ?? "56"}
                pdfUrl={`/compras/${id}/pdf/archivo`}
                nombreArchivo={`${o.num_oc}.pdf`}
                asunto={textos.asunto}
                cuerpo={textos.cuerpo}
                textoWhatsApp={textos.whatsapp}
                bloqueo={["Aprobada", "Enviada", "Recibida parcial", "Recibida", "Facturada", "Pagada"].includes(o.estado) ? null : `La orden esta ${o.estado.toLowerCase()}: se envia una vez aprobada.`}
                enviarCorreo={enviarOcPorCorreo.bind(null, id)}
                registrar={registrarEnvioOc.bind(null, id)}
                emailRemitente={v.email}
              />
            </span>
          </div>
        )}
        {o.modalidad_entrega === "Retiro" && (
          <RetiroOC
            idOC={id}
            inicial={{
              idTransportista: o.id_transportista == null ? null : Number(o.id_transportista),
              idVehiculo: o.id_vehiculo == null ? null : Number(o.id_vehiculo),
            }}
            transportistas={await cargarTransportes(supabase, Number(o.id_pais))}
            carga={await cargarCarga(supabase, { oc: id })}
            cotizacion={{
              origen: (prov as { direccion?: string | null } | null)?.direccion ?? "",
              destino: (o.direccion_entrega as string | null) || proy?.direccion || "Bodega Centro Panel",
              fecha: ((o.fecha_entrega as string | null) ?? "").slice(0, 10),
              existentes: ((await supabase.from("flete_cotizaciones").select("id, estado").eq("id_oc", id).order("id", { ascending: false })).data ?? []).map((c) => ({ id: Number(c.id), estado: c.estado as string })),
            }}
            puedeEditar={v.puede_editar || tienePerfilAdmin(v)}
          />
        )}
        <EditorOC
          oc={{
            id,
            id_pais: Number(o.id_pais),
            num_oc: o.num_oc,
            estado: o.estado,
            fecha_entrega: o.fecha_entrega,
            direccion_entrega: o.direccion_entrega,
            modalidad_entrega: (o.modalidad_entrega as "Despacho" | "Retiro") ?? "Despacho",
            contacto_entrega: o.contacto_entrega,
            telefono_entrega: o.telefono_entrega,
            email_entrega: o.email_entrega,
            condiciones_pago: o.condiciones_pago,
            anticipo_pct: Number(o.anticipo_pct ?? 0),
            anticipo_monto: Number(o.anticipo_monto ?? 0),
            notas: o.notas,
            total: Number(o.total),
            id_partida: o.id_partida != null ? Number(o.id_partida) : null,
            motivo_rechazo: o.motivo_rechazo,
            moneda: o.moneda,
            subtotal: Number(o.subtotal),
            descuento_tipo: (o.descuento_tipo as "pct" | "monto") ?? "pct",
            descuento_valor: Number(o.descuento_valor ?? 0),
            descuento_monto: Number(o.descuento_monto ?? 0),
            subtotal_neto: Number(o.subtotal_neto),
            iva_pct: Number(o.iva_pct ?? 0),
            iva_monto: Number(o.iva_monto ?? 0),
            impuesto: impuestoDelPais(Number(o.id_pais)),
          }}
          lineas={(lineas ?? []).map((l) => ({
            id: Number(l.id),
            sku: (l.sku as string | null) ?? null,
            descripcion: l.descripcion as string,
            unidades: Number(l.unidades),
            costo_unitario: Number(l.costo_unitario),
            recibido: Number(l.recibido),
            esCargo: l.id_materia_prima == null && l.id_producto == null,
            sinMaestra: (l.id_materia_prima != null || l.id_producto != null) && !asignadas.has(`${l.id_materia_prima ?? ""}:${l.id_producto ?? ""}`),
          }))}
          partidas={(partidas ?? []).map((p) => ({ id: Number(p.id), nombre: p.nombre as string }))}
          guias={(guiasDb ?? []).map((g) => ({
            id: Number(g.id),
            numero: g.numero as string | null,
            fecha: g.fecha as string,
            notas: g.notas as string | null,
            id_factura: g.id_factura != null ? Number(g.id_factura) : null,
            lineas: (recs ?? [])
              .filter((r) => Number(r.id_guia) === Number(g.id))
              .map((r) => ({ descripcion: desc.get(Number(r.id_detalle)) ?? "", cantidad: Number(r.cantidad) })),
          }))}
          facturas={(facturasDb ?? []).map((f) => ({
            id: Number(f.id),
            numero: f.numero as string,
            fecha: f.fecha as string,
            neto: Number(f.neto),
            iva: Number(f.iva),
            total: Number(f.total),
            cierra_oc: Boolean(f.cierra_oc),
          }))}
          pagos={(pagos ?? []).map((p) => ({
            id_mov: Number(p.id_mov),
            monto: Number(p.monto),
            fecha: p.fecha as string | null,
            estado_pago: p.estado_pago as string,
            documento: p.documento as string | null,
            comentario: p.comentario as string | null,
            anticipo_oc: Boolean(p.anticipo_oc),
            id_oc_factura: p.id_oc_factura != null ? Number(p.id_oc_factura) : null,
          }))}
          cuentas={(cuentas ?? []).map((c) => ({ id: Number(c.id_cuenta), alias: c.alias as string }))}
          categorias={(cats ?? []).map((c) => ({ id: Number(c.id_categoria), nombre: c.nombre as string }))}
          puedeAprobar={Boolean(aprueba)}
          puedeCrear={v.puede_crear}
          esAdmin={tienePerfilAdmin(v)}
          esAdministrador={v.rol === "Administrador"}
          puedePagar={Boolean(v.fin_pagar_gastos)}
        />
        <AdjuntosOC
          idOc={id}
          guias={(guiasDb ?? []).map((g) => ({ id: Number(g.id), numero: (g.numero as string | null) ?? `#${g.id}` }))}
          facturas={(facturasDb ?? []).map((f) => ({ id: Number(f.id), numero: f.numero as string }))}
          adjuntos={(adjuntosOc ?? []).map((a) => ({
            id: Number(a.id),
            nombre: a.nombre as string,
            tamano: a.tamano as number | null,
            subido_en: a.subido_en as string,
            id_guia: a.id_guia != null ? Number(a.id_guia) : null,
            id_factura: a.id_factura != null ? Number(a.id_factura) : null,
          }))}
          puedeEditar={v.puede_crear}
        />
      </div>
    </div>
  );
}
