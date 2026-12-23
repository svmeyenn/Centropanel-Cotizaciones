"use server";

import { revalidatePath } from "next/cache";
import { puedeVerRuta } from "@/lib/menu";
import { requerirVendedor } from "@/lib/sesion";
import { createClient } from "@/lib/supabase/server";

// Alta (id nulo), cambio de nombre o vigencia. No se borra: una ficha puede tenerlo puesto.
export async function guardarTipoCliente(id: number | null, nombre: string, activo: boolean) {
  const v = await requerirVendedor();
  if (!puedeVerRuta(v, "/tipos-cliente")) return { error: "Solo el administrador general puede hacer esto." };
  if (!nombre.trim()) return { error: "Indique el nombre." };

  const supabase = await createClient();
  const datos = { nombre: nombre.trim(), activo };
  const { error } = id === null
    ? await supabase.from("tipos_cliente").insert(datos)
    : await supabase.from("tipos_cliente").update(datos).eq("id", id);
  if (error) return { error: error.code === "23505" ? "Ya existe un tipo con ese nombre." : error.message };

  revalidatePath("/tipos-cliente");
  revalidatePath("/clientes");
  return { ok: true };
}
