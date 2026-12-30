import MenuLateral from "@/components/MenuLateral";
import PestanasLaterales from "@/components/PestanasLaterales";
import { ProveedorEstados } from "@/components/ProveedorEstados";
import { catalogoEstados } from "@/lib/leerCatalogoEstados";
import { menuDe } from "@/lib/menu";
import { bandejaActiva } from "@/lib/omni/flags";
import { requerirVendedor } from "@/lib/sesion";
import { VERSION } from "@/lib/version";
import { ES_SANDBOX } from "@/lib/supabase/esquema";

// Arma la pantalla de quien trabaja con sesion: el menu fijo a la izquierda y
// el contenido a la derecha. Las pantallas sin sesion --ingreso, recuperar
// clave y el enlace publico del cliente-- no pasan por aqui.
export default async function Estructura({
  children,
}: {
  children: React.ReactNode;
}) {
  const v = await requerirVendedor();
  const catalogo = await catalogoEstados();
  // La Bandeja solo aparece con su interruptor encendido.
  const conBandeja = await bandejaActiva();
  const grupos = menuDe(v)
    .map((g) => ({ ...g, opciones: g.opciones.filter((o) => conBandeja || o.href !== "/bandeja") }))
    .filter((g) => g.opciones.length > 0);
  const config = grupos.find((g) => g.pestanas);

  return (
    <div className="flex min-h-screen">
      {/* Quien navega con teclado salta el menu de un solo Tab. */}
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-verde focus:text-white focus:text-sm focus:font-semibold focus:px-3 focus:py-2 focus:rounded"
      >
        Saltar al contenido
      </a>
      <MenuLateral
        grupos={grupos}
        nombre={v.nombre}
        rol={v.rol}
        version={VERSION}
        sandbox={ES_SANDBOX}
      />
      <main id="contenido" tabIndex={-1} className="flex-1 min-w-0 outline-none">
        <ProveedorEstados catalogo={catalogo}>
          <PestanasLaterales titulo={config?.titulo ?? ""} opciones={config?.opciones ?? []}>
            {children}
          </PestanasLaterales>
        </ProveedorEstados>
      </main>
    </div>
  );
}
