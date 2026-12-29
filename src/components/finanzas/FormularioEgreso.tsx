"use client";

import { useActionState, useEffect, useState } from "react";

// Lo que admite una peticion: el formulario entero viaja junto con sus
// respaldos.
const TOPE_ADJUNTOS = 4 * 1024 * 1024;
import Ventana from "@/components/Ventana";
import Bitacora from "@/components/Bitacora";
import {
  borrarEgreso,
  crearSolicitudEgreso,
  editarSolicitudEgreso,
  type Resultado,
} from "@/app/egresos/acciones";
import { pesosConCentimos as pesos } from "@/lib/formato";
import {
  etiquetaProyecto,
  type Categoria,
  type Cuenta,
  type Interlocutor,
  type Movimiento,
  type Proyecto,
} from "@/lib/finanzas/tipos";
import SelectorInterlocutor from "./SelectorInterlocutor";
import ListaAdjuntos from "./ListaAdjuntos";
import PartesGiro from "./PartesGiro";
import DialogoDividir from "./DialogoDividir";

const CAMPO = "border border-gray-300 rounded px-2 py-1 text-xs w-full bg-white";
const ROTULO = "block text-xs font-semibold text-dorado-osc mb-0.5";

// Solicitud de gasto: sin fecha ni estado --los fija quien paga-- y con
// respaldo obligatorio al crearla.
export default function FormularioEgreso({
  movimiento,
  inicial,
  cuentas,
  proyectos,
  categorias,
  interlocutores,
  puedePagar,
  alCerrar,
}: {
  movimiento: Movimiento | null;
  // Valores con que arranca una solicitud nueva, por ejemplo la factura de transporte de un pedido.
  inicial?: { id_proyecto?: number | null; id_categoria?: number | null; comentario?: string; monto?: number; id_transporte?: number; id_gasto_pedido?: number };
  cuentas: Cuenta[];
  proyectos: Proyecto[];
  categorias: Categoria[];
  interlocutores: Interlocutor[];
  puedePagar: boolean;
  alCerrar: (mensaje?: string) => void;
}) {
  const accion = movimiento ? editarSolicitudEgreso : crearSolicitudEgreso;
  const [estado, enviar, pendiente] = useActionState<Resultado | null, FormData>(
    accion,
    null
  );

  const [pesoAdjuntos, setPesoAdjuntos] = useState(0);
  // Un solo giro del banco que paga varias facturas, conceptos o proyectos.
  const [dividir, setDividir] = useState(false);
  const [dividiendo, setDividiendo] = useState(false);
  const [confirmandoBorrado, setConfirmandoBorrado] = useState(false);
  const [borrando, setBorrando] = useState(false);
  const [errorBorrado, setErrorBorrado] = useState("");

  useEffect(() => {
    if (estado?.ok) alCerrar(estado.mensaje);
  }, [estado, alCerrar]);

  async function borrar() {
    if (!movimiento) return;
    setBorrando(true);
    const r = await borrarEgreso(movimiento.id_mov);
    setBorrando(false);
    if (r.ok) {
      alCerrar(r.mensaje);
    } else {
      setConfirmandoBorrado(false);
      setErrorBorrado(r.mensaje ?? "No se pudo eliminar.");
    }
  }

  const propias = categorias.filter(
    (c) =>
      c.tipo === "Egreso" &&
      (!c.borrado || c.id_categoria === movimiento?.id_categoria)
  );
  const proyectosDisponibles = proyectos.filter(
    (p) => (p.activo && !p.borrado) || p.id_proyecto === movimiento?.id_proyecto
  );

  return (
    <Ventana
      titulo={movimiento ? "Editar solicitud" : "Nueva solicitud de gasto"}
      subtitulo={
        movimiento
          ? undefined
          : "Queda pendiente y sin fecha de pago: la fija quien la pague"
      }
      onCerrar={() => alCerrar()}
      ancho="max-w-2xl"
    >
      <form action={enviar} className="grid gap-3 sm:grid-cols-2">
        {movimiento && (
          <input type="hidden" name="id_mov" value={movimiento.id_mov} />
        )}
        {!movimiento && inicial?.id_gasto_pedido != null && (
          <input type="hidden" name="id_gasto_pedido" value={inicial.id_gasto_pedido} />
        )}
        {!movimiento && inicial?.id_transporte != null && (
          <input type="hidden" name="id_transporte" value={inicial.id_transporte} />
        )}

        {/* La fecha de pago la fija quien paga, no quien solicita: no existe al
            crear la solicitud ni mientras siga pendiente. Una vez pagado, aqui
            mismo se corrige. */}
        {movimiento?.estado_pago === "Pagado" && puedePagar && (
          <div className="sm:col-span-2">
            <label className={ROTULO}>Fecha de pago</label>
            <input aria-label="Fecha de pago"
              type="date"
              name="fecha"
              className={CAMPO}
              defaultValue={movimiento.fecha?.slice(0, 10) ?? ""}
              required
            />
          </div>
        )}

        {!dividir && (
        <div>
          <label className={ROTULO}>Monto *</label>
          <input aria-label="Monto "
            name="monto"
            inputMode="decimal"
            className={CAMPO}
            defaultValue={movimiento ? String(movimiento.monto) : inicial?.monto != null ? String(inicial.monto) : ""}
            placeholder="0"
            required
          />
        </div>
        )}

        <div>
          <label className={ROTULO}>Cuenta *</label>
          <select aria-label="Cuenta "
            name="id_cuenta"
            className={CAMPO}
            defaultValue={movimiento?.id_cuenta ?? ""}
            required
          >
            <option value="">Elija una cuenta</option>
            {cuentas.map((c) => (
              <option key={c.id_cuenta} value={c.id_cuenta}>
                {c.alias ?? c.banco}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2">
          <SelectorInterlocutor
            etiqueta="Destino"
            interlocutores={interlocutores}
            valorInicial={movimiento?.id_interlocutor ?? null}
          />
        </div>

        {!movimiento && (
          <div className="sm:col-span-2">
            <label className="flex items-center gap-2 text-xs">
              <input type="checkbox" checked={dividir} onChange={(e) => setDividir(e.target.checked)} />
              <span>
                <strong>Dividir este giro en varias partes</strong> (varias facturas, conceptos o proyectos en un solo giro)
              </span>
            </label>
          </div>
        )}

        {dividir ? (
          <PartesGiro
            proyectos={proyectosDisponibles}
            categorias={propias}
            etiquetaTotal="Total del giro"
            categoriaObligatoria
            comentarioObligatorio
          />
        ) : (
          <>
        <div>
          <label className={ROTULO}>Proyecto / Cliente</label>
          <select aria-label="Proyecto / Cliente"
            name="id_proyecto"
            className={CAMPO}
            defaultValue={movimiento?.id_proyecto ?? inicial?.id_proyecto ?? ""}
          >
            <option value="">Sin proyecto</option>
            {proyectosDisponibles.map((p) => (
              <option key={p.id_proyecto} value={p.id_proyecto}>
                {etiquetaProyecto(p)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={ROTULO}>Categoría *</label>
          <select aria-label="Categoría "
            name="id_categoria"
            className={CAMPO}
            defaultValue={movimiento?.id_categoria ?? inicial?.id_categoria ?? ""}
            required
          >
            <option value="">Elija una categoría</option>
            {propias.map((c) => (
              <option key={c.id_categoria} value={c.id_categoria}>
                {c.etiqueta}
              </option>
            ))}
          </select>
        </div>

          </>
        )}

        <div className="sm:col-span-2">
          <label className={ROTULO}>N cotización o factura</label>
          <input aria-label="N cotización o factura"
            name="documento"
            className={CAMPO}
            defaultValue={movimiento?.documento ?? ""}
            maxLength={40}
          />
        </div>

        <div className="sm:col-span-2">
          <label className={ROTULO}>Fecha de pago de la factura o boleta</label>
          <input aria-label="Fecha de pago de la factura o boleta"
            type="date"
            name="fecha_pago_acordada"
            className={CAMPO}
            defaultValue={movimiento?.fecha_pago_acordada?.slice(0, 10) ?? ""}
          />
          <span className="block text-xs text-gray-600 mt-0.5">
            Cuando se debe pagar. La fecha en que se paga de verdad la fija quien paga.
          </span>
        </div>

        <div className="sm:col-span-2">
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              name="servicio_prestado"
              defaultChecked={movimiento?.servicio_prestado ?? false}
            />
            <span>El servicio ya fue prestado</span>
          </label>
        </div>

        <div className="sm:col-span-2 bg-crema border border-gray-200 rounded px-3 py-2">
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              name="es_anticipo"
              className="mt-0.5"
              defaultChecked={movimiento?.es_anticipo ?? false}
            />
            <span>
              Es un <strong>anticipo o fondo a rendir</strong>
              <span className="block text-xs text-gray-600">
                Plata que se entrega para que la persona gaste, no el pago de
                algo ya comprado. No cuenta como gasto del proyecto: el gasto
                aparece cuando rinde sus boletas.
              </span>
            </span>
          </label>
        </div>

        {!dividir && (
        <div className="sm:col-span-2">
          <label className={ROTULO}>Comentario *</label>
          <textarea aria-label="Comentario "
            name="comentario"
            className={CAMPO}
            rows={2}
            defaultValue={movimiento?.comentario ?? inicial?.comentario ?? ""}
            required
          />
        </div>
        )}

        {movimiento && (
          <div className="sm:col-span-2">
            <label className={ROTULO}>Respaldos ya cargados</label>
            <ListaAdjuntos idMov={movimiento.id_mov} puedeQuitar={true} />
          </div>
        )}

        <div className="sm:col-span-2">
          <label className={ROTULO}>
            {movimiento
              ? "Agregar más respaldo (opcional)"
              : "Respaldo: cotización o factura (obligatorio)"}
          </label>
          <input aria-label="Adjuntos"
            type="file"
            name="adjuntos"
            className="text-xs w-full"
            accept=".pdf,.jpg,.jpeg,.png"
            multiple
            required={!movimiento}
            onChange={(e) => {
              // El formulario entero viaja en una sola peticion, y hay un techo
              // de cuatro megas. Vale mas decirlo aqui que dejar que reviente
              // al guardar, cuando ya se lleno todo lo demas.
              const pesan = Array.from(e.target.files ?? []).reduce(
                (t, f) => t + f.size,
                0
              );
              setPesoAdjuntos(pesan);
            }}
          />
          {pesoAdjuntos > TOPE_ADJUNTOS && (
            <p className="text-xs text-red-700 mt-0.5">
              Los archivos suman {(pesoAdjuntos / 1024 / 1024).toFixed(1)} MB y el
              máximo es 4 MB. Suba menos archivos, o comprima el PDF antes.
            </p>
          )}
        </div>

        {estado && !estado.ok && (
          <p className="sm:col-span-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded px-3 py-2">
            {estado.mensaje}
          </p>
        )}

        {errorBorrado && (
          <p className="sm:col-span-2 bg-red-50 border border-red-200 text-red-700 text-xs rounded px-3 py-2">
            {errorBorrado}
          </p>
        )}

        <div className="sm:col-span-2 flex gap-2 justify-end pt-1">
          {movimiento && (
            <button
              type="button"
              className="border border-red-300 text-red-700 text-xs font-semibold px-2.5 py-1 rounded bg-white"
              onClick={() => setConfirmandoBorrado(true)}
              disabled={pendiente}
            >
              Eliminar
            </button>
          )}
          {movimiento && !movimiento.es_anticipo && (
            <button
              type="button"
              className="border border-gray-300 text-gray-700 text-xs font-semibold px-2.5 py-1 rounded bg-white"
              onClick={() => setDividiendo(true)}
              disabled={pendiente}
            >
              Dividir en partes
            </button>
          )}
          <button
            type="button"
            className="border border-gray-300 text-gray-700 text-xs font-semibold px-2.5 py-1 rounded bg-white"
            onClick={() => alCerrar()}
            disabled={pendiente}
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="bg-verde text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-50"
            disabled={pendiente}
          >
            {pendiente ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>

      {movimiento && <Bitacora tabla="movimientos" id={movimiento.id_mov} />}

      {dividiendo && movimiento && (
        <DialogoDividir
          movimiento={movimiento}
          proyectos={proyectosDisponibles}
          categorias={propias}
          alCerrar={(m) => {
            setDividiendo(false);
            if (m) alCerrar(m);
          }}
        />
      )}

      {confirmandoBorrado && movimiento && (
        <Ventana
          titulo="Eliminar solicitud"
          onCerrar={() => setConfirmandoBorrado(false)}
          ancho="max-w-sm"
        >
          <p className="text-xs text-gray-700 mb-4">
            Se eliminara la solicitud de{" "}
            <strong>{pesos(movimiento.monto)}</strong> y sus respaldos. No se
            puede deshacer.
          </p>
          <div className="flex gap-2 justify-end">
            <button
              type="button"
              className="border border-gray-300 text-gray-700 text-xs font-semibold px-2.5 py-1 rounded bg-white"
              onClick={() => setConfirmandoBorrado(false)}
              disabled={borrando}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="bg-red-700 text-white text-xs font-semibold px-2.5 py-1 rounded disabled:opacity-50"
              onClick={borrar}
              disabled={borrando}
            >
              {borrando ? "Eliminando..." : "Eliminar"}
            </button>
          </div>
        </Ventana>
      )}
    </Ventana>
  );
}
