import Link from "next/link";
import Cabecera from "@/components/Cabecera";
import BarraNavegacion from "@/components/BarraNavegacion";
import BotonExportarFilas from "@/components/BotonExportarFilas";
import { BanderaDe, PaisContacto } from "@/components/Bandera";
import AsignarPropietarioMasivo from "@/components/AsignarPropietarioMasivo";
import PildoraLinea from "@/components/PildoraLinea";
import IconoTrabajoPrevio from "@/components/IconoTrabajoPrevio";
import EstrellaInteres from "@/components/EstrellaInteres";
import BarraScrollTabla from "@/components/BarraScrollTabla";
import BotonScheduler from "@/components/BotonScheduler";
import { GESTIONES, SIN_PROPIETARIO, aplicarFiltrosLeads } from "@/lib/filtrosLeads";
import CargarContactosClientify from "@/components/CargarContactosClientify";
import BotonEnlazarClientes from "@/components/BotonEnlazarClientes";
import NuevoLead from "@/components/NuevoLead";
import { conPais, contextoMercado, paisesDeOrigen, requerirVendedor } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";
import { LINEAS, puedeCargarLeads, puedeEscribirLeads } from "@/lib/leads";
import { etiquetaDe, estadosParaFiltros } from "@/lib/catalogoEstados";
import { catalogoEstados } from "@/lib/leerCatalogoEstados";
import { regionCorta } from "@/lib/regiones";
import { paisDeTelefono } from "@/lib/paisTelefono";

export const dynamic = "force-dynamic";
// La sincronizacion corre dentro de esta pantalla y lee unas 65 paginas de la
// API de Clientify una tras otra.
export const maxDuration = 300;

const POR_PAGINA = 50;

const dia = (f: string | null) => (f ? f.slice(0, 10).split("-").reverse().join("-") : "");

interface Fila {
  id_clientify: number;
  nombre_completo: string;
  email: string | null;
  telefono: string | null;
  empresa: string | null;
  cargo: string | null;
  estado: string | null;
  estado_efectivo: string | null;
  linea: "paneles" | "casas";
  campana: string | null;
  propietario: string | null;
  propietario_email: string | null;
  id_pais: number;
  ultimo_toque: string | null;
  etiquetas: string[];
  creado_clientify: string | null;
  ultimo_contacto: string | null;
  id_entidad: number | null;
  observaciones: string | null;
  campos_personalizados: { field?: string; value?: string }[];
  origen: string | null;
  comuna: string | null;
  region: string | null;
}

interface Filtros {
  estados: string[];
  propietarios: { email: string; nombre: string }[];
  total: number;
  total_por_pais?: Record<string, number>;
}

export default async function Pagina({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    estado?: string;
    dueno?: string;
    linea?: string;
    gestion?: string;
    interes?: string;
    campo?: string;
    pais?: string;
    dias?: string;
    pagina?: string;
  }>;
}) {
  const {
    q = "",
    estado = "",
    dueno = "",
    linea = "",
    gestion = "",
    interes = "",
    pais = "",
    campo = "",
    dias = "",
    pagina = "1",
  } = await searchParams;
  // Antiguedad: se mide contra cuando entro el lead o contra el ultimo
  // movimiento. Viene de la pantalla de depuracion, y se puede ajustar aqui.
  const campoEdad: "creado" | "toque" = campo === "creado" ? "creado" : "toque";
  const diasEdad = Math.max(0, Math.min(3650, Number.parseInt(dias, 10) || 0));
  const v = await requerirVendedor();
  const supabase = await createClient();
  const ctxMercado = await contextoMercado(v);
  const { activo, idPaisActivo } = ctxMercado;
  const paises = await paisesDeOrigen(ctxMercado);
  const esPeru = activo?.codigo === "PE";
  const puedeSincronizar = puedeCargarLeads(v);
  const puedeAsignar = puedeEscribirLeads(v);

  const actual = Math.max(1, Number.parseInt(pagina, 10) || 1);
  const desde = (actual - 1) * POR_PAGINA;

  // Cada mercado ve sus leads: la base ya recorta por el pais de la persona, y
  // quien trabaja los dos elige el suyo en la cabecera.
  let consulta = conPais(
    supabase
      .from("v_leads")
      .select(
        "id_clientify, nombre_completo, email, telefono, empresa, cargo, estado, estado_efectivo, linea, campana, propietario, propietario_email, etiquetas, creado_clientify, ultimo_contacto, id_entidad, observaciones, campos_personalizados, origen, comuna, region, id_pais, ultimo_toque",
        { count: "exact" }
      ),
    idPaisActivo
  );

  const cat = await catalogoEstados();
  const nombreEstado = (e: string | null) => etiquetaDe(cat.lead, e);
  const busqueda = q.replace(/[,()%*]/g, " ").trim();
  // Los que esperan respuesta del cliente no cuentan en los atajos del inicio.
  const enEspera = gestion ? (((await supabase.rpc("espera_leads")).data ?? []) as number[]) : [];
  // Los leads con estrella (alto interes): se muestran en la lista y, si se pide, es lo unico que se lista.
  const idsInteres = (((await supabase.rpc("leads_alto_interes")).data ?? []) as number[]).map(Number);
  const soloInteres = interes === "1";
  const extranjeros = pais === "extranjeros";
  const filtroActual = { q, estado, dueno, linea, extranjeros, gestion, campo: campoEdad, dias: diasEdad, enEspera, ...(soloInteres ? { soloAltoInteres: idsInteres } : {}) };
  consulta = aplicarFiltrosLeads(consulta, filtroActual, estadosParaFiltros(cat));

  const [{ data: filas, count }, { data: filtrosData }, { data: posibles }, { data: ultima }] = await Promise.all([
    consulta
      .order("creado_clientify", { ascending: false, nullsFirst: false })
      .range(desde, desde + POR_PAGINA - 1),
    supabase.rpc("clientify_filtros"),
    puedeAsignar ? supabase.rpc("lead_propietarios") : Promise.resolve({ data: [] }),
    supabase
      .from("clientify_sincronizaciones")
      .select("inicio, fin, estado, leidos, quitados, error")
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const contactos = (filas ?? []) as Fila[];
  // Cuantas cotizaciones tiene vinculadas cada lead de esta pagina; el que no tiene ninguna no sale en la lista.
  const { data: cuentasCot } =
    contactos.length > 0
      ? await supabase.rpc("leads_n_cotizaciones", { p_ids: contactos.map((c) => c.id_clientify) })
      : { data: [] };
  // Los leads de esta pagina que tienen la marca de trabajo previo.
  const { data: marcasDb } =
    contactos.length > 0
      ? await supabase.rpc("leads_trabajo_previo", { p_ids: contactos.map((c) => c.id_clientify) })
      : { data: [] };
  const trabajoPrevio = new Map(((marcasDb ?? []) as { id_clientify: number; nota: string | null }[]).map((x) => [Number(x.id_clientify), x.nota]));
  const nCot = new Map(((cuentasCot ?? []) as { id_clientify: number; n: number }[]).map((x) => [Number(x.id_clientify), Number(x.n)]));
  // Lo que ya habia con este mismo contacto (mismo correo o telefono): otros leads suyos anteriores y los pedidos que ha hecho.
  const { data: antecedentesDb } =
    contactos.length > 0
      ? await supabase.rpc("leads_antecedentes", { p_ids: contactos.map((c) => c.id_clientify) })
      : { data: [] };
  const antecedentes = new Map(
    ((antecedentesDb ?? []) as { id_clientify: number; leads_previos: number; pedidos: number }[]).map((x) => [
      Number(x.id_clientify),
      x,
    ])
  );
  const filtros = (filtrosData ?? { estados: [], propietarios: [], total: 0 }) as Filtros;
  const total = count ?? 0;
  // Los que hay en el mercado que se esta mirando, sin filtros.
  const totalMercado = activo ? (filtros.total_por_pais?.[String(activo.id)] ?? 0) : filtros.total;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  const enlace = (p: number) => {
    const s = new URLSearchParams();
    if (busqueda) s.set("q", busqueda);
    if (estado) s.set("estado", estado);
    if (dueno) s.set("dueno", dueno);
    if (linea) s.set("linea", linea);
    if (extranjeros) s.set("pais", "extranjeros");
    if (gestion) s.set("gestion", gestion);
    if (soloInteres) s.set("interes", "1");
    if (diasEdad > 0) {
      s.set("campo", campoEdad);
      s.set("dias", String(diasEdad));
    }
    if (p > 1) s.set("pagina", String(p));
    const t = s.toString();
    return `/leads${t ? `?${t}` : ""}`;
  };

  const cuando = (f: string | null | undefined) =>
    f
      ? new Date(f).toLocaleString("es-CL", {
          timeZone: "America/Santiago",
          dateStyle: "short",
          timeStyle: "short",
        })
      : "";

  return (
    <div className="min-h-screen">
      <Cabecera proceso={{ tipo: "venta", etapa: "lead" }}
        titulo="Leads"
        subtitulo="Contactos, conversaciones, compromisos y cotizaciones"
      />
      <div className="max-w-[120rem] mx-auto p-6 space-y-4">
        <BarraNavegacion />

        {/* Estado de la copia: de cuando es y si la ultima vuelta salio bien. */}
        <div className="bg-white border border-gray-200 rounded p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <p>
              <span className="font-semibold">{totalMercado.toLocaleString("es-CL")}</span>{" "}
              contactos {activo ? `de ${activo.nombre}` : "en el sistema"}
            </p>
            {ultima ? (
              <p className={ultima.estado === "con error" ? "text-red-600" : "text-gray-500"}>
                {ultima.estado === "con error"
                  ? `La ultima sincronizacion (${cuando(ultima.inicio)}) fallo: ${ultima.error}`
                  : ultima.estado === "en curso"
                    ? `Sincronizando desde ${cuando(ultima.inicio)}...`
                    : `Ultima sincronizacion: ${cuando(ultima.fin)}`}
              </p>
            ) : (
              <p className="text-gray-500">Todavía no se ha sincronizado.</p>
            )}
          </div>
          {puedeSincronizar ? (
            <div className="flex flex-wrap items-center gap-4">
              <NuevoLead
                paises={paises.map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre }))}
                idPaisInicial={idPaisActivo}
                propietarios={(posibles ?? []) as { email: string; nombre: string }[]}
                miEmail={v.email ?? ""}
              />
              <CargarContactosClientify />
              <Link href="/leads/meta" className="border border-verde bg-white text-verde font-semibold px-3 py-1 rounded">
                Subir leads de Meta
              </Link>
              <BotonEnlazarClientes />
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-4">
              {puedeAsignar && (
                <NuevoLead
                  paises={paises.map((p) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre }))}
                  idPaisInicial={idPaisActivo}
                  propietarios={(posibles ?? []) as { email: string; nombre: string }[]}
                  miEmail={v.email ?? ""}
                />
              )}
              <p className="text-gray-500">Los carga el Administrador.</p>
            </div>
          )}
        </div>

        <form className="flex flex-wrap items-end gap-2 text-xs" action="/leads">
          <div>
            <label htmlFor="q" className="block font-semibold text-dorado-osc mb-0.5">
              Buscar
            </label>
            <input
              id="q"
              name="q"
              defaultValue={busqueda}
              placeholder="Nombre, correo, teléfono o empresa"
              className="border border-gray-300 rounded px-2 py-1 w-72"
            />
          </div>
          <div>
            <label htmlFor="estado" className="block font-semibold text-dorado-osc mb-0.5">
              Estado
            </label>
            <select
              id="estado"
              name="estado"
              defaultValue={estado}
              className="border border-gray-300 rounded px-2 py-1"
            >
              <option value="">Todos</option>
              {filtros.estados.map((e) => (
                <option key={e} value={e}>
                  {nombreEstado(e)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dueno" className="block font-semibold text-dorado-osc mb-0.5">
              Responsable
            </label>
            <select
              id="dueno"
              name="dueno"
              defaultValue={dueno}
              className="border border-gray-300 rounded px-2 py-1"
            >
              <option value="">Todos</option>
              {dueno.includes(",") && <option value={dueno}>Mis leads (desde el inicio)</option>}
              <option value={SIN_PROPIETARIO}>Sin propietario</option>
              {filtros.propietarios.map((p) => (
                <option key={p.email} value={p.email}>
                  {p.nombre}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="linea" className="block font-semibold text-dorado-osc mb-0.5">
              Línea
            </label>
            <select
              id="linea"
              name="linea"
              defaultValue={linea}
              className="border border-gray-300 rounded px-2 py-1"
            >
              <option value="">Todas</option>
              <option value="paneles">{LINEAS.paneles}</option>
              <option value="casas">{LINEAS.casas}</option>
            </select>
          </div>
          <div>
            <label htmlFor="pais" className="block font-semibold text-dorado-osc mb-0.5">
              País
            </label>
            <select id="pais" name="pais" defaultValue={extranjeros ? "extranjeros" : ""} className="border border-gray-300 rounded px-2 py-1">
              <option value="">Todos</option>
              <option value="extranjeros">Extranjeros</option>
            </select>
          </div>
          <div>
            <label htmlFor="interes" className="block font-semibold text-dorado-osc mb-0.5">
              Interés
            </label>
            <select
              id="interes"
              name="interes"
              defaultValue={soloInteres ? "1" : ""}
              className="border border-gray-300 rounded px-2 py-1"
            >
              <option value="">Todos</option>
              <option value="1">★ Alto interés</option>
            </select>
          </div>
          <div>
            <label htmlFor="dias" className="block font-semibold text-dorado-osc mb-0.5">
              Antigüedad
            </label>
            <span className="flex items-center gap-1">
              <select aria-label="Criterio de antigüedad"
                id="campo"
                name="campo"
                defaultValue={campoEdad}
                className="border border-gray-300 rounded px-2 py-1"
              >
                <option value="toque">Sin actividad hace</option>
                <option value="creado">Entro hace</option>
              </select>
              <input
                id="dias"
                name="dias"
                type="number"
                min={0}
                max={3650}
                defaultValue={diasEdad || ""}
                placeholder="días"
                className="border border-gray-300 rounded px-2 py-1 w-20 text-right"
              />
              <span className="text-gray-500">días</span>
            </span>
          </div>
          {gestion && GESTIONES[gestion] && (
            <span className="inline-flex items-center gap-1 bg-crema border border-dorado rounded px-2 py-1">
              <input type="hidden" name="gestion" value={gestion} />
              {GESTIONES[gestion]}
              <Link
                href={`/leads?${new URLSearchParams({ ...(busqueda ? { q: busqueda } : {}), ...(estado ? { estado } : {}), ...(dueno ? { dueno } : {}), ...(linea ? { linea } : {}), ...(extranjeros ? { pais } : {}) })}`}
                className="text-gray-500 hover:text-red-700 font-bold"
                aria-label="Quitar este filtro"
              >
                ×
              </Link>
            </span>
          )}
          <button className="border border-verde bg-white text-verde font-semibold px-3 py-1 rounded">Filtrar</button>
          {(busqueda || estado || dueno || linea || extranjeros || gestion || soloInteres || diasEdad > 0) && (
            <Link href="/leads" className="text-verde underline py-1">
              Quitar filtros
            </Link>
          )}
          <span className="ml-auto flex items-center gap-3 py-1">
            <span className="text-gray-500">{total.toLocaleString("es-CL")} resultados</span>
            <BotonScheduler filtro={filtroActual} />
            <BotonExportarFilas
              nombre="leads"
              titulos={[
                "Id",
                "Nombre",
                "Telefono",
                "Pais",
                "Email",
                "Campana",
                "Cotizaciones",
                "Leads previos",
                "Pedidos",
                "Propietario",
                "Comuna",
                "Region",
                "Estado",
                "Origen",
                "Linea",
                "Creado",
                "Ultimo movimiento",
              ]}
              filas={contactos.map((c) => [
                c.id_clientify,
                c.nombre_completo,
                c.telefono,
                paisDeTelefono(c.telefono, c.id_pais)?.nombre ?? "",
                c.email,
                c.campana,
                nCot.get(c.id_clientify) ?? "",
                antecedentes.get(c.id_clientify)?.leads_previos ?? "",
                antecedentes.get(c.id_clientify)?.pedidos ?? "",
                c.propietario,
                c.comuna,
                c.region,
                nombreEstado(c.estado_efectivo),
                c.origen,
                c.linea === "casas" ? LINEAS.casas : LINEAS.paneles,
                dia(c.creado_clientify),
                dia(c.ultimo_toque),
              ])}
            />
            {puedeAsignar && (
              <Link href="/leads/depurar" className="text-verde underline whitespace-nowrap">
                Depurar
              </Link>
            )}
          </span>
        </form>

        {puedeAsignar && (
          <AsignarPropietarioMasivo
            propietarios={(posibles ?? []) as { email: string; nombre: string }[]}
            total={total}
            filtro={filtroActual}
          />
        )}

        {/* Cada dato va en una sola linea: los anchos salen del largo real de los datos
            (el 99% de los nombres tiene hasta 33 letras, los correos hasta 35). Si la
            pantalla es mas angosta que la suma de columnas, la tabla se desplaza hacia
            el lado en vez de partir el texto; un dato fuera de lo normal se corta con
            "..." y se lee completo al dejar el cursor encima. */}
        <div className="bg-white border border-gray-200 rounded overflow-x-auto">
          <table className="w-full min-w-[1950px] table-fixed text-xs whitespace-nowrap">
            <colgroup>
              {puedeAsignar && <col className="w-[36px]" />}
              <col className="w-[78px]" />
              <col className="w-[92px]" />
              <col className="w-[300px]" />
              <col className="w-[142px]" />
              <col className="w-[120px]" />
              <col className="w-[256px]" />
              <col className="w-[164px]" />
              <col className="w-[130px]" />
              <col className="w-[164px]" />
              <col className="w-[164px]" />
              <col className="w-[108px]" />
              <col className="w-[116px]" />
              <col className="w-[74px]" />
            </colgroup>
            <thead className="bg-verde text-white">
              <tr>
                {puedeAsignar && (
                  <th scope="col" className="px-2 py-1.5">
                    <input type="checkbox" data-sel-todos aria-label="Marcar todos los de esta página" />
                  </th>
                )}
                <th scope="col" className="text-left px-2 py-1.5 truncate">ID</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">Creado</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">Nombre</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">Teléfono</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">País</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">Email</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">Propietario</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">Estado</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">{esPeru ? "Distrito" : "Comuna"}</th>
                <th scope="col" className="text-left px-2 py-1.5 truncate">{esPeru ? "Departamento" : "Región"}</th>
                <th scope="col" className="text-center px-2 py-1.5 truncate">Cotizaciones</th>
                <th scope="col"
                  className="text-center px-2 py-1.5"
                  title="Otros leads de este mismo contacto (mismo correo o teléfono) creados antes que este"
                >
                  Leads previos
                </th>
                <th scope="col"
                  className="text-center px-2 py-1.5"
                  title="Pedidos que ha hecho este contacto, con este lead o con otros suyos"
                >
                  Pedidos
                </th>
              </tr>
              <BarraScrollTabla columnas={puedeAsignar ? 14 : 13} />
            </thead>
            <tbody>
              {contactos.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-3 py-8 text-center text-gray-500">
                    {totalMercado === 0
                      ? "Todavía no hay leads. Importe el archivo de leads."
                      : "Ningún contacto coincide con la búsqueda."}
                  </td>
                </tr>
              ) : (
                contactos.map((c) => (
                  <tr key={c.id_clientify} className="border-t border-gray-100 hover:bg-crema">
                    {puedeAsignar && (
                      <td className="px-2 py-1">
                        <input type="checkbox" data-sel-lead value={c.id_clientify} aria-label={`Marcar ${c.nombre_completo ?? "lead"}`} />
                      </td>
                    )}
                    <td className="px-2 py-1 tabular-nums text-gray-600">{c.id_clientify}</td>
                    <td className="px-2 py-1">{dia(c.creado_clientify)}</td>
                    <td className="px-2 py-1 font-semibold">
                      <div className="flex items-center gap-1 min-w-0">
                        <BanderaDe idPais={c.id_pais} />
                        <PildoraLinea linea={c.linea} />
                        <Link
                          href={`/leads/${c.id_clientify}`}
                          className="min-w-0 truncate text-verde underline"
                          title={c.nombre_completo ?? ""}
                        >
                          {c.nombre_completo || "(sin nombre)"}
                        </Link>
                        <EstrellaInteres idLead={c.id_clientify} activa={idsInteres.includes(c.id_clientify)} puedeEditar={puedeAsignar} />
                        {trabajoPrevio.has(c.id_clientify) && (
                          <span className="shrink-0 text-dorado-osc" title={`Trabajo previo${trabajoPrevio.get(c.id_clientify) ? `: ${trabajoPrevio.get(c.id_clientify)}` : ""}`}>
                            <IconoTrabajoPrevio className="h-3.5 w-3.5" />
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1 truncate" title={c.telefono ?? ""}>{c.telefono}</td>
                    <td className="px-2 py-1 truncate"><PaisContacto telefono={c.telefono} idPais={c.id_pais} /></td>
                    <td className="px-2 py-1">
                      <span className="block truncate" title={c.email ?? ""}>
                        {c.email}
                      </span>
                    </td>
                    <td className="px-2 py-1 truncate" title={c.propietario ?? ""}>
                      {c.propietario ?? <span className="text-gray-500">Sin propietario</span>}
                    </td>
                    <td className="px-2 py-1 truncate" title={nombreEstado(c.estado_efectivo)}>{nombreEstado(c.estado_efectivo)}</td>
                    <td className="px-2 py-1">
                      <span className="block truncate" title={c.comuna ?? ""}>
                        {c.comuna}
                      </span>
                    </td>
                    <td className="px-2 py-1">
                      <span className="block truncate" title={c.region ?? ""}>
                        {regionCorta(c.region)}
                      </span>
                    </td>
                    <td className="px-2 py-1 text-center tabular-nums">{nCot.get(c.id_clientify) || ""}</td>
                    <td className="px-2 py-1 text-center tabular-nums">{antecedentes.get(c.id_clientify)?.leads_previos || ""}</td>
                    <td className="px-2 py-1 text-center tabular-nums font-semibold text-verde">
                      {antecedentes.get(c.id_clientify)?.pedidos || ""}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {paginas > 1 && (
          <div className="flex items-center justify-center gap-3 text-xs">
            {actual > 1 ? (
              <Link href={enlace(actual - 1)} className="text-verde underline">
                ← Anterior
              </Link>
            ) : (
              <span className="text-gray-300">← Anterior</span>
            )}
            <span>
              Página {actual} de {paginas}
            </span>
            {actual < paginas ? (
              <Link href={enlace(actual + 1)} className="text-verde underline">
                Siguiente →
              </Link>
            ) : (
              <span className="text-gray-300">Siguiente →</span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
