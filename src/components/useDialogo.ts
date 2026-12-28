import { useEffect, useRef } from "react";

const ENFOCABLES =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Las ventanas abiertas, en orden: el Tab solo lo atiende la de mas arriba.
const pila: HTMLElement[] = [];

// Lo que se espera de cualquier ventana emergente: el foco entra al abrirla, el
// Tab no se escapa a la pantalla de atras, el fondo no se desplaza y al cerrar
// el foco vuelve a donde estaba. Escape llama a alEscapar cuando se entrega.
export default function useDialogo<T extends HTMLElement>(activo = true, alEscapar?: () => void) {
  const ref = useRef<T>(null);
  const escapar = useRef(alEscapar);
  useEffect(() => {
    escapar.current = alEscapar;
  });

  useEffect(() => {
    const caja = ref.current;
    if (!activo || !caja) return;
    const antes = document.activeElement as HTMLElement | null;
    const desplazamiento = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    pila.push(caja);
    // Un autoFocus dentro de la ventana manda; si no, el primer campo.
    if (!caja.contains(document.activeElement)) {
      (caja.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea") ?? caja).focus();
    }

    function teclear(e: KeyboardEvent) {
      if (pila[pila.length - 1] !== caja) return;
      if (e.key === "Escape") escapar.current?.();
      if (e.key !== "Tab") return;
      const lista = Array.from(caja!.querySelectorAll<HTMLElement>(ENFOCABLES)).filter((x) => x.offsetParent !== null);
      if (lista.length === 0) return;
      const primero = lista[0];
      const ultimo = lista[lista.length - 1];
      const actual = document.activeElement;
      if (e.shiftKey && (actual === primero || actual === caja)) {
        e.preventDefault();
        ultimo.focus();
      } else if (!e.shiftKey && actual === ultimo) {
        e.preventDefault();
        primero.focus();
      }
    }
    document.addEventListener("keydown", teclear);
    return () => {
      document.removeEventListener("keydown", teclear);
      pila.splice(pila.indexOf(caja), 1);
      document.body.style.overflow = desplazamiento;
      antes?.focus();
    };
  }, [activo]);

  return ref;
}
