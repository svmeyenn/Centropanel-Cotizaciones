// Reemplazo de window.confirm y window.prompt con una ventana propia. Usa el
// <dialog> del navegador, que ya trae foco atrapado, Escape y vuelta del foco.

const BOTON = "rounded px-4 py-2 text-sm font-semibold";
// Lo que borra o deshace se pinta de rojo para que no se confirme por inercia.
const DESTRUCTIVO = /anular|borrar|eliminar|rechaz|reversar|deshacer|quitar|cancelar|devolver/i;

function crear<K extends keyof HTMLElementTagNameMap>(tipo: K, clase: string, texto?: string) {
  const e = document.createElement(tipo);
  e.className = clase;
  if (texto) e.textContent = texto;
  return e;
}

function abrir(mensaje: string, inicial: string | null): Promise<string | null> {
  return new Promise((resolver) => {
    const ventana = crear("dialog", "m-auto w-[calc(100%-2rem)] max-w-md rounded bg-white p-0 text-[#1A1A1A] shadow-lg backdrop:bg-black/40");
    const forma = crear("form", "p-4 space-y-3");
    const titulo = crear("p", "text-sm whitespace-pre-line", mensaje);
    titulo.id = "dialogo-mensaje";
    ventana.setAttribute("aria-labelledby", titulo.id);
    forma.append(titulo);

    let campo: HTMLInputElement | null = null;
    if (inicial !== null) {
      campo = crear("input", "campo");
      campo.value = inicial;
      campo.required = true;
      campo.maxLength = 500;
      campo.setAttribute("aria-labelledby", titulo.id);
      forma.append(campo);
    }

    const pie = crear("div", "flex flex-wrap justify-end gap-2");
    const no = crear("button", `${BOTON} border border-gray-300 bg-white`, "Volver");
    no.type = "button";
    const color = DESTRUCTIVO.test(mensaje) ? "bg-red-700 text-white" : "bg-verde text-white";
    const si = crear("button", `${BOTON} ${color}`, "Confirmar");
    pie.append(no, si);
    forma.append(pie);
    ventana.append(forma);

    let respuesta: string | null = null;
    forma.addEventListener("submit", (e) => {
      e.preventDefault();
      const texto = campo ? campo.value.trim() : "";
      if (campo && !texto) return campo.focus();
      respuesta = texto;
      ventana.close();
    });
    no.addEventListener("click", () => ventana.close());
    // Las ventanas que haya debajo no deben reaccionar a este Escape ni a este Tab.
    ventana.addEventListener("keydown", (e) => e.stopPropagation());
    ventana.addEventListener("click", (e) => e.stopPropagation());
    ventana.addEventListener("close", () => {
      ventana.remove();
      resolver(respuesta);
    });

    document.body.append(ventana);
    ventana.showModal();
    // En una pregunta sin campo el foco parte en "Volver": un Enter por reflejo no borra nada.
    (campo ?? no).focus();
  });
}

export async function confirmar(mensaje: string): Promise<boolean> {
  return (await abrir(mensaje, null)) !== null;
}

// Devuelve null si se cierra sin confirmar.
export function pedirTexto(mensaje: string, inicial = ""): Promise<string | null> {
  return abrir(mensaje, inicial);
}
