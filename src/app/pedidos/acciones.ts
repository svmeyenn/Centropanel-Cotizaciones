"use server";

import { createClient } from "@/lib/supabase/server";
import { requerirVendedor, tienePerfilAdmin } from "@/lib/sesion";
import { revalidatePath } from "next/cache";
import { ESQUEMA } from "@/lib/supabase/esquema";

// Convierte una cotizacion en pedido. Todo el trabajo lo hace generar_pedido()
// en la base, en una sola transaccion: copia cabecera y lineas y deja la
// cotizacion Aceptada. Si se hiciera por pasos desde aqui, un fallo a mitad
// dejaria una cotizacion aceptada sin pedido.
export async function generarPedido(
  idCotizacion: number,
  entrega?: string | null
) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite generar pedidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generar_pedido", {
    p_cotizacion: idCotizacion,
    // La fecha comprometida se pide aqui, que es cuando se sabe: despues
    // nadie vuelve a la ficha a ponerla.
    p_entrega: entrega || null,
  });

  if (error) return { error: error.message };

  // La base deja al lead como Cliente y rechaza sus otras cotizaciones abiertas.
  revalidatePath("/pedidos");
  revalidatePath(`/cotizaciones/${idCotizacion}`);
  revalidatePath("/cotizaciones");
  revalidatePath("/leads");
  return { ok: true, id: Number(data) };
}

// Recostea UN pedido: lleva el costo de sus lineas al vigente. Es la unica via para mover el
// costo de un pedido --el recosteo general no lo toca--, y un pedido con facturas no se
// recostea. Lo valida y lo hace la base (pedido_recostear).
export async function recostearPedido(id: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) return { error: "Solo el administrador puede recostear un pedido." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pedido_recostear", { p_pedido: id });
  if (error) return { error: error.message };

  revalidatePath(`/pedidos/${id}`);
  revalidatePath("/pedidos");
  const r = (data ?? {}) as { lineas?: number; costo_antes?: number; costo_despues?: number };
  return {
    ok: true,
    lineas: Number(r.lineas ?? 0),
    antes: Number(r.costo_antes ?? 0),
    despues: Number(r.costo_despues ?? 0),
  };
}

export interface DatosPedido {
  fecha: string;
  estado: string;
  direccion_despacho: string;
  tiempo_entrega: string;
  // La comprometida con el cliente y la que ocurrio de verdad. El plazo en
  // palabras sirve para el documento; estas dos son las que dicen si la
  // entrega esta encima o ya se paso.
  fecha_entrega_esperada: string;
  fecha_entrega_efectiva: string;
  notas: string;
  id_vendedor: number | null;
}

export async function actualizarPedido(id: number, d: DatosPedido) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar pedidos." };
  }
  if (!d.id_vendedor) return { error: "Elija el ejecutivo." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("pedidos")
    .update({
      id_vendedor: d.id_vendedor,
      fecha: d.fecha,
      estado: d.estado,
      direccion_despacho: d.direccion_despacho.trim() || null,
      tiempo_entrega: d.tiempo_entrega.trim() || null,
      fecha_entrega_esperada: d.fecha_entrega_esperada || null,
      fecha_entrega_efectiva: d.fecha_entrega_efectiva || null,
      notas: d.notas.trim() || null,
    })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath(`/pedidos/${id}`);
  revalidatePath("/pedidos");
  return { ok: true };
}

// El recargo del medio nuevo pasa al pedido y su total cambia con el.
export async function cambiarMedioPagoPedido(id: number, idMedio: number) {
  const supabase = await createClient();
  const { error } = await supabase.rpc("pedido_cambiar_medio_pago", { p_pedido: id, p_medio: idMedio });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${id}`);
  revalidatePath("/pedidos");
  return { ok: true };
}

export interface LineaPedido {
  id: number;
  // Posicion de la linea en el pedido (1, 2, 3...), tal como quedo en pantalla.
  orden?: number;
  unidades: number;
  // Precio neto, ya con el descuento de la linea.
  valor_unitario: number;
  precio_lista?: number | null;
  descuento_pct?: number;
}

// Las lineas del pedido si se editan: el pedido es el documento vivo, a
// diferencia de la cotizacion, que queda congelada al generarlo.
export async function actualizarLineasPedido(
  idPedido: number,
  lineas: LineaPedido[]
) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar pedidos." };
  }
  const supabase = await createClient();
  for (const l of lineas) {
    const { error } = await supabase
      .from("pedido_detalle")
      .update({
        ...(l.orden != null ? { orden: l.orden } : {}),
        unidades: l.unidades,
        valor_unitario: l.valor_unitario,
        precio_lista: l.descuento_pct ? (l.precio_lista ?? l.valor_unitario) : null,
        descuento_pct: l.descuento_pct ?? 0,
      })
      .eq("id", l.id);
    if (error) return { error: error.message };
  }
  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true };
}

// Productos que se agregan al pedido; la base no lo deja si ya genero su necesidad de material.
export async function agregarLineasPedido(
  idPedido: number,
  lineas: { orden: number; id_producto: number; descripcion: string; unidades: number; valor_unitario: number; precio_lista?: number | null; descuento_pct?: number }[]
) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar pedidos." };
  }
  if (lineas.length === 0) return { ok: true };
  const supabase = await createClient();
  const { error } = await supabase.from("pedido_detalle").insert(
    lineas.map((l) => ({
      id_pedido: idPedido,
      orden: l.orden,
      id_producto: l.id_producto,
      descripcion: l.descripcion,
      unidades: l.unidades,
      valor_unitario: l.valor_unitario,
      precio_lista: l.descuento_pct ? (l.precio_lista ?? l.valor_unitario) : null,
      descuento_pct: l.descuento_pct ?? 0,
    }))
  );
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true };
}

// Los tres descuentos generales del pedido, en monto.
export async function actualizarDescuentosPedido(idPedido: number, montos: [number, number, number]) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar pedidos." };
  }
  if (montos.some((m) => !(m >= 0))) return { error: "Un descuento no puede ser negativo." };
  const supabase = await createClient();
  const { error } = await supabase
    .from("pedidos")
    .update({ descuento_monto: montos[0], descuento2_monto: montos[1], descuento3_monto: montos[2] })
    .eq("id", idPedido);
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/pedidos");
  return { ok: true };
}

export async function quitarLineaPedido(id: number, idPedido: number) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar pedidos." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("pedido_detalle").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true };
}

// Reparte las necesidades del pedido entre los proveedores que las tienen en
// su maestra y crea un documento por cada uno. Devuelve tambien lo que quedo
// sin proveedor, que es lo que hay que salir a buscar a mano.
export async function generarSolicitudes(idPedido: number) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite generar solicitudes." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("generar_solicitudes", {
    p_pedido: idPedido,
  });
  if (error) return { error: error.message };

  const r = (data ?? {}) as {
    solicitudes?: number;
    existentes?: number;
    sin_proveedor?: string[];
  };
  revalidatePath(`/pedidos/${idPedido}`);
  return {
    ok: true,
    solicitudes: Number(r.solicitudes ?? 0),
    existentes: Number(r.existentes ?? 0),
    sinProveedor: r.sin_proveedor ?? [],
  };
}

// Autorizar que un pedido genere solicitudes de compra aunque su pie no este cubierto.
// Es exclusivo de un administrador y deja anotado quien y por que; la base lo vuelve a exigir.
export async function autorizarSinPie(idPedido: number, motivo: string) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo un administrador puede autorizar generar solicitudes sin el pie completo." };
  }
  if (motivo.trim().length < 5) {
    return { error: "Escriba el motivo de la autorizacion (al menos 5 caracteres)." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pedido_autorizar_sin_pie", {
    p_pedido: idPedido,
    p_motivo: motivo.trim(),
  });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true, mensaje: (data as string) ?? "Autorizado." };
}

export async function revocarSinPie(idPedido: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo un administrador puede revocar la autorizacion." };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("pedido_revocar_sin_pie", { p_pedido: idPedido });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true, mensaje: (data as string) ?? "Autorizacion revocada." };
}

export async function cambiarEstadoSolicitud(
  id: number,
  idPedido: number,
  estado: string
) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite modificar solicitudes." };
  }
  const supabase = await createClient();
  const { error } = await supabase
    .from("solicitudes")
    .update({ estado })
    .eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath(`/solicitudes/${id}`);
  return { ok: true };
}

// --- cuenta corriente del pedido -------------------------------------------

export interface DatosPago {
  fecha: string;
  monto: number;
  medio: string;
  referencia: string;
  notas: string;
  // Lo que cobra el procesador por este pago, con IVA incluido. Solo lo define un administrador o supervisor; vacio queda por definir.
  gasto?: number | null;
}

export async function registrarPago(idPedido: number, d: DatosPago) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite registrar pagos." };
  }
  if (!d.monto) return { error: "Indique el monto." };

  const conGasto = d.gasto != null && Number.isFinite(d.gasto);
  if (conGasto && !tienePerfilAdmin(v)) return { error: "Solo un administrador o supervisor define el gasto financiero." };

  const supabase = await createClient();
  const { data: pago, error } = await supabase
    .from("pagos_pedido")
    .insert({
      id_pedido: idPedido,
      fecha: d.fecha,
      monto: d.monto,
      medio: d.medio.trim() || null,
      referencia: d.referencia.trim() || null,
      notas: d.notas.trim() || null,
      id_vendedor: v.id,
    })
    .select("id")
    .single();
  if (error) return { error: error.message };

  if (conGasto && pago) {
    const { error: errorGasto } = await supabase.rpc("pago_definir_gasto", { p_pago: pago.id, p_monto: d.gasto });
    if (errorGasto) {
      revalidatePath(`/pedidos/${idPedido}`);
      return { error: `El pago quedo registrado, pero el gasto financiero no: ${errorGasto.message} Definalo desde la tabla de pagos.` };
    }
  }

  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/pedidos");
  // El cobro nace tambien como ingreso por confirmar.
  revalidatePath("/ingresos");
  return { ok: true };
}

// Un pago mal cargado se anula borrandolo: solo el administrador, porque la
// cuenta corriente es el respaldo de lo que se cobro.
export async function anularPago(id: number, idPedido: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo el administrador puede anular un pago." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("pagos_pedido").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/ingresos");
  return { ok: true };
}

// Borrar la solicitud es la unica forma de volver a pedirle a ese proveedor:
// generar de nuevo respeta las que ya existen.
export async function eliminarSolicitud(id: number, idPedido: number) {
  const v = await requerirVendedor();
  if (!v.puede_editar && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite eliminar solicitudes." };
  }
  const supabase = await createClient();
  const { error } = await supabase.from("solicitudes").delete().eq("id", id);
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true };
}

// --- facturacion ------------------------------------------------------------

// Registra un documento tributario del pedido. No lo emite: eso lo hace el
// sistema de facturacion electronica, y aqui se guarda su numero para amarrar
// pedido y documento.
//
// Se factura contra los depositos del cliente, asi que un pedido puede llevar
// varios documentos --anticipo, saldo-- y alguna nota de credito. El monto va
// en bruto; sin monto se factura lo que falte. El pedido queda Facturado solo
// cuando los documentos cubren el total: eso lo decide la base.
// El ultimo folio registrado de cada serie --factura, boleta y nota de credito-- en el mercado del pedido. Cada serie
// lleva su propia numeracion; sirve de referencia al escribir el siguiente.
export async function ultimosFolios(idPedido: number): Promise<Record<string, string | null>> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data: ped } = await supabase.from("pedidos").select("id_pais").eq("id", idPedido).single();
  const salida: Record<string, string | null> = { Factura: null, Boleta: null, "Nota de credito": null };
  if (!ped) return salida;
  const { data } = await supabase.from("facturas").select("tipo, numero").eq("id_pais", ped.id_pais).order("id", { ascending: false }).limit(60);
  for (const f of data ?? []) {
    const t = f.tipo as string;
    if (t in salida && salida[t] == null) salida[t] = f.numero as string;
  }
  return salida;
}

export async function facturarPedido(
  idPedido: number,
  numero: string,
  fecha: string,
  monto?: number | null,
  tipo: "Factura" | "Boleta" | "Nota de credito" = "Factura",
  entrega?: string | null
) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite facturar." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("facturar_pedido", {
    p_pedido: idPedido,
    p_numero: numero,
    p_fecha: fecha,
    p_vendedor: v.id,
    p_monto: monto ?? null,
    p_tipo: tipo,
    // Facturar es el ultimo momento en que alguien mira ese pedido: si la
    // entrega real no estaba anotada, se anota aqui.
    p_entrega: entrega || null,
  });

  if (error) {
    return {
      error:
        error.code === "23505"
          ? error.message.startsWith("Ya existe")
            ? error.message
            : `Ya existe un documento de esa serie con el numero ${numero.trim()}.`
          : error.message,
    };
  }

  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/pedidos");
  revalidatePath("/cobranza");
  revalidatePath("/facturas");
  return { ok: true, id: Number(data) };
}

// Lo que debe decir el documento de los despachos elegidos; la cuenta la hace la base.
export interface CuentaDespachos {
  total: number;
  neto: number;
  iva: number;
  anticipo: number;
  lineas: { sku: string | null; descripcion: string; cantidad: number; neto: number }[];
}

export async function cuentaDespachos(idPedido: number, despachos: number[]): Promise<{ error: string } | { cuenta: CuentaDespachos }> {
  await requerirVendedor();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cuenta_despachos", { p_pedido: idPedido, p_despachos: despachos });
  if (error) return { error: error.message };
  return { cuenta: data as CuentaDespachos };
}

export async function facturarDespachos(
  idPedido: number,
  despachos: number[],
  numero: string,
  fecha: string,
  tipo: "Factura" | "Boleta",
  entrega?: string | null
): Promise<{ error: string } | { id: number }> {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) return { error: "Su perfil no permite facturar." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("facturar_despachos", {
    p_pedido: idPedido,
    p_despachos: despachos,
    p_numero: numero,
    p_fecha: fecha || null,
    p_tipo: tipo,
    p_entrega: entrega || null,
  });
  if (error) {
    return {
      error:
        error.code === "23505" && !error.message.startsWith("Ya existe")
          ? `Ya existe un documento de esa serie con el numero ${numero.trim()}.`
          : error.message,
    };
  }
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/pedidos");
  revalidatePath("/cobranza");
  revalidatePath("/facturas");
  return { id: Number(data) };
}

// Anular un documento deja el pedido con lo que quede facturado: la base
// devuelve el estado que corresponda y reabre la obra si la venta ya no esta
// facturada entera. Solo el administrador.
export async function anularFactura(id: number, idPedido: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo el administrador puede anular un documento." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("anular_factura", { p_id: id });
  if (error) return { error: error.message };

  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/pedidos");
  revalidatePath("/cobranza");
  revalidatePath("/facturas");
  return { ok: true };
}

// --- Archivo de la factura ------------------------------------------------
// El documento tributario lo emite el sistema de facturacion electronica; aqui
// se guarda una copia (PDF o foto) para tenerla junto al pedido. El archivo va
// a Storage y en la tabla queda solo la ruta.

const TIPOS_FACTURA = [
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
];
const MAX_FACTURA = 10 * 1024 * 1024;

export async function subirArchivoFactura(
  idFactura: number,
  idPedido: number,
  datos: FormData
) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite adjuntar la factura." };
  }

  const archivo = datos.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) {
    return { error: "Seleccione un archivo." };
  }
  if (!TIPOS_FACTURA.includes(archivo.type)) {
    return { error: "Solo se aceptan archivos PDF, JPG, PNG o WEBP." };
  }
  if (archivo.size > MAX_FACTURA) {
    return { error: "El archivo no puede pesar mas de 10 MB." };
  }

  const supabase = await createClient();

  // La ruta lleva el ambiente adelante para que pruebas y produccion no se
  // pisen, y un sufijo de tiempo para no chocar al reemplazar el archivo.
  const ext = archivo.name.split(".").pop()?.toLowerCase() ?? "pdf";
  const ruta = `${ESQUEMA}/${idPedido}/${idFactura}-${Date.now()}.${ext}`;

  const { error: errSubida } = await supabase.storage
    .from("facturas")
    .upload(ruta, archivo, { contentType: archivo.type, upsert: false });
  if (errSubida) return { error: errSubida.message };

  // Si ya habia un archivo, se borra recien ahora: si la subida falla, el
  // anterior sigue disponible.
  const { data: previo } = await supabase
    .from("facturas")
    .select("archivo")
    .eq("id", idFactura)
    .single();

  const { error } = await supabase
    .from("facturas")
    .update({
      archivo: ruta,
      archivo_nombre: archivo.name,
      archivo_subido: new Date().toISOString(),
    })
    .eq("id", idFactura);

  if (error) {
    await supabase.storage.from("facturas").remove([ruta]);
    return { error: error.message };
  }

  if (previo?.archivo && previo.archivo !== ruta) {
    await supabase.storage.from("facturas").remove([previo.archivo]);
  }

  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true };
}

export async function quitarArchivoFactura(idFactura: number, idPedido: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo el administrador puede quitar la factura adjunta." };
  }

  const supabase = await createClient();
  const { data: previo } = await supabase
    .from("facturas")
    .select("archivo")
    .eq("id", idFactura)
    .single();

  const { error } = await supabase
    .from("facturas")
    .update({ archivo: null, archivo_nombre: null, archivo_subido: null })
    .eq("id", idFactura);
  if (error) return { error: error.message };

  if (previo?.archivo) {
    await supabase.storage.from("facturas").remove([previo.archivo]);
  }

  revalidatePath(`/pedidos/${idPedido}`);
  return { ok: true };
}

// El bucket es privado: para ver el archivo se pide un enlace firmado, valido
// por unos minutos.
export async function enlaceArchivoFactura(idFactura: number) {
  await requerirVendedor();
  const supabase = await createClient();

  const { data: f } = await supabase
    .from("facturas")
    .select("archivo")
    .eq("id", idFactura)
    .single();
  if (!f?.archivo) return { error: "Esta factura no tiene archivo adjunto." };

  const { data, error } = await supabase.storage
    .from("facturas")
    .createSignedUrl(f.archivo, 300);
  if (error) return { error: error.message };

  return { ok: true, url: data.signedUrl };
}

// Duplicar un pedido es duplicar la venta entera: cada pedido cuelga de su
// propia cotizacion, asi que la base copia la cotizacion con precios frescos y
// de ahi genera el pedido nuevo, listo para producir.
export async function duplicarPedido(id: number) {
  const v = await requerirVendedor();
  if (!v.puede_crear && !tienePerfilAdmin(v)) {
    return { error: "Su perfil no permite crear pedidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("duplicar_pedido", {
    p_pedido: id,
  });
  if (error) return { error: error.message };

  revalidatePath("/pedidos");
  revalidatePath("/cotizaciones");
  return { ok: true, id: Number(data) };
}

// Borrar un pedido: para el que se emitio por error. Se hace desde la ficha
// del pedido, no desde el listado: hay que estar adentro para ver lo que se
// lleva por delante. La base lo niega si hay pagos o documentos tributarios
// --eso se anula a mano, uno por uno-- y se lleva consigo las lineas y las
// solicitudes a proveedores. La cotizacion queda Aceptada y sin pedido, lista
// para volver a generarlo. El proyecto que el pedido creo por su cuenta se
// marca borrado, y sus ingresos y egresos se conservan.
export async function eliminarPedido(id: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo el administrador puede eliminar pedidos." };
  }

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("eliminar_pedido", { p_id: id });
  if (error) return { error: error.message };

  const r = (data ?? {}) as {
    en_uso?: boolean;
    facturas?: number;
    pagos?: number;
    necesidades?: number;
    ordenes?: number;
    num?: string;
  };
  if (r.en_uso) {
    const partes: string[] = [];
    if (Number(r.facturas))
      partes.push(
        `tiene ${r.facturas} documento(s) tributario(s) registrado(s)`
      );
    if (Number(r.pagos)) partes.push(`tiene ${r.pagos} pago(s) registrados`);
    if (Number(r.necesidades)) partes.push(`tiene ${r.necesidades} necesidad(es) de material sin anular`);
    if (Number(r.ordenes)) partes.push(`tiene ${r.ordenes} orden(es) de compra`);
    const cuentaCorriente = Number(r.facturas) || Number(r.pagos);
    return {
      error: `No se puede eliminar: ${partes.join(" y ")}. ${cuentaCorriente ? "Anule los pagos y documentos en la cuenta corriente del pedido" : "Anule primero la necesidad de material (con sus ordenes de compra)"}.`,
    };
  }

  revalidatePath("/pedidos");
  revalidatePath("/cotizaciones");
  revalidatePath("/proyectos");
  return { ok: true, num: r.num ?? "" };
}

// El costo del transporte de un pedido, con IVA incluido, cuando todavia no se tiene la factura. Entra al margen real de
// inmediato; al cargar la factura y aprobarse el egreso, este registro deja de contar y lo reemplaza el egreso.
export async function registrarCostoTransporte(idPedido: number, monto: number, comentario: string) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) return { error: "Solo un administrador o supervisor registra el costo de transporte." };
  if (!Number.isFinite(monto) || monto <= 0) return { error: "El monto no es valido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transporte_registrar", { p_pedido: idPedido, p_monto: monto, p_comentario: comentario });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/");
  return { ok: true };
}

export async function quitarCostoTransporte(id: number, idPedido: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) return { error: "Solo un administrador o supervisor quita el costo de transporte." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("transporte_quitar", { p_id: id });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/");
  return { ok: true };
}

// Otros gastos de un pedido que no son compras ni transporte --instalacion, comisiones, viaticos--, con IVA incluido y antes
// de tener la factura. Entran al margen real de inmediato; al cargar la factura y aprobarse el egreso, el egreso los reemplaza.
export async function registrarOtroGasto(idPedido: number, concepto: string, monto: number, comentario: string) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) return { error: "Solo un administrador o supervisor registra otros gastos del pedido." };
  if (!concepto.trim()) return { error: "Indique el concepto del gasto." };
  if (!Number.isFinite(monto) || monto <= 0) return { error: "El monto no es valido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("gasto_pedido_registrar", { p_pedido: idPedido, p_concepto: concepto, p_monto: monto, p_comentario: comentario });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/");
  return { ok: true };
}

export async function quitarOtroGasto(id: number, idPedido: number) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) return { error: "Solo un administrador o supervisor quita otros gastos del pedido." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("gasto_pedido_quitar", { p_id: id });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/");
  return { ok: true };
}

// El gasto financiero de un pago --lo que cobro el procesador, con IVA incluido--. Lo define solo un administrador o
// supervisor, cuando llega la liquidacion; vacio, queda por definir.
export async function definirGastoFinanciero(idPago: number, idPedido: number, monto: number | null) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) return { error: "Solo un administrador o supervisor define el gasto financiero." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("pago_definir_gasto", { p_pago: idPago, p_monto: monto });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/");
  return { ok: true };
}

// Despacho parcial o total: una guia con cuanto sale de cada linea. El estado del
// pedido (Despacho parcial / Despachado) y la fecha de entrega los ajusta la base.
export async function registrarDespacho(
  idPedido: number,
  d: { fecha: string; guia: string; notas: string; lineas: { id_detalle: number; cantidad: number }[] }
) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase.rpc("pedido_registrar_despacho", {
    p_pedido: idPedido,
    p_fecha: d.fecha || null,
    p_guia: d.guia,
    p_notas: d.notas,
    p_lineas: d.lineas,
  });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/pedidos");
  return { ok: true };
}

export async function anularDespacho(idDespacho: number, idPedido: number) {
  await requerirVendedor();
  const supabase = await createClient();
  const { error } = await supabase.rpc("pedido_anular_despacho", { p_despacho: idDespacho });
  if (error) return { error: error.message };
  revalidatePath(`/pedidos/${idPedido}`);
  revalidatePath("/pedidos");
  return { ok: true };
}

// --- Cierre con saldo impago ------------------------------------------------
// Cerrar congela el saldo que el cliente no pago y saca el pedido de lo
// pendiente; reabrir lo devuelve. La base valida el estado y que no falte
// facturar, y exige el motivo. Solo el administrador.
export async function cerrarPedido(id: number, motivo: string) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo el administrador puede cerrar un pedido." };
  }
  if (!motivo.trim()) return { error: "Indique el motivo del cierre." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("cerrar_pedido", { p_pedido: id, p_motivo: motivo.trim() });
  if (error) return { error: error.message };

  revalidatePath(`/pedidos/${id}`);
  revalidatePath("/pedidos");
  revalidatePath("/cobranza");
  return { ok: true };
}

export async function reabrirPedido(id: number, motivo: string) {
  const v = await requerirVendedor();
  if (!tienePerfilAdmin(v)) {
    return { error: "Solo el administrador puede reabrir un pedido." };
  }
  if (!motivo.trim()) return { error: "Indique el motivo de la reapertura." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("reabrir_pedido", { p_pedido: id, p_motivo: motivo.trim() });
  if (error) return { error: error.message };

  revalidatePath(`/pedidos/${id}`);
  revalidatePath("/pedidos");
  revalidatePath("/cobranza");
  return { ok: true };
}
