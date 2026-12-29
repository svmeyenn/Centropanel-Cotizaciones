"use server";

import { createClient } from "@/lib/supabase/server";
import { requerirVendedor } from "@/lib/sesion";
import { revalidatePath } from "next/cache";
import type { Rol } from "@/types/database";
import { AREAS, CASILLAS_FIN, NIVELES, PERFIL_SUPER, esSuperAdmin } from "@/lib/permisos";

export interface DatosVendedor {
  nombre: string;
  cargo: string;
  email: string;
  telefono: string;
  // "F", "M" o vacio: vacio, se infiere del nombre. Lo usan las plantillas de mensajes.
  genero: "" | "F" | "M";
  rol: Rol;
  // A que mercado entra: Chile, Peru o Ambos. Administrador + Ambos es el
  // administrador general, el unico que cruza paises.
  mercado: "Chile" | "Peru" | "Ambos";
  puede_ver: boolean;
  puede_crear: boolean;
  puede_editar: boolean;
  puede_admin: boolean;
  activo: boolean;
  // Plantilla de acceso de la que parte (null = sin perfil), el nivel por area ya
  // ajustado a la persona y sus casillas de finanzas.
  id_perfil: number | null;
  permisos: Record<string, string>;
  fin: Record<string, boolean>;
}

// Solo lo conocido llega a la base: areas, niveles y casillas validos.
function accesoLimpio(d: DatosVendedor) {
  const permisos: Record<string, string> = {};
  for (const a of AREAS) {
    const n = d.permisos[a.k] ?? "ninguno";
    permisos[a.k] = (NIVELES as readonly string[]).includes(n) ? n : "ninguno";
  }
  const fin: Record<string, boolean> = {};
  for (const [k] of CASILLAS_FIN) fin[k] = !!d.fin[k];
  return { permisos, fin };
}

export async function actualizarVendedor(id: number, d: DatosVendedor) {
  const yo = await requerirVendedor();
  if (yo.rol !== "Administrador") {
    return { error: "Solo el administrador puede cambiar los accesos." };
  }
  if (!d.nombre.trim()) return { error: "Indique el nombre." };
  const acceso = accesoLimpio(d);

  // Un administrador no puede quitarse a si mismo el rol ni desactivarse: si lo
  // hiciera y fuera el unico, nadie podria volver a administrar el sistema.
  if (id === yo.id) {
    if (d.rol !== "Administrador") {
      return { error: "No puede quitarse a usted mismo el perfil de Administrador." };
    }
    if (!d.activo) {
      return { error: "No puede desactivar su propia cuenta." };
    }
  }

  // Ser super administrador lo concede otro super administrador, y no se puede
  // dejar de serlo a uno mismo.
  const actual = await (await createClient())
    .from("vendedores")
    .select("id_perfil")
    .eq("id", id)
    .single();
  const eraSuper = actual.data?.id_perfil === PERFIL_SUPER;
  if ((d.id_perfil === PERFIL_SUPER) !== eraSuper && !esSuperAdmin(yo)) {
    return { error: "Solo un super administrador concede o quita ese perfil." };
  }
  if (id === yo.id && esSuperAdmin(yo) && d.id_perfil !== PERFIL_SUPER) {
    return { error: "No puede quitarse a usted mismo el perfil de super administrador." };
  }

  const supabase = await createClient();

  // Tampoco se puede dejar el sistema sin ningun administrador activo.
  if (d.rol !== "Administrador" || !d.activo) {
    const { count } = await supabase
      .from("vendedores")
      .select("id", { count: "exact", head: true })
      .eq("rol", "Administrador")
      .eq("activo", true)
      .neq("id", id);
    if (!count) {
      return {
        error: "Debe quedar al menos un Administrador activo en el sistema.",
      };
    }
  }

  const { error } = await supabase
    .from("vendedores")
    .update({
      nombre: d.nombre.trim(),
      cargo: d.cargo.trim() || null,
      email: d.email.trim() || null,
      telefono: d.telefono.trim() || null,
      genero: d.genero || null,
      rol: d.rol,
      mercado: d.mercado,
      puede_ver: d.puede_ver,
      puede_crear: d.puede_crear,
      puede_editar: d.puede_editar,
      puede_admin: d.puede_admin,
      activo: d.activo,
      id_perfil: d.id_perfil,
      permisos: acceso.permisos,
      ...acceso.fin,
    })
    .eq("id", id);
  if (error) return { error: error.message };

  revalidatePath("/vendedores");
  return { ok: true };
}

// Alta de una persona nueva: hay que crearle la ficha y tambien el acceso, que
// son dos cosas distintas --la ficha vive en vendedores y el acceso en el
// servicio de autenticacion--.
//
// Se usa el registro normal, el mismo que usaria la persona, y no una llave de
// administrador: esa llave abre la base entera saltandose las reglas de
// acceso, y guardarla en el servidor por esto no se justifica.
//
// Registrarse por su cuenta no da acceso a nada: quien no tenga ficha en
// vendedores queda fuera al primer intento.
export async function crearVendedor(d: DatosVendedor, password: string, forzarCambio: boolean) {
  const yo = await requerirVendedor();
  if (yo.rol !== "Administrador") {
    return { error: "Solo el administrador puede crear usuarios." };
  }
  const nombre = d.nombre.trim();
  const email = d.email.trim().toLowerCase();
  if (!nombre) return { error: "Indique el nombre." };
  if (!email) return { error: "Indique el correo: es con lo que entra al sistema." };
  if (d.id_perfil === PERFIL_SUPER && !esSuperAdmin(yo)) {
    return { error: "Solo un super administrador concede ese perfil." };
  }
  const acceso = accesoLimpio(d);
  if (password.length < 8) {
    return { error: "La clave debe tener al menos 8 caracteres." };
  }

  const supabase = await createClient();

  const { data: repetido } = await supabase
    .from("vendedores")
    .select("id, nombre")
    .ilike("email", email)
    .maybeSingle();
  if (repetido) {
    return { error: `Ese correo ya lo usa ${repetido.nombre}.` };
  }

  // Cliente aparte y sin cookies: si compartiera el del pedido, la sesion del
  // administrador quedaria reemplazada por la del usuario recien creado.
  const { createClient: createSupabase } = await import("@supabase/supabase-js");
  const suelto = createSupabase(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );

  const { data: alta, error: eAuth } = await suelto.auth.signUp({ email, password });
  if (eAuth) {
    return {
      error:
        eAuth.message.toLowerCase().includes("already")
          ? "Ese correo ya tiene acceso al sistema."
          : eAuth.message,
    };
  }
  const userId = alta.user?.id;
  if (!userId) return { error: "No se pudo crear el acceso." };
  // Si el correo ya tiene acceso, Supabase no avisa: devuelve un usuario sin
  // identidades y con un id que no existe. Sin esta revision la ficha fallaba
  // despues con un error de llave foranea que no explicaba nada. Los accesos se
  // comparten entre produccion y pruebas, asi que le pasa a quien ya fue creado
  // en el otro ambiente.
  if (alta.user && Array.isArray(alta.user.identities) && alta.user.identities.length === 0) {
    return {
      error:
        "Ese correo ya tiene acceso al sistema (los accesos son los mismos en produccion y en pruebas). No hace falta crearlo de nuevo: solo falta su ficha en este ambiente, que se vincula a su acceso existente. Pidalo y se completa.",
    };
  }

  const { error } = await supabase.from("vendedores").insert({
    user_id: userId,
    nombre,
    cargo: d.cargo.trim() || null,
    email,
    telefono: d.telefono.trim() || null,
    genero: d.genero || null,
    rol: d.rol,
    mercado: d.mercado,
    puede_ver: d.puede_ver,
    puede_crear: d.puede_crear,
    puede_editar: d.puede_editar,
    puede_admin: d.puede_admin,
    activo: d.activo,
    id_perfil: d.id_perfil,
    permisos: acceso.permisos,
    ...acceso.fin,
    debe_cambiar_password: forzarCambio,
  });

  // El acceso quedo creado; sin ficha no sirve de nada, asi que se avisa en vez
  // de dejar la mitad hecha en silencio.
  if (error) {
    return {
      error: `Se creo el acceso pero no la ficha: ${error.message}. Avise para completarla.`,
    };
  }

  revalidatePath("/vendedores");
  // La confirmacion del correo depende de la configuracion del proyecto; la
  // pantalla avisa segun corresponda.
  return { ok: true, confirmacionPendiente: alta.session == null };
}

// Asigna a otra persona la clave que escriba el administrador y le cierra las sesiones
// abiertas. Lo hace la base, porque sin llave de administrador el servidor no puede tocar
// claves ajenas; ahi mismo se valida quien puede (supabase/seguridad/0002).
export async function asignarClave(id: number, clave: string, forzarCambio: boolean) {
  const yo = await requerirVendedor();
  if (yo.rol !== "Administrador") {
    return { error: "Solo el administrador puede asignar claves." };
  }
  if (id === yo.id) {
    return { error: "Su propia clave se cambia en \"Cambiar mi clave\"." };
  }
  if (clave.length < 8) return { error: "La clave debe tener al menos 8 caracteres." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("blanquear_clave", {
    p_vendedor: id,
    p_clave: clave,
    p_forzar: forzarCambio,
  });
  if (error) return { error: error.message };

  revalidatePath("/vendedores");
  return { ok: true };
}
