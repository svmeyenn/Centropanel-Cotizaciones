"use client";

import { Fragment, useMemo, useState, useTransition } from "react";
import { EtiquetaEstado } from "@/components/ProveedorEstados";
import { useRouter } from "next/navigation";
import BuscadorProducto from "@/components/BuscadorProducto";
import BotonDuplicar from "@/components/BotonDuplicar";
import GrupoCabecera from "@/components/GrupoCabecera";
import Link from "next/link";
import BarraNavegacion from "@/components/BarraNavegacion";
import ModalNuevoPanel from "@/components/ModalNuevoPanel";
import Ventana from "@/components/Ventana";
import VentanaCliente, { type FichaCliente } from "@/components/VentanaCliente";
import ModalNuevoCliente from "@/components/ModalNuevoCliente";
import type { MateriaVenta } from "@/components/Configurador";
import type { MedioPago } from "@/components/GestorMediosPago";
import { unidades as fmtUnid, sumarDias, fecha as fmtFecha, porcentaje, hoyISO, importe, redondea, limpia, textoMedidas } from "@/lib/formato";
import {
  crearCotizacion,
  actualizarCotizacion,
  type DatosCotizacion,
  type ItemBorrador,
} from "@/app/cotizaciones/acciones";
import type { Cliente, FormaPago, Pais, TipoDescuento } from "@/types/database";
import {
  grupoDe,
  GRUPO_FLETE,
  GRUPO_INSTALACIONES,
  GRUPO_PRODUCTOS,
  ROTULO_DESCUENTO_1,
  ROTULO_DESCUENTO_2,
  ROTULO_DESCUENTO_3,
} from "@/lib/descuentos";
import SelectorEstado from "@/components/SelectorEstado";
import DistanciaDespacho from "@/components/DistanciaDespacho";
import { IconoAsa, moverEn, useArrastrarFilas } from "@/components/ArrastrarFilas";

// Producto tal como lo ve el vendedor: sin costo_unitario, porque el catalogo
// llega por v_catalogo_venta (el RLS impide a un Vendedor ver costos).
export interface ProductoVenta {
  id: number;
  // Codigo del producto (PLU).
  sku?: string | null;
  descripcion: string;
  tipo: string;
  familia: string | null;
  subfamilia: string | null;
  precio_venta: number;
  // Producto cuyo valor se pacta en cada cotizacion (mano de obra, flete,
  // descuento): son los unicos que pueden ir en cero.
  precio_manual?: boolean | null;
  // Panel estandar (estrella): lo marca el administrador del catalogo.
  es_estandar?: boolean;
  // Medidas maximas del panel.
  largo_max?: number | null;
  ancho_max?: number | null;
}

interface Props {
  modo: "crear" | "editar" | "ver";
  id?: number;
  clientes: Cliente[];
  paises: Pais[];
  esAdminGeneral: boolean;
  formasPago: FormaPago[];
  mediosPago: MedioPago[];
  productos: ProductoVenta[];
  // Grupo de descuento de cada producto del catalogo (Productos, Flete o
  // Instalaciones), configurado en el catalogo.
  grupoPorProducto?: Record<number, string>;
  // Insumos para el panel emergente que crea un panel sin salir del cotizador.
  materias: MateriaVenta[];
  puedeCrearPanel: boolean;
  ivaPorPais: Record<number, number>;
  // Largo y ancho maximo de cada panel, para la leyenda bajo la descripcion.
  medidas?: Record<number, { largo: number; ancho: number }>;
  inicial: DatosCotizacion;
  numCotizacion?: string | null;
  estado?: string;
  puedeEditar: boolean;
  // El margen solo lo ve quien puede ver costos.
  verMargen?: boolean;
  // Costo de hoy de cada producto del catalogo: vale cuando la linea se
  // grabo sin costo.
  costoPorProducto?: Record<number, number>;
}

export default function EditorCotizacion(p: Props) {
  const router = useRouter();
  const [d, setD] = useState<DatosCotizacion>(p.inicial);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [pendiente, empezar] = useTransition();

  // En modo "ver" nada se edita hasta pulsar Modificar, igual que el boton
  // Visualizar de Access dejaba el formulario en solo lectura.
  const [editable, setEditable] = useState(p.modo !== "ver");
  const soloLectura = !editable || !p.puedeEditar;
  // En documentos ya guardados la distancia se consulta solo si se cambia la direccion.
  const [dirTocada, setDirTocada] = useState(false);

  // --- alta de items ---
  const [prodSel, setProdSel] = useState<string>("");
  const [cantidad, setCantidad] = useState<string>("1");
  const [valorUnit, setValorUnit] = useState<string>("");
  // Fila cuya cantidad se esta tecleando, con el texto crudo del campo.
  const [unidEditando, setUnidEditando] = useState<{
    i: number;
    texto: string;
  } | null>(null);

  // Paneles creados desde el panel emergente durante esta sesion. Se guardan
  // aparte y no se recarga la pagina: recargar descartaria la cotizacion en
  // curso, que es justo lo que hay que evitar.
  const [productosExtra, setProductosExtra] = useState<ProductoVenta[]>([]);
  const [modalPanel, setModalPanel] = useState(false);

  // Igual que con los paneles: los clientes creados durante esta sesion se
  // agregan a la lista sin recargar, que descartaria la cotizacion en curso.
  const [clientesExtra, setClientesExtra] = useState<Cliente[]>([]);
  const [modalCliente, setModalCliente] = useState(false);
  // Ficha del cliente elegido, para completar sus datos sin salir.
  const [fichaCliente, setFichaCliente] = useState(false);

  const listaClientes = useMemo(() => {
    const vistos = new Set(p.clientes.map((c) => c.id));
    return [...p.clientes, ...clientesExtra.filter((c) => !vistos.has(c.id))];
  }, [p.clientes, clientesExtra]);

  const clienteElegido = useMemo(
    () => listaClientes.find((c) => c.id === d.id_cliente) ?? null,
    [listaClientes, d.id_cliente]
  );

  // El mercado de la cotizacion es el de su cliente: las formas y medios de
  // pago y el IVA que se ofrecen son los de ese pais.
  const idPaisDoc =
    clienteElegido?.id_pais ?? (p.paises.length === 1 ? p.paises[0].id : null);
  const formasDelPais = p.formasPago.filter((f) => f.id_pais === idPaisDoc);
  const mediosDelPais = p.mediosPago.filter((m) => m.id_pais === idPaisDoc);
  const tasaIva = p.ivaPorPais[idPaisDoc ?? p.paises[0]?.id ?? 0] ?? 0;
  const nombreImpuesto =
    p.paises.find((x) => x.id === idPaisDoc)?.codigo === "PE" ? "IGV" : "IVA";
  // La moneda del documento es la de su pais: fija los decimales de cada cuenta,
  // igual que lo hace la base de datos.
  const moneda = p.paises.find((x) => x.id === idPaisDoc)?.moneda_base ?? "CLP";

  const catalogo = useMemo(() => {
    const vistos = new Set(p.productos.map((x) => x.id));
    return [...p.productos, ...productosExtra.filter((x) => !vistos.has(x.id))];
  }, [p.productos, productosExtra]);

  // --- totales, con la misma formula que la vista v_cotizacion_totales ---
  const subtotal = useMemo(
    () => limpia(d.items.reduce((s, it) => s + it.unidades * it.valor_unitario, 0)),
    [d.items]
  );

  // Cada descuento va sobre su propia base: productos, flete e instalaciones.
  // Misma regla que fn_sincronizar_descuento en la base.
  const bases = useMemo(() => {
    const b: Record<string, number> = {
      [GRUPO_PRODUCTOS]: 0,
      [GRUPO_FLETE]: 0,
      [GRUPO_INSTALACIONES]: 0,
    };
    for (const it of d.items) {
      b[grupoDe(p.grupoPorProducto, it.id_producto)] +=
        it.unidades * it.valor_unitario;
    }
    return b;
  }, [d.items, p.grupoPorProducto]);
  const baseProductos = bases[GRUPO_PRODUCTOS];
  const baseFlete = bases[GRUPO_FLETE];
  const baseInstalaciones = bases[GRUPO_INSTALACIONES];

  // El descuento se mantiene coherente en los dos sentidos: se escribe el % o
  // el monto y el otro se recalcula. Misma regla que SincronizarDescuento.
  const descuento = useMemo(() => {
    if (d.descuento_tipo === "Porcentaje") {
      const pct = Math.min(Math.max(d.descuento_pct, 0), 100);
      return redondea((baseProductos * pct) / 100, moneda);
    }
    return Math.min(Math.max(d.descuento_monto, 0), baseProductos);
  }, [d.descuento_tipo, d.descuento_pct, d.descuento_monto, baseProductos, moneda]);

  const descuento2 = useMemo(() => {
    if (d.descuento2_tipo === "Porcentaje") {
      const pct = Math.min(Math.max(d.descuento2_pct, 0), 100);
      return redondea((baseFlete * pct) / 100, moneda);
    }
    return Math.min(Math.max(d.descuento2_monto, 0), baseFlete);
  }, [d.descuento2_tipo, d.descuento2_pct, d.descuento2_monto, baseFlete, moneda]);

  const descuento3 = useMemo(() => {
    if (d.descuento3_tipo === "Porcentaje") {
      const pct = Math.min(Math.max(d.descuento3_pct, 0), 100);
      return redondea((baseInstalaciones * pct) / 100, moneda);
    }
    return Math.min(Math.max(d.descuento3_monto, 0), baseInstalaciones);
  }, [d.descuento3_tipo, d.descuento3_pct, d.descuento3_monto, baseInstalaciones, moneda]);

  const totalNeto = limpia(subtotal - descuento - descuento2 - descuento3);

  // Margen de la venta: lo que queda sobre el costo de lo cotizado. Se
  // recalcula solo al cambiar lineas, cantidades, precios o descuento.
  const costoDe = (it: ItemBorrador) =>
    Number(it.costo_unitario ?? 0) ||
    (it.id_producto != null ? (p.costoPorProducto?.[it.id_producto] ?? 0) : 0);
  const costoTotal = d.items.reduce(
    (s, it) => s + Number(it.unidades) * costoDe(it),
    0
  );
  const itemsSinCosto = d.items.filter((it) => costoDe(it) === 0).length;
  const margen = totalNeto - costoTotal;
  const margenPct = totalNeto > 0 ? (margen / totalNeto) * 100 : 0;
  const iva = redondea(totalNeto * tasaIva, moneda);
  const total = limpia(totalNeto + iva);

  // La comision del medio de pago no se descuenta del precio: se recarga sobre
  // el total, dividiendo por (1 - comision), para que a Centro Panel le llegue
  // integro lo cotizado.
  const medio = p.mediosPago.find((m) => m.id === d.id_medio_pago) ?? null;
  const comisionPct = medio?.comision_pct ?? 0;
  const medioNombre = medio?.nombre ?? "";
  const totalConComision =
    comisionPct > 0 && comisionPct < 100
      ? redondea(total / (1 - comisionPct / 100), moneda)
      : total;

  const pctMostrado =
    d.descuento_tipo === "Porcentaje"
      ? d.descuento_pct
      : baseProductos > 0
        ? Math.round((descuento / baseProductos) * 10000) / 100
        : 0;

  const pct2Mostrado =
    d.descuento2_tipo === "Porcentaje"
      ? d.descuento2_pct
      : baseFlete > 0
        ? Math.round((descuento2 / baseFlete) * 10000) / 100
        : 0;

  const pct3Mostrado =
    d.descuento3_tipo === "Porcentaje"
      ? d.descuento3_pct
      : baseInstalaciones > 0
        ? Math.round((descuento3 / baseInstalaciones) * 10000) / 100
        : 0;

  function set<K extends keyof DatosCotizacion>(k: K, v: DatosCotizacion[K]) {
    setD((x) => ({ ...x, [k]: v }));
  }

  // Un cliente de otro mercado trae otras condiciones: se conserva la forma y
  // el medio si existen en su pais; si no, se propone la forma por defecto de
  // ese pais y el medio queda por elegir.
  function elegirCliente(id: number | null) {
    const nuevo = listaClientes.find((c) => c.id === id) ?? null;
    const pais = nuevo?.id_pais ?? idPaisDoc;
    setD((x) => {
      const formaOk = p.formasPago.some(
        (f) => f.id === x.id_forma_pago && f.id_pais === pais
      );
      const medioOk = p.mediosPago.some(
        (m) => m.id === x.id_medio_pago && m.id_pais === pais
      );
      return {
        ...x,
        id_cliente: id,
        id_forma_pago: formaOk
          ? x.id_forma_pago
          : (p.formasPago.find((f) => f.id_pais === pais && f.por_defecto)?.id ?? null),
        id_medio_pago: medioOk ? x.id_medio_pago : null,
      };
    });
  }

  // El codigo de la linea: el que quedo grabado, o el del catalogo si la
  // linea es de una cotizacion vieja que todavia no lo traia.
  const skuDe = (it: ItemBorrador) =>
    it.sku ??
    (it.id_producto != null
      ? (p.productos.find((x) => x.id === it.id_producto)?.sku ?? "")
      : "");

  // Lo que va a sumar la linea que se esta armando, antes de agregarla: con
  // paneles de varios miles por unidad, la multiplicacion mental es justo
  // donde se cuela el error.
  const totalLineaNueva = useMemo(() => {
    const prod = catalogo.find((x) => x.id === Number(prodSel));
    if (!prod) return null;
    const unid = Number(cantidad);
    const valor = valorUnit.trim() ? Number(valorUnit) : prod.precio_venta;
    if (!Number.isFinite(unid) || !Number.isFinite(valor)) return null;
    return unid * valor;
  }, [catalogo, prodSel, cantidad, valorUnit]);

  function agregarItem() {
    setError(null);
    const idProd = Number(prodSel);
    const unid = Number(cantidad);
    if (!idProd || !unid || unid <= 0) {
      setError("Elija un producto e indique las unidades.");
      return;
    }
    const prod = catalogo.find((x) => x.id === idProd);
    if (!prod) return;
    // Valor unitario editable: para flete y mano de obra el precio se pacta en
    // cada cotizacion; si se deja vacio se usa el del catalogo.
    const valor = valorUnit.trim() ? Number(valorUnit) : prod.precio_venta;
    if (!valor && !prod.precio_manual) {
      setError(
        `"${prod.descripcion}" no tiene precio de venta. Cargueselo en el catalogo o escriba el valor unitario.`
      );
      return;
    }
    const item: ItemBorrador = {
      id_producto: prod.id,
      sku: prod.sku ?? null,
      descripcion: prod.descripcion,
      unidades: unid,
      valor_unitario: valor,
      costo_unitario: 0,
    };
    setD((x) => ({ ...x, items: [...x.items, item] }));
    setProdSel("");
    setCantidad("1");
    setValorUnit("");
  }

  // Cambia el orden de las lineas; al grabar, el orden de la pantalla es el que queda.
  const arrastre = useArrastrarFilas((desde, hasta) => {
    setUnidEditando(null);
    setD((x) => ({ ...x, items: moverEn(x.items, desde, hasta) }));
  }, d.items.length);

  function cambiarTitulo(i: number, titulo: string) {
    setD((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, titulo } : it)) }));
  }

  function quitarItem(i: number) {
    setUnidEditando(null);
    setD((x) => ({ ...x, items: x.items.filter((_, j) => j !== i) }));
  }

  // Las unidades se corrigen sobre la misma linea. Antes habia que quitar el
  // producto y volver a agregarlo, lo que mandaba la linea al final de la
  // cotizacion y obligaba a reescribir el valor pactado.
  //
  // Mientras se teclea el texto se guarda tal cual --un campo a medio escribir,
  // o vacio, no es una cantidad-- y solo se lleva al item cuando es un numero
  // valido; al salir del campo se descarta lo que no lo era y la linea se queda
  // con la ultima cantidad buena.
  function cambiarUnidades(i: number, texto: string) {
    setUnidEditando({ i, texto });
    const n = Number(texto);
    if (texto.trim() !== "" && Number.isFinite(n) && n > 0)
      setD((x) => ({
        ...x,
        items: x.items.map((it, j) => (j === i ? { ...it, unidades: n } : it)),
      }));
  }

  // Descuento de una linea en %: el precio de lista queda guardado y el valor unitario pasa a ser el neto, que es lo
  // que suman los totales. En 0 la linea vuelve a su precio de lista.
  function cambiarDescuentoLinea(i: number, texto: string) {
    const n = Number(texto.replace(",", "."));
    const pct = Number.isFinite(n) ? Math.min(Math.max(n, 0), 100) : 0;
    setD((x) => ({
      ...x,
      items: x.items.map((it, j) => {
        if (j !== i) return it;
        const lista = it.precio_lista ?? it.valor_unitario;
        return pct > 0
          ? { ...it, precio_lista: lista, descuento_pct: pct, valor_unitario: redondea(lista * (1 - pct / 100), moneda) }
          : { ...it, precio_lista: null, descuento_pct: 0, valor_unitario: lista };
      }),
    }));
  }

  // Lleva los km de la ruta a la linea de flete, como unidades (solo ida). La
  // persona lo confirma al pulsar y puede corregirlo despues.
  function usarKmEnFlete(km: number) {
    const i = d.items.findIndex((it) => grupoDe(p.grupoPorProducto, it.id_producto) === GRUPO_FLETE);
    if (i < 0) {
      setAviso("Agregue primero la línea de Transporte (flete) y vuelva a pulsar.");
      return;
    }
    setUnidEditando(null);
    setD((x) => ({ ...x, items: x.items.map((it, j) => (j === i ? { ...it, unidades: km } : it)) }));
    setAviso(`Transporte: ${km} km (solo ida).`);
  }

  function guardar() {
    setError(null);
    setAviso(null);

    const faltan: string[] = [];
    if (d.id_cliente == null) faltan.push("Cliente");
    if (d.id_forma_pago == null) faltan.push("Forma de pago");
    if (d.id_medio_pago == null) faltan.push("Medio de pago");
    if (faltan.length > 0) {
      setError(
        faltan.length === 1
          ? `Falta ${faltan[0]}.`
          : `Faltan: ${faltan.join(", ")}.`
      );
      return;
    }

    const payload: DatosCotizacion = {
      ...d,
      // Si cambiaron de cliente, ya no es la cotizacion de ese lead.
      id_lead: d.id_cliente === p.inicial.id_cliente ? d.id_lead : null,
      descuento_monto: descuento,
      descuento_pct: pctMostrado,
      descuento2_monto: descuento2,
      descuento2_pct: pct2Mostrado,
      descuento3_monto: descuento3,
      descuento3_pct: pct3Mostrado,
    };
    empezar(async () => {
      const r =
        p.modo === "crear"
          ? await crearCotizacion(payload)
          : await actualizarCotizacion(p.id as number, payload);
      if (r?.error) setError(r.error);
      else {
        setAviso("Cambios grabados.");
        setEditable(false);
        // La cotizacion vive aqui, pero la oportunidad vive en Clientify: si
        // no se crea ahi, el embudo comercial queda contando de menos. El
        // recordatorio sale solo al nacer la cotizacion, no cada vez que se
        // graba un cambio.
        if (p.modo === "crear") setRecordarCrm(true);
      }
    });
  }

  // Empezar otra cotizacion sin salir de la pantalla. Si hay algo escrito se
  // pide confirmar: limpiar no se puede deshacer y perder una cotizacion a
  // medio armar es caro.
  const [recordarCrm, setRecordarCrm] = useState(false);
  const [confirmarNueva, setConfirmarNueva] = useState(false);
  const hayAlgoEscrito =
    d.items.length > 0 || d.id_cliente != null || d.notas.trim() !== "";

  function nuevaCotizacion() {
    if (p.modo !== "crear") {
      // Sobre una cotizacion ya grabada no se limpia el formulario: se abre
      // una nueva, que es lo que se espera.
      router.push("/cotizaciones/nueva");
      return;
    }
    setD({ ...p.inicial, id_lead: null, fecha: hoyISO(), items: [] });
    setProdSel("");
    setCantidad("1");
    setValorUnit("");
    setProductosExtra([]);
    setClientesExtra([]);
    setError(null);
    setAviso(null);
    setConfirmarNueva(false);
  }

  // Los campos van apretados: una cotizacion con diez items tiene que caber en
  // la pantalla sin desplazarse.
  const inputCls =
    "border border-gray-300 rounded px-2 py-0.5 text-xs w-full disabled:bg-gray-100 disabled:text-gray-500";

  return (
    <div className="max-w-screen-2xl mx-auto p-4 space-y-2">
      {/* barra de estado y acciones */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-gray-200 rounded px-3 py-2">
        <div className="text-xs">
          <span className="text-gray-500">N de cotización:</span>{" "}
          <span className="font-bold text-verde">
            {p.numCotizacion ?? "(sin folio hasta grabar)"}
          </span>
          {p.estado && (
            <span className="ml-3 text-gray-500">
              Estado:{" "}
              {p.id ? (
                <SelectorEstado id={p.id} estado={p.estado} puedeEditar={p.puedeEditar} />
              ) : (
                <span className="font-semibold"><EtiquetaEstado tipo="cotizacion" codigo={p.estado} /></span>
              )}
            </span>
          )}
        </div>
        <div className="flex gap-2">
          {p.modo !== "crear" && soloLectura && p.puedeEditar && (
            <button
              onClick={() => setEditable(true)}
              className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
            >
              Modificar
            </button>
          )}
          {!soloLectura && (
            <button
              onClick={guardar}
              disabled={pendiente}
              className="bg-verde text-white text-xs font-semibold px-3 py-1 rounded disabled:opacity-50"
            >
              {pendiente ? "Grabando..." : "GRABAR"}
            </button>
          )}
          {confirmarNueva ? (
            <>
              <button
                onClick={nuevaCotizacion}
                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
              >
                Si, empezar de nuevo
              </button>
              <button
                onClick={() => setConfirmarNueva(false)}
                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
              >
                Cancelar
              </button>
            </>
          ) : (
            <button
              onClick={() => {
                if (p.modo === "crear" && hayAlgoEscrito) setConfirmarNueva(true);
                else nuevaCotizacion();
              }}
              className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
              title="Deja la pantalla en blanco para cotizar de nuevo"
            >
              Nueva cotización
            </button>
          )}
          {p.id && p.puedeEditar && (
            <BotonDuplicar tipo="cotizacion" id={p.id} />
          )}
          {p.id && (
            <Link
              href={`/cotizaciones/${p.id}/pdf`}
              target="_blank"
              className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
            >
              Ver PDF
            </Link>
          )}
        </div>
      </div>

      <BarraNavegacion volverA="/cotizaciones" />

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded px-3 py-2">
          {error}
        </div>
      )}
      {aviso && (
        <div className="bg-green-50 border border-green-200 text-green-800 text-xs rounded px-3 py-2">
          {aviso}
        </div>
      )}

      {/* Cabecera por temas: a quien se le cotiza, que documento es, como se
          paga y como se entrega. Antes eran siete campos seguidos en una sola
          rejilla, sin decir cual iba con cual. */}
      <div className="grid gap-3 lg:grid-cols-4">
        <GrupoCabecera titulo="CLIENTE" className="lg:col-span-2" columnas="">
          <label className="text-xs">
            <span className="flex items-center justify-between mb-0.5">
              <span className="text-dorado-osc font-semibold">Cliente *</span>
              {!soloLectura && p.puedeCrearPanel && (
                <button
                  type="button"
                  onClick={() => setModalCliente(true)}
                  className="bg-verde text-white text-xs font-semibold px-2 py-0.5 rounded"
                  title="Crear un cliente sin salir de esta cotización"
                >
                  + Nuevo cliente
                </button>
              )}
            </span>
            <select
              className={inputCls}
              disabled={soloLectura}
              value={d.id_cliente ?? ""}
              onChange={(e) => elegirCliente(Number(e.target.value) || null)}
            >
              <option value="">-- elija --</option>
              {listaClientes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.razon_social}
                  {c.rut ? ` (${c.rut})` : ""}
                </option>
              ))}
            </select>
            <DatosDelCliente
              cliente={clienteElegido}
              etiqueta={
                p.paises.find((x) => x.id === clienteElegido?.id_pais)
                  ?.etiqueta_id ?? "RUT"
              }
            />
            {clienteElegido && p.puedeEditar && (
              <button
                type="button"
                onClick={() => setFichaCliente(true)}
                className="mt-1 text-xs text-verde underline"
                title="Completar o corregir los datos del cliente sin salir de aquí"
              >
                Editar datos del cliente
              </button>
            )}
          </label>
        </GrupoCabecera>

        <GrupoCabecera titulo="DOCUMENTO">
          <label className="text-xs">
            <span className="block text-dorado-osc font-semibold mb-0.5">
              Fecha
            </span>
            <input
              type="date"
              className={inputCls}
              disabled={soloLectura}
              value={d.fecha}
              onChange={(e) => set("fecha", e.target.value)}
            />
          </label>
          <label className="text-xs">
            <span className="block text-dorado-osc font-semibold mb-0.5">
              Validez (días)
            </span>
            <input
              type="number"
              className={inputCls}
              disabled={soloLectura}
              value={d.validez_dias}
              onChange={(e) => set("validez_dias", Number(e.target.value) || 0)}
            />
          </label>
          <span className="sm:col-span-2 text-xs text-gray-500">
            Vence el {fmtFecha(sumarDias(d.fecha, d.validez_dias))}
          </span>
        </GrupoCabecera>

        <GrupoCabecera titulo="PAGO" columnas="">
          <label className="text-xs">
            <span className="block text-dorado-osc font-semibold mb-0.5">
              Forma de pago *
            </span>
            <select
              className={inputCls}
              disabled={soloLectura}
              value={d.id_forma_pago ?? ""}
              onChange={(e) =>
                set("id_forma_pago", Number(e.target.value) || null)
              }
            >
              <option value="">-- elija --</option>
              {formasDelPais.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.descripcion}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs">
            <span className="block text-dorado-osc font-semibold mb-0.5">
              Medio de pago *
            </span>
            <select
              className={inputCls}
              disabled={soloLectura}
              value={d.id_medio_pago ?? ""}
              onChange={(e) =>
                set("id_medio_pago", Number(e.target.value) || null)
              }
            >
              <option value="">-- elija --</option>
              {mediosDelPais.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.nombre}
                  {m.comision_pct > 0
                    ? `  (comision ${porcentaje(m.comision_pct)} %)`
                    : ""}
                </option>
              ))}
            </select>
          </label>
        </GrupoCabecera>

        <GrupoCabecera
          titulo="ENTREGA"
          className="lg:col-span-4"
          columnas="sm:grid-cols-3"
        >
          <div className="text-xs sm:col-span-2">
            <label className="block">
              <span className="block text-dorado-osc font-semibold mb-0.5">
                Despachar a
              </span>
              <input
                className={inputCls}
                disabled={soloLectura}
                value={d.direccion_despacho}
                onChange={(e) => {
                  setDirTocada(true);
                  set("direccion_despacho", e.target.value);
                }}
              />
            </label>
            <DistanciaDespacho
              direccion={d.direccion_despacho}
              idPais={idPaisDoc}
              automatico={p.modo === "crear" || dirTocada}
              onUsarKm={soloLectura ? undefined : usarKmEnFlete}
            />
          </div>
          <label className="text-xs">
            <span className="block text-dorado-osc font-semibold mb-0.5">
              Plazo de entrega
            </span>
            <input
              className={inputCls}
              disabled={soloLectura}
              placeholder="15 días habiles"
              value={d.tiempo_entrega}
              onChange={(e) => set("tiempo_entrega", e.target.value)}
            />
            <span className="block text-xs text-gray-500 mt-0.5">
              La fecha comprometida se fija al generar el pedido.
            </span>
          </label>
          <label className="text-xs">
            <span className="block text-dorado-osc font-semibold mb-0.5">
              Distintivo
            </span>
            <input
              className={inputCls}
              disabled={soloLectura}
              maxLength={200}
              placeholder="Casa Perez, opción 2"
              value={d.distintivo ?? ""}
              onChange={(e) => set("distintivo", e.target.value)}
            />
            <span className="block text-xs text-gray-500 mt-0.5">
              Va en el documento, en verde, sobre el detalle de la cotización.
            </span>
          </label>
        </GrupoCabecera>
      </div>

      {/* agregar item */}
      {!soloLectura && (
        <div className="bg-crema border border-dorado rounded px-3 py-2 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs font-semibold text-verde">Agregar producto</div>
            {p.puedeCrearPanel && (
              <button
                onClick={() => setModalPanel(true)}
                className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
                title="Crear un panel que no esta en el catalogo sin salir de esta cotización"
              >
                + Panel nuevo
              </button>
            )}
          </div>
          <div className="grid md:grid-cols-[1fr_auto_auto_auto_auto] gap-2 items-end">
            <BuscadorProducto
              productos={catalogo}
              valor={prodSel ? Number(prodSel) : null}
              onElegir={(pr) => {
                setProdSel(pr ? String(pr.id) : "");
                if (pr) setValorUnit(String(pr.precio_venta));
              }}
              className={inputCls}
            />
            <label className="text-xs">
              <span className="block text-dorado-osc font-semibold">Cantidad</span>
              <input
                type="number"
                step="any"
                className={`${inputCls} w-24`}
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
              />
            </label>
            <label className="text-xs">
              <span className="block text-dorado-osc font-semibold">
                Valor unitario neto
              </span>
              <input
                type="number"
                step="any"
                className={`${inputCls} w-32`}
                value={valorUnit}
                onChange={(e) => setValorUnit(e.target.value)}
              />
            </label>
            <div className="text-xs">
              <span className="block text-dorado-osc font-semibold">
                Total de la línea
              </span>
              <div className="border border-gray-200 bg-white rounded px-2 py-1 w-32 text-right font-semibold tabular-nums">
                {totalLineaNueva == null ? (
                  <span className="text-gray-300">—</span>
                ) : (
                  importe(totalLineaNueva, moneda)
                )}
              </div>
            </div>
            <button
              onClick={agregarItem}
              className="bg-verde text-white text-xs font-semibold px-3 py-1 rounded"
            >
              Agregar
            </button>
          </div>
        </div>
      )}

      {/* items */}
      <div className="bg-white border border-gray-200 rounded overflow-hidden">
        <div className="bg-verde text-white text-xs font-semibold px-3 py-1">
          ITEMS DE LA COTIZACIÓN
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                {!soloLectura && <th scope="col" className="w-6" aria-label="Orden" />}
                <th scope="col" className="text-left px-2 py-1 w-8">N</th>
                <th scope="col" className="text-left px-2 py-1 w-20 whitespace-nowrap">Código</th>
                <th scope="col" className="text-left px-2 py-1">Descripción</th>
                <th scope="col" className="text-right px-2 py-1 w-20 whitespace-nowrap">Unid.</th>
                <th scope="col" className="text-right px-2 py-1 w-28 whitespace-nowrap">P. lista</th>
                <th scope="col" className="text-right px-2 py-1 w-16 whitespace-nowrap">Desc. %</th>
                <th scope="col" className="text-right px-2 py-1 w-28 whitespace-nowrap">V. unit. neto</th>
                <th scope="col" className="text-right px-2 py-1 w-28 whitespace-nowrap">Subtotal</th>
                {p.verMargen && (
                  <th scope="col" className="text-right px-2 py-1 whitespace-nowrap" title="Subtotal de la línea menos su costo, antes de los descuentos generales">
                    Margen
                  </th>
                )}
                {!soloLectura && <th scope="col" className="w-16" />}
              </tr>
            </thead>
            <tbody>
              {d.items.length === 0 && (
                <tr>
                  <td colSpan={12} className="text-center text-gray-500 py-6">
                    Sin items todavía.
                  </td>
                </tr>
              )}
              {d.items.map((it, i) => {
                const f = arrastre.fila(i);
                return (
                <Fragment key={i}>
                {(!soloLectura || it.titulo) && (
                  <tr className="border-t border-gray-100">
                    <td colSpan={12} className="px-2 pt-1">
                      {soloLectura ? (
                        <span className="block font-bold text-verde bg-crema rounded px-2 py-0.5">{it.titulo}</span>
                      ) : (
                        <input
                          className={`w-full rounded px-2 py-0.5 text-xs border focus:border-verde ${it.titulo ? "font-bold text-verde bg-crema border-dorado" : "bg-transparent border-dashed border-gray-200"}`}
                          value={it.titulo ?? ""}
                          maxLength={120}
                          placeholder="+ Titulo o separador de sección (opcional)"
                          aria-label={`Titulo sobre la linea ${i + 1}`}
                          onChange={(e) => cambiarTitulo(i, e.target.value)}
                        />
                      )}
                    </td>
                  </tr>
                )}
                <tr
                  className={`${soloLectura ? "border-t border-gray-100" : f.className}`}
                  onDragOver={soloLectura ? undefined : f.onDragOver}
                  onDrop={soloLectura ? undefined : f.onDrop}
                >
                  {!soloLectura && (
                    <td className="pl-2 py-1">
                      <span {...arrastre.asa(i)}>
                        <IconoAsa />
                      </span>
                    </td>
                  )}
                  <td className="px-2 py-1 text-gray-500">{i + 1}</td>
                  <td className="px-2 py-1 text-gray-500 font-mono text-xs whitespace-nowrap">
                    {skuDe(it)}
                  </td>
                  <td className="px-2 py-1">
                    {it.descripcion}
                    {it.id_producto != null && textoMedidas(p.medidas?.[it.id_producto]?.largo, p.medidas?.[it.id_producto]?.ancho) && (
                      <span className="block text-xs leading-tight text-gray-500">
                        {textoMedidas(p.medidas?.[it.id_producto]?.largo, p.medidas?.[it.id_producto]?.ancho)}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1 whitespace-nowrap text-right">
                    {soloLectura ? (
                      fmtUnid(it.unidades)
                    ) : (
                      <input aria-label="Cantidad"
                        type="number"
                        min="0"
                        step="any"
                        className="border border-gray-300 rounded px-1.5 py-0.5 w-16 text-right text-xs bg-white"
                        value={
                          unidEditando?.i === i
                            ? unidEditando.texto
                            : it.unidades
                        }
                        onChange={(e) => cambiarUnidades(i, e.target.value)}
                        onBlur={() => setUnidEditando(null)}
                      />
                    )}
                  </td>
                  <td className="px-2 py-1 whitespace-nowrap text-right text-gray-600">{importe(it.precio_lista ?? it.valor_unitario, moneda)}</td>
                  <td className="px-2 py-1 whitespace-nowrap text-right">
                    {soloLectura ? (
                      it.descuento_pct ? `${porcentaje(it.descuento_pct)} %` : <span className="text-gray-400">—</span>
                    ) : (
                      <input
                        type="number"
                        min="0"
                        max="100"
                        step="any"
                        aria-label={`Descuento % de la linea ${i + 1}`}
                        className="border border-gray-300 rounded px-1.5 py-0.5 w-14 text-right text-xs bg-white"
                        value={it.descuento_pct || ""}
                        placeholder="0"
                        onChange={(e) => cambiarDescuentoLinea(i, e.target.value)}
                      />
                    )}
                  </td>
                  <td className="px-2 py-1 whitespace-nowrap text-right">{importe(it.valor_unitario, moneda)}</td>
                  <td className="px-2 py-1 whitespace-nowrap text-right font-semibold">
                    {importe(it.unidades * it.valor_unitario, moneda)}
                  </td>
                  {p.verMargen && (
                    <td className="px-2 py-1 whitespace-nowrap text-right">
                      {(() => {
                        const costo = costoDe(it);
                        if (!costo) return <span className="text-amber-700">sin costo</span>;
                        const m = it.unidades * (it.valor_unitario - costo);
                        const pct = it.valor_unitario > 0 ? ((it.valor_unitario - costo) / it.valor_unitario) * 100 : 0;
                        return (
                          <span className={m < 0 ? "text-red-700" : "text-dorado-osc"}>
                            {importe(m, moneda)} · {porcentaje(pct)} %
                          </span>
                        );
                      })()}
                    </td>
                  )}
                  {!soloLectura && (
                    <td className="px-2 text-right">
                      <button
                        onClick={() => quitarItem(i)}
                        className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
                      >
                        quitar
                      </button>
                    </td>
                  )}
                </tr>
                </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* totales */}
      <div className="bg-white border border-gray-200 rounded px-3 py-2">
        <div className="max-w-md ml-auto space-y-0.5 text-xs">
          <Fila label="SUBTOTAL" valor={importe(subtotal, moneda)} />

          {(
            [
              {
                rotulo: ROTULO_DESCUENTO_1,
                base: baseProductos,
                monto: descuento,
                pct: d.descuento_tipo === "Porcentaje" ? d.descuento_pct : pctMostrado,
                sobre: "los productos",
                porPct: (v: number) =>
                  ({ descuento_tipo: "Porcentaje" as TipoDescuento, descuento_pct: v }),
                porMonto: (v: number) =>
                  ({ descuento_tipo: "Monto" as TipoDescuento, descuento_monto: v }),
              },
              {
                rotulo: ROTULO_DESCUENTO_2,
                base: baseFlete,
                monto: descuento2,
                pct: d.descuento2_tipo === "Porcentaje" ? d.descuento2_pct : pct2Mostrado,
                sobre: "el flete",
                porPct: (v: number) =>
                  ({ descuento2_tipo: "Porcentaje" as TipoDescuento, descuento2_pct: v }),
                porMonto: (v: number) =>
                  ({ descuento2_tipo: "Monto" as TipoDescuento, descuento2_monto: v }),
              },
              {
                rotulo: ROTULO_DESCUENTO_3,
                base: baseInstalaciones,
                monto: descuento3,
                pct: d.descuento3_tipo === "Porcentaje" ? d.descuento3_pct : pct3Mostrado,
                sobre: "las instalaciones",
                porPct: (v: number) =>
                  ({ descuento3_tipo: "Porcentaje" as TipoDescuento, descuento3_pct: v }),
                porMonto: (v: number) =>
                  ({ descuento3_tipo: "Monto" as TipoDescuento, descuento3_monto: v }),
              },
            ] as const
          ).map((f) => (
            <div key={f.rotulo} className="flex items-center justify-end gap-2">
              <span className="text-gray-700 mr-auto">
                {f.rotulo}
                <span className="block text-xs text-gray-500">
                  sobre {f.sobre}: {importe(f.base, moneda)}
                </span>
              </span>
              <input
                type="number"
                className="border border-gray-300 rounded px-2 py-1 text-right w-24 disabled:bg-gray-100"
                disabled={soloLectura}
                value={f.pct}
                onChange={(e) =>
                  setD((x) => ({ ...x, ...f.porPct(Number(e.target.value) || 0) }))
                }
                title={`Descuento en % sobre ${f.sobre}`}
              />
              <span className="text-gray-500">%</span>
              <input
                type="text"
                inputMode="numeric"
                className="border border-gray-300 rounded px-2 py-1 text-right w-32 disabled:bg-gray-100"
                disabled={soloLectura}
                value={importe(f.monto, moneda)}
                onChange={(e) =>
                  setD((x) => ({
                    ...x,
                    ...f.porMonto(Number(e.target.value.replace(/\D/g, "")) || 0),
                  }))
                }
                title={`Descuento en pesos sobre ${f.sobre}`}
              />
            </div>
          ))}
          <p className="text-xs text-gray-500 text-right">
            Escriba el % o el monto: el otro se recalcula solo. Cada descuento
            va sobre su propia base y en 0 no aparece en el PDF.
          </p>

          <Fila label="TOTAL NETO" valor={importe(totalNeto, moneda)} fuerte />
          <Fila
            label={`${nombreImpuesto} ${Math.round(tasaIva * 100)}%`}
            valor={importe(iva, moneda)}
          />
          <div className="flex justify-between bg-verde text-white px-3 py-1 rounded font-bold">
            <span>TOTAL</span>
            <span>{importe(total, moneda)}</span>
          </div>

          {p.verMargen && (
            <div className="mt-2 border-t border-gray-200 pt-2 space-y-0.5">
              <Fila label="Costo de lo cotizado" valor={importe(costoTotal, moneda)} />
              <div className="flex justify-between px-3 py-1.5 rounded bg-crema text-dorado-osc font-bold">
                <span>
                  MARGEN {porcentaje(margenPct)} %
                  {itemsSinCosto > 0 && (
                    <span className="ml-2 font-normal text-xs text-amber-700">
                      ({itemsSinCosto} línea{itemsSinCosto > 1 ? "s" : ""} sin costo
                      cargado)
                    </span>
                  )}
                </span>
                <span>{importe(margen, moneda)}</span>
              </div>
            </div>
          )}

          {comisionPct > 0 && (
            <>
              <Fila
                label={`Recargo ${porcentaje(comisionPct)} % por ${medioNombre}`}
                valor={importe(totalConComision - total, moneda)}
              />
              <div className="flex justify-between bg-dorado-osc text-white px-3 py-1 rounded font-bold">
                <span>TOTAL A PAGAR</span>
                <span>{importe(totalConComision, moneda)}</span>
              </div>
              <p className="text-xs text-gray-500 text-right">
                El total se divide por (1 &minus; comision) para que el neto
                llegue completo.
              </p>
            </>
          )}
        </div>
      </div>

      {recordarCrm && (
        <Ventana
          titulo="Falta la oportunidad en el CRM"
          subtitulo="La cotización quedo grabada"
          onCerrar={() => setRecordarCrm(false)}
          ancho="max-w-md"
        >
          <p className="text-xs text-gray-700">
            Cree la oportunidad en el CRM y deje su estado al día. La
            cotización vive en este sistema, pero el embudo comercial se mira
            alla: lo que no esta cargado no se pronostica ni se hace
            seguimiento.
          </p>
          <div className="flex gap-2 justify-end pt-3">
            <a
              href="https://app.clientify.net/"
              target="_blank"
              rel="noreferrer"
              className="border border-gray-300 text-gray-700 text-xs font-semibold px-2.5 py-1 rounded bg-white"
            >
              Abrir el CRM
            </a>
            <button
              type="button"
              onClick={() => setRecordarCrm(false)}
              className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded"
            >
              Entendido
            </button>
          </div>
        </Ventana>
      )}

      {/* notas */}
      <div className="bg-white border border-gray-200 rounded px-3 py-2">
        <label className="text-xs block">
          <span className="block text-dorado-osc font-semibold mb-0.5">Notas internas</span>
          <textarea
            className={inputCls}
            rows={2}
            disabled={soloLectura}
            value={d.notas}
            onChange={(e) => set("notas", e.target.value)}
          />
        </label>
      </div>

      {fichaCliente && clienteElegido && (
        <VentanaCliente
          cliente={clienteElegido as unknown as FichaCliente}
          etiquetaId={
            p.paises.find((x) => x.id === clienteElegido.id_pais)?.etiqueta_id ?? "RUT"
          }
          prefijo={
            p.paises.find((x) => x.id === clienteElegido.id_pais)?.prefijo_telefono ?? "+56"
          }
          onCerrar={() => setFichaCliente(false)}
        />
      )}

      {modalPanel && (
        <ModalNuevoPanel
          idPais={clienteElegido?.id_pais ?? null}
          materias={p.materias}
          iva={tasaIva}
          onCerrar={() => setModalPanel(false)}
          onCreado={(prod) => {
            // Queda disponible en la lista y ya seleccionado con su precio, de
            // modo que solo falta indicar las unidades y pulsar Agregar.
            setProductosExtra((x) => [...x, prod]);
            setProdSel(String(prod.id));
            setValorUnit(String(prod.precio_venta));
            setModalPanel(false);
            setAviso(`Panel "${prod.descripcion}" listo para agregar.`);
          }}
        />
      )}

      {modalCliente && (
        <ModalNuevoCliente
          paises={p.paises}
          eligePais={p.esAdminGeneral}
          onCerrar={() => setModalCliente(false)}
          onCreado={(cli) => {
            setClientesExtra((x) => [...x, cli]);
            elegirCliente(cli.id);
            setModalCliente(false);
            setAviso(`Cliente "${cli.razon_social}" creado y seleccionado.`);
          }}
        />
      )}
    </div>
  );
}

function Fila({
  label,
  valor,
  fuerte,
}: {
  label: string;
  valor: string;
  fuerte?: boolean;
}) {
  return (
    <div className={`flex justify-between ${fuerte ? "font-bold" : ""}`}>
      <span className="text-gray-700">{label}</span>
      <span>{valor}</span>
    </div>
  );
}

// Razon social, RUT y contacto del cliente elegido. Se muestran aqui para no
// tener que salir a la ficha a confirmar a quien se le esta cotizando, y son
// los mismos datos que salen impresos en la cotizacion.
//
// La razon social siempre esta --es obligatoria en el cliente--; el RUT puede
// faltar, y se dice, porque hay clientes que se cotizan antes de tenerlo.
function DatosDelCliente({
  cliente,
  etiqueta,
}: {
  cliente: Cliente | null;
  // RUT en Chile, RUC en Peru.
  etiqueta: string;
}) {
  if (!cliente) return null;
  const rut = cliente.rut?.trim();
  return (
    <span className="block mt-1 text-xs leading-tight text-gray-600">
      <span className="font-semibold text-gray-800">{cliente.razon_social}</span>
      {rut ? (
        <span> {"·"} {etiqueta} {rut}</span>
      ) : (
        <span className="text-gray-500"> {"·"} sin {etiqueta}</span>
      )}
      {cliente.contacto ? <span> {"·"} {cliente.contacto}</span> : null}
      {cliente.telefono ? <span> {"·"} {cliente.telefono}</span> : null}
    </span>
  );
}
