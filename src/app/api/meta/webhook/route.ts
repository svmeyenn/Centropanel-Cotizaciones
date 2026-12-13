import { createHmac, timingSafeEqual } from "node:crypto";
import {
  avisoDeFormulario,
  graph,
  ingresar,
  paginas,
  paisDe,
  type LeadFormulario,
  type Pagina,
} from "@/lib/metaIngreso";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Comprobacion que hace Meta al dar de alta el webhook.
export async function GET(pedido: Request) {
  const q = new URL(pedido.url).searchParams;
  const clave = process.env.META_VERIFY_TOKEN;
  if (!clave || q.get("hub.mode") !== "subscribe" || q.get("hub.verify_token") !== clave)
    return new Response("No autorizado", { status: 403 });
  return new Response(q.get("hub.challenge") ?? "");
}

function firmaValida(cuerpo: string, firma: string | null) {
  const secreto = process.env.META_APP_SECRET;
  if (!secreto || !firma) return false;
  const esperada = Buffer.from(`sha256=${createHmac("sha256", secreto).update(cuerpo).digest("hex")}`);
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}

export async function POST(pedido: Request) {
  const cuerpo = await pedido.text();
  if (!firmaValida(cuerpo, pedido.headers.get("x-hub-signature-256")))
    return new Response("Firma invalida", { status: 401 });

  try {
    await procesar(JSON.parse(cuerpo));
  } catch (e) {
    // Con un error Meta reintenta; lo que ya entro no se repite.
    console.error("meta webhook", e);
    return new Response("Error", { status: 500 });
  }
  return new Response("OK");
}

/* eslint-disable @typescript-eslint/no-explicit-any */
async function procesar(aviso: any) {
  let lista: Pagina[] | null = null;
  // La pagina (o cuenta de Instagram) duena del aviso, para leer con su token.
  const paginaDe = async (id: string) => {
    lista ??= await paginas();
    return lista.find((p) => p.id === id || p.instagram_business_account?.id === id);
  };

  for (const entrada of aviso.entry ?? []) {
    const idEntrada = String(entrada.id);

    for (const cambio of entrada.changes ?? []) {
      const v = cambio.value ?? {};
      if (cambio.field === "leadgen") {
        const pagina = await paginaDe(idEntrada);
        if (!pagina) throw new Error(`Sin acceso a la pagina ${idEntrada}`);
        const lead = await graph<LeadFormulario>(
          `${v.leadgen_id}?fields=id,created_time,platform,field_data`,
          pagina.access_token
        );
        const formulario = v.form_id
          ? (await graph<{ name?: string }>(`${v.form_id}?fields=name`, pagina.access_token)).name
          : undefined;
        await ingresar(avisoDeFormulario(lead, formulario, paisDe(pagina.id)));
      } else if (aviso.object === "whatsapp_business_account" && cambio.field === "messages") {
        const numero = v.metadata?.phone_number_id;
        for (const m of v.messages ?? []) {
          const contacto = (v.contacts ?? []).find((c: any) => c.wa_id === m.from);
          await ingresar({
            externo: `wa:${numero}:${m.from}`,
            nombre: contacto?.profile?.name ?? `+${m.from}`,
            telefono: `+${m.from}`,
            whatsapp: `+${m.from}`,
            fecha: new Date(Number(m.timestamp) * 1000).toISOString(),
            origen: "whatsapp",
            canal: "WhatsApp",
            mensaje: m.text?.body,
            pais: paisDe(numero),
          });
        }
      }
    }

    // Messenger e Instagram. "standby" es lo que llega cuando otra aplicacion
    // (Clientify) es la que atiende la conversacion.
    const instagram = aviso.object === "instagram";
    for (const m of [...(entrada.messaging ?? []), ...(entrada.standby ?? [])]) {
      const persona = m.sender?.id;
      // Los ecos son las respuestas de la propia pagina.
      if (!persona || persona === idEntrada || m.message?.is_echo || (!m.message && !m.postback)) continue;
      const pagina = await paginaDe(idEntrada);
      let nombre = "";
      if (pagina) {
        try {
          const p = await graph<{ name?: string; username?: string; first_name?: string; last_name?: string }>(
            `${persona}?fields=${instagram ? "name,username" : "first_name,last_name"}`,
            pagina.access_token
          );
          nombre = p.name || p.username || `${p.first_name ?? ""} ${p.last_name ?? ""}`.trim();
        } catch (e) {
          // Sin nombre igual entra el lead.
          console.error("meta perfil", e);
        }
      }
      await ingresar({
        externo: `msg:${idEntrada}:${persona}`,
        nombre: nombre || `Contacto de ${instagram ? "Instagram" : "Messenger"}`,
        fecha: m.timestamp ? new Date(Number(m.timestamp)).toISOString() : undefined,
        origen: instagram ? "instagram" : "facebook",
        canal: instagram ? "Instagram" : "Messenger",
        mensaje: m.message?.text ?? m.postback?.title,
        pais: paisDe(idEntrada, pagina?.id),
      });
    }
  }
}
