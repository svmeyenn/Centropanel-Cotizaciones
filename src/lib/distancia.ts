// Distancia por ruta desde la bodega hasta un destino, con la Routes API de
// Google (computeRoutes). Solo corre en el servidor: la clave nunca viaja al
// navegador. Se pide lo minimo (distancia, duracion y como se ubico el
// destino) y sin trafico, que es la tarifa Essentials.
//
// Google no permite guardar estos resultados: por eso no se escriben en la base.

export type EstadoDistancia =
  | "ok"
  | "aproximada" // se ubico la comuna o el lugar, no la direccion exacta
  | "imprecisa" // solo se ubico una region o el pais
  | "no_encontrada"
  | "sin_bodega"
  | "sin_clave"
  | "clave_invalida"
  | "cuota"
  | "error";

export interface ResultadoDistancia {
  estado: EstadoDistancia;
  km?: number;
  minutos?: number;
}

export const hayClaveMaps = () => Boolean(process.env.GOOGLE_MAPS_API_KEY?.trim());

const PAIS: Record<number, { region: string; nombre: string }> = {
  1: { region: "cl", nombre: "Chile" },
  2: { region: "pe", nombre: "Perú" },
};

// Tipos de lugar que Google devuelve cuando solo ubico una zona amplia.
const AMPLIOS = new Set(["country", "administrative_area_level_1"]);
const PRECISOS = new Set([
  "street_address",
  "route",
  "premise",
  "subpremise",
  "street_number",
  "intersection",
  "establishment",
  "point_of_interest",
]);

// Agrega el pais si el texto no lo trae, para que Google no ubique una comuna
// homonima de otro pais.
function conPais(destino: string, idPais: number): string {
  const { nombre } = PAIS[idPais];
  const norm = destino.toLowerCase();
  const yaTiene = norm.includes(nombre.toLowerCase()) || (idPais === 2 && norm.includes("peru"));
  return yaTiene ? destino : `${destino}, ${nombre}`;
}

interface RespuestaRoutes {
  routes?: { distanceMeters?: number; duration?: string }[];
  geocodingResults?: { destination?: { type?: string[]; partialMatch?: boolean } };
  error?: { code?: number; status?: string; message?: string };
}

export async function distanciaDesdeBodega(
  origen: string,
  destino: string,
  idPais: number
): Promise<ResultadoDistancia> {
  const clave = process.env.GOOGLE_MAPS_API_KEY?.trim();
  if (!clave) return { estado: "sin_clave" };
  if (!PAIS[idPais]) return { estado: "error" };
  if (!origen.trim()) return { estado: "sin_bodega" };

  let respuesta: Response;
  try {
    respuesta = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Goog-Api-Key": clave,
        "X-Goog-FieldMask": "routes.distanceMeters,routes.duration,geocodingResults",
      },
      body: JSON.stringify({
        origin: { address: conPais(origen, idPais) },
        destination: { address: conPais(destino, idPais) },
        travelMode: "DRIVE",
        routingPreference: "TRAFFIC_UNAWARE",
        regionCode: PAIS[idPais].region,
        languageCode: "es",
        units: "METRIC",
      }),
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
  } catch {
    return { estado: "error" };
  }

  let datos: RespuestaRoutes = {};
  try {
    datos = (await respuesta.json()) as RespuestaRoutes;
  } catch {
    /* respuesta sin cuerpo: se decide por el codigo HTTP */
  }

  if (!respuesta.ok) {
    const estado = datos.error?.status ?? "";
    if (respuesta.status === 429 || estado === "RESOURCE_EXHAUSTED") return { estado: "cuota" };
    if (respuesta.status === 401 || respuesta.status === 403) return { estado: "clave_invalida" };
    if (respuesta.status === 404 || estado === "NOT_FOUND" || estado === "ZERO_RESULTS")
      return { estado: "no_encontrada" };
    // Una direccion que Google no logra ubicar vuelve como 400 INVALID_ARGUMENT.
    if (respuesta.status === 400 && /geocod|address|location|waypoint/i.test(datos.error?.message ?? ""))
      return { estado: "no_encontrada" };
    return { estado: "error" };
  }

  const ruta = datos.routes?.[0];
  if (!ruta || typeof ruta.distanceMeters !== "number") return { estado: "no_encontrada" };

  const km = Math.round(ruta.distanceMeters / 100) / 10;
  const segundos = Number.parseInt(ruta.duration ?? "", 10);
  const minutos = Number.isFinite(segundos) ? Math.round(segundos / 60) : undefined;

  const ubic = datos.geocodingResults?.destination;
  const tipos = (ubic?.type ?? []).filter((t) => t !== "political");
  if (tipos.length > 0 && tipos.every((t) => AMPLIOS.has(t))) return { estado: "imprecisa", km, minutos };
  // Sin calle ni numero ubicados (solo comuna, ciudad o barrio), o con
  // coincidencia parcial, la distancia llega al centro de la zona.
  if (ubic?.partialMatch || (tipos.length > 0 && !tipos.some((t) => PRECISOS.has(t))))
    return { estado: "aproximada", km, minutos };
  return { estado: "ok", km, minutos };
}
