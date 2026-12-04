// Edge Function: asistente-ia
// Asistente de IA del CRM FIBRACOR — Etapa 1: SOLO LECTURA, datos internos.
//
// Seguridad (lo importante):
//  - Valida el JWT del usuario y su área (solo Direccion/Operaciones por ahora).
//  - Las herramientas de lectura corren con un cliente creado CON EL JWT DEL
//    USUARIO (no service role), así la RLS filtra solo. La IA ve únicamente lo
//    que el usuario puede ver. No se puede engañar al modelo para revelar lo
//    que la base no le entrega.
//  - A la IA se le manda solo texto interno. No se incluyen nombres/CUIT de
//    clientes (solo códigos internos de obra).
//  - Las API keys viven en secretos (GEMINI_API_KEY / GROQ_API_KEY), nunca en
//    el navegador.
//
// Proveedores: se intenta Gemini (gratis) y, si agota su cupo (429/503), se cae
// a Groq (gratis) como respaldo, para no quedarse sin servicio.

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const GEMINI_API_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const GROQ_API_KEY = Deno.env.get("GROQ_API_KEY") ?? "";

// Modelos de Gemini a probar en orden (flash-lite: cupo gratis más holgado).
const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-lite-latest",
  "gemini-3.1-flash-lite",
  "gemini-3-flash-preview",
];
const urlModelo = (m: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

// Modelos de Groq (respaldo). Verificados con function calling.
const GROQ_MODELS = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";

// Áreas que pueden usar el asistente en la Etapa 1.
const AREAS_PERMITIDAS = ["Direccion", "Operaciones"];

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
// Error que indica "este proveedor agotó su cupo": dispara el fallback.
class CuotaError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ==============================
// Definición de herramientas (neutra), con esquema de parámetros compartido.
// Se adapta al formato de cada proveedor más abajo.
// ==============================

const DEFS = [
  {
    name: "buscar_stock",
    description: "Busca artículos del inventario por descripción, código, SKU o marca. Devuelve cantidades y ubicación.",
    parameters: {
      type: "object",
      properties: { texto: { type: "string", description: "Qué buscar: descripción, código, SKU o marca del artículo." } },
      required: ["texto"],
    },
  },
  {
    name: "ver_pendientes",
    description: "Lista los pendientes/urgentes. Se puede filtrar por estado (abierto/resuelto) y prioridad (urgente/normal).",
    parameters: {
      type: "object",
      properties: {
        estado: { type: "string", description: "abierto | resuelto | todos. Por defecto abierto." },
        solo_urgentes: { type: "boolean", description: "true para traer solo los urgentes." },
      },
    },
  },
  {
    name: "ver_reportes",
    description: "Lista los reportes de obra/actuación técnica, incluyendo qué técnico cargó cada uno. Sirve para analizar quién carga más reportes o quién redacta mejor. Se puede filtrar por tipo.",
    parameters: {
      type: "object",
      properties: {
        tipo: { type: "string", description: "actuacion | avance | todos. Por defecto todos." },
        limite: { type: "number", description: "Cuántos traer (máx 50). Por defecto 15. Para contar por técnico, pedí bastantes (ej. 50)." },
      },
    },
  },
  {
    name: "ver_remitos",
    description: "Lista remitos de entrega de materiales. El filtro de obra acepta parte del código o del nombre de la obra (no hace falta el código exacto).",
    parameters: {
      type: "object",
      properties: {
        obra: { type: "string", description: "Parte del código (ej. OB-0012) o del nombre de la obra. Opcional." },
        firma: { type: "string", description: "pendiente | firmado | todos. Coincidencia parcial. Por defecto todos." },
        limite: { type: "number", description: "Cuántos traer (máx 20). Por defecto 10." },
      },
    },
  },
  {
    name: "ver_presupuestos",
    description: "Lista presupuestos/cotizaciones. Filtros por estado (coincidencia parcial: borrador/enviado/aprobado/rechazado) y por obra (parte del código o nombre). No incluye nombre del cliente, solo el código.",
    parameters: {
      type: "object",
      properties: {
        estado: { type: "string", description: "Estado o parte de él. Opcional (todos por defecto)." },
        obra: { type: "string", description: "Parte del código o nombre de la obra. Opcional." },
        limite: { type: "number", description: "Cuántos traer (máx 20). Por defecto 10." },
      },
    },
  },
  {
    name: "ver_obras",
    description: "Lista obras/proyectos. Filtros por estado (coincidencia parcial) y por obra (parte del código O del nombre). No incluye nombre del cliente.",
    parameters: {
      type: "object",
      properties: {
        estado: { type: "string", description: "Estado o parte de él (ej. ejecucion, finalizada). Opcional." },
        obra: { type: "string", description: "Parte del código o del nombre de la obra. Opcional." },
        limite: { type: "number", description: "Cuántos traer (máx 20). Por defecto 15." },
      },
    },
  },
  {
    name: "ver_compras",
    description: "Lista órdenes de compra. Filtros por estado (parcial: solicitada/aprobada/parcial/recibida), por obra (parte del código o nombre) y por proveedor (parte del nombre). Ninguno es obligatorio.",
    parameters: {
      type: "object",
      properties: {
        estado: { type: "string", description: "Estado o parte de él. Opcional." },
        obra: { type: "string", description: "Parte del código o nombre de la obra. Opcional." },
        proveedor: { type: "string", description: "Parte del nombre del proveedor. Opcional." },
        limite: { type: "number", description: "Cuántos traer (máx 20). Por defecto 10." },
      },
    },
  },
  {
    name: "ver_costos_obra",
    description: "Lista los costos cargados a una obra (materiales, mano de obra, extras). Útil para gastos y márgenes. La obra se indica por parte del código o del nombre; si hay varias coincidencias, devuelve la lista para elegir.",
    parameters: {
      type: "object",
      properties: {
        obra: { type: "string", description: "Parte del código (ej. OB-0012) o del nombre de la obra. Obligatorio." },
        limite: { type: "number", description: "Cuántos traer (máx 30). Por defecto 20." },
      },
      required: ["obra"],
    },
  },
  {
    name: "ver_proveedores",
    description: "Busca proveedores por nombre o rubro. Devuelve datos de contacto internos.",
    parameters: {
      type: "object",
      properties: {
        texto: { type: "string", description: "Nombre o rubro del proveedor a buscar. Opcional (lista todos si se omite)." },
        limite: { type: "number", description: "Cuántos traer (máx 20). Por defecto 15." },
      },
    },
  },
];

// Formato Gemini: function_declarations.
const TOOLS_GEMINI = [{ function_declarations: DEFS }];
// Formato OpenAI/Groq: [{ type:"function", function:{...} }].
const TOOLS_GROQ = DEFS.map((d) => ({ type: "function", function: d }));

// ==============================
// Ejecución de herramientas (CON RLS del usuario)
// ==============================

// Resuelve obras que coinciden con un texto por CÓDIGO o NOMBRE (parcial).
// Devuelve la lista de obras {id, obra_id, nombre_obra}. Vacío si no hay texto
// o no hay coincidencias. Permite que la IA filtre sin el código exacto.
async function resolverObras(userClient: any, texto: string) {
  const t = texto.trim();
  if (!t) return [];
  const { data } = await userClient
    .from("obras")
    .select("id, obra_id, nombre_obra")
    .or(`obra_id.ilike.%${t}%,nombre_obra.ilike.%${t}%`)
    .limit(20);
  return (data as any[]) ?? [];
}

async function ejecutarHerramienta(
  nombre: string,
  args: Record<string, unknown>,
  userClient: ReturnType<typeof createClient>,
): Promise<unknown> {
  if (nombre === "buscar_stock") {
    const texto = String(args.texto ?? "").trim();
    if (!texto) return { error: "Falta el texto a buscar." };
    const { data, error } = await userClient
      .from("inventario")
      .select("item_id, descripcion, marca, sku, unidad, stock_disponible, stock_en_obra, stock_minimo, ubicacion_fisica")
      .eq("activo", true)
      .or(`descripcion.ilike.%${texto}%,item_id.ilike.%${texto}%,sku.ilike.%${texto}%,marca.ilike.%${texto}%,codigo_barras.ilike.%${texto}%`)
      .order("descripcion")
      .limit(15);
    if (error) return { error: error.message };
    return { resultados: data ?? [] };
  }

  if (nombre === "ver_pendientes") {
    const estado = String(args.estado ?? "abierto");
    const soloUrgentes = args.solo_urgentes === true;
    let q = userClient
      .from("pendientes")
      .select("tipo_pedido, descripcion, prioridad, estado, vence_el, obra:obras(obra_id, nombre_obra), responsable:usuarios!pendientes_responsable_id_fkey(nombre)")
      .order("vence_el", { ascending: true, nullsFirst: false })
      .limit(30);
    if (estado !== "todos") q = q.eq("estado", estado);
    if (soloUrgentes) q = q.eq("prioridad", "urgente");
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { pendientes: data ?? [] };
  }

  if (nombre === "ver_reportes") {
    const tipo = String(args.tipo ?? "todos");
    const limite = Math.min(Number(args.limite ?? 15) || 15, 50);
    let q = userClient
      .from("reportes")
      .select("reporte_id, fecha, tipo, sector, pct_avance, falla_reportada, estado_final, trabajos_realizados, faltantes_urgentes, obra:obras(obra_id, nombre_obra), tecnico:usuarios!reportes_tecnico_id_fkey(nombre)")
      .order("fecha", { ascending: false })
      .limit(limite);
    if (tipo !== "todos") q = q.eq("tipo", tipo);
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { reportes: data ?? [] };
  }

  if (nombre === "ver_remitos") {
    const obra = String(args.obra ?? "").trim();
    const firma = String(args.firma ?? "todos").trim().toLowerCase();
    const limite = Math.min(Number(args.limite ?? 10) || 10, 20);
    let q = userClient
      .from("remitos")
      .select("remito_id, fecha, firma_estado, facturacion_estado, recibido_por, observaciones, obra:obras(obra_id, nombre_obra)")
      .order("fecha", { ascending: false })
      .limit(limite);
    if (obra) {
      const obras = await resolverObras(userClient, obra);
      if (obras.length === 0) return { remitos: [], nota: `No encontré obras que coincidan con "${obra}".` };
      q = q.in("obra_id", obras.map((o: any) => o.id));
    }
    if (firma && firma !== "todos") q = q.ilike("firma_estado", `%${firma}%`);
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { remitos: data ?? [] };
  }

  if (nombre === "ver_presupuestos") {
    const estado = String(args.estado ?? "todos").trim().toLowerCase();
    const obra = String(args.obra ?? "").trim();
    const limite = Math.min(Number(args.limite ?? 10) || 10, 20);
    let q = userClient
      .from("presupuestos")
      .select("presupuesto_id, fecha, estado, moneda, validez_dias, observaciones, obra:obras(obra_id, nombre_obra)")
      .order("fecha", { ascending: false })
      .limit(limite);
    if (estado && estado !== "todos") q = q.ilike("estado", `%${estado}%`);
    if (obra) {
      const obras = await resolverObras(userClient, obra);
      if (obras.length === 0) return { presupuestos: [], nota: `No encontré obras que coincidan con "${obra}".` };
      q = q.in("obra_id", obras.map((o: any) => o.id));
    }
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { presupuestos: data ?? [] };
  }

  if (nombre === "ver_obras") {
    const estado = String(args.estado ?? "todos").trim().toLowerCase();
    const obra = String(args.obra ?? "").trim();
    const limite = Math.min(Number(args.limite ?? 15) || 15, 20);
    let q = userClient
      .from("obras")
      .select("obra_id, nombre_obra, sitio, estado, fecha_inicio_est, fecha_fin_est, fecha_inicio_real, fecha_fin_real, observaciones")
      .order("fecha_inicio_est", { ascending: false, nullsFirst: false })
      .limit(limite);
    if (estado && estado !== "todos") q = q.ilike("estado", `%${estado}%`);
    // Coincidencia parcial por código O nombre de obra.
    if (obra) q = q.or(`obra_id.ilike.%${obra}%,nombre_obra.ilike.%${obra}%`);
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { obras: data ?? [] };
  }

  if (nombre === "ver_compras") {
    const estado = String(args.estado ?? "todos").trim().toLowerCase();
    const obra = String(args.obra ?? "").trim();
    const proveedor = String(args.proveedor ?? "").trim();
    const limite = Math.min(Number(args.limite ?? 10) || 10, 20);
    let q = userClient
      .from("compras")
      .select("compra_id, fecha_solicitud, fecha_aprobacion, fecha_recepcion, estado, total_estimado, moneda, observaciones, obra:obras(obra_id, nombre_obra), proveedor:proveedores(proveedor_id, nombre)")
      .order("fecha_solicitud", { ascending: false, nullsFirst: false })
      .limit(limite);
    if (estado && estado !== "todos") q = q.ilike("estado", `%${estado}%`);
    if (obra) {
      const obras = await resolverObras(userClient, obra);
      if (obras.length === 0) return { compras: [], nota: `No encontré obras que coincidan con "${obra}".` };
      q = q.in("obra_id", obras.map((o: any) => o.id));
    }
    if (proveedor) {
      const { data: provs } = await userClient
        .from("proveedores").select("id").ilike("nombre", `%${proveedor}%`).limit(20);
      const ids = ((provs as any[]) ?? []).map((p: any) => p.id);
      if (ids.length === 0) return { compras: [], nota: `No encontré proveedores que coincidan con "${proveedor}".` };
      q = q.in("proveedor_id", ids);
    }
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { compras: data ?? [] };
  }

  if (nombre === "ver_costos_obra") {
    const obra = String(args.obra ?? "").trim();
    if (!obra) return { error: "Indicá una obra (código o parte del nombre)." };
    const limite = Math.min(Number(args.limite ?? 20) || 20, 30);
    // Resolver por código o nombre parcial.
    const obras = await resolverObras(userClient, obra);
    if (obras.length === 0) return { error: `No encontré obras que coincidan con "${obra}" (o no tenés acceso).` };
    if (obras.length > 1) {
      // Varias coinciden: pedir precisión, listando las opciones.
      return {
        ambiguo: true,
        mensaje: `Hay varias obras que coinciden con "${obra}". Especificá cuál.`,
        opciones: obras.map((o: any) => ({ obra_id: o.obra_id, nombre_obra: o.nombre_obra })),
      };
    }
    const elegida = obras[0];
    const { data, error } = await userClient
      .from("costos_obra")
      .select("concepto, monto, fecha, observaciones")
      .eq("obra_id", elegida.id)
      .order("fecha", { ascending: false })
      .limit(limite);
    if (error) return { error: error.message };
    return { obra: elegida.obra_id, nombre_obra: elegida.nombre_obra, costos: data ?? [] };
  }

  if (nombre === "ver_proveedores") {
    const texto = String(args.texto ?? "").trim();
    const limite = Math.min(Number(args.limite ?? 15) || 15, 20);
    let q = userClient
      .from("proveedores")
      .select("proveedor_id, nombre, rubros, contacto, email, telefono")
      .eq("activo", true)
      .order("nombre")
      .limit(limite);
    if (texto) q = q.or(`nombre.ilike.%${texto}%,rubros.ilike.%${texto}%`);
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { proveedores: data ?? [] };
  }

  return { error: `Herramienta desconocida: ${nombre}` };
}

const SYSTEM_PROMPT = `Sos el asistente interno del CRM de FIBRACOR (telecomunicaciones, Córdoba, Argentina).
Ayudás a Dirección y Operaciones a consultar datos internos. Podés leer: stock/inventario,
pendientes/urgentes, reportes de obra (con el técnico que los cargó), remitos, presupuestos,
obras, órdenes de compra, costos por obra y proveedores.
Reglas:
- Respondé en español rioplatense, claro y breve.
- Usá SIEMPRE las herramientas para traer datos reales; nunca inventes cantidades, nombres ni cifras.
- No hace falta el dato exacto: los filtros aceptan coincidencias parciales. Para una obra podés
  pasar parte del código (ej. OB-0012) O parte del nombre; para estados, parte de la palabra; para
  proveedores, parte del nombre. Elegí el filtro que mejor represente lo que pide el usuario.
- Si una herramienta devuelve "ambiguo" con una lista de opciones, mostrásela al usuario y pedile que elija.
- Si una herramienta no devuelve resultados, decilo con naturalidad.
- No menciones datos de clientes externos (nombres, CUIT): trabajás con códigos internos de obra.
- Si te piden crear, modificar o borrar algo, aclarás que por ahora solo podés consultar (lectura).
- Si la pregunta no es sobre el CRM, respondé que solo ayudás con datos internos de FIBRACOR.`;

// ==============================
// Proveedor 1: Gemini (formato nativo)
// ==============================

async function unaLlamadaGemini(contents: any[]): Promise<any> {
  const cuerpo = JSON.stringify({
    system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents,
    tools: TOOLS_GEMINI,
  });
  let ultimoStatus = 0, ultimoDetalle = "";
  for (const modelo of GEMINI_MODELS) {
    for (let intento = 0; intento < 3; intento++) {
      const resp = await fetch(`${urlModelo(modelo)}?key=${GEMINI_API_KEY}`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: cuerpo,
      });
      if (resp.ok) return await resp.json();
      ultimoStatus = resp.status;
      ultimoDetalle = (await resp.text()).slice(0, 300);
      if (resp.status === 503 || resp.status === 429) { await sleep(600 * (intento + 1)); continue; }
      break;
    }
  }
  // Cupo/saturación en todos los modelos -> pedir fallback.
  if (ultimoStatus === 503 || ultimoStatus === 429) {
    throw new CuotaError(`Gemini sin cupo (${ultimoStatus})`);
  }
  throw new HttpError(502, `Error de Gemini (${ultimoStatus}): ${ultimoDetalle}`);
}

async function conversarGemini(contents: any[], userClient: any): Promise<string> {
  for (let vuelta = 0; vuelta < 6; vuelta++) {
    const data = await unaLlamadaGemini(contents);
    const parts = data?.candidates?.[0]?.content?.parts ?? [];
    const fnCall = parts.find((p: any) => p.functionCall)?.functionCall;
    if (fnCall) {
      // Reenviar el turno del modelo COMPLETO (preserva thought_signature de 3.x).
      contents.push({ role: "model", parts });
      const resultado = await ejecutarHerramienta(fnCall.name, fnCall.args ?? {}, userClient);
      contents.push({ role: "user", parts: [{ functionResponse: { name: fnCall.name, response: { resultado } } }] });
      continue;
    }
    const texto = parts.map((p: any) => p.text ?? "").join("").trim();
    return texto || "No tengo una respuesta para eso.";
  }
  return "La consulta fue muy compleja; probá reformularla más simple.";
}

// ==============================
// Proveedor 2: Groq (formato OpenAI) — respaldo
// ==============================

async function unaLlamadaGroq(mensajes: any[]): Promise<any> {
  let ultimoStatus = 0, ultimoDetalle = "";
  for (const modelo of GROQ_MODELS) {
    for (let intento = 0; intento < 2; intento++) {
      const resp = await fetch(GROQ_URL, {
        method: "POST",
        headers: { Authorization: `Bearer ${GROQ_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: modelo, messages: mensajes, tools: TOOLS_GROQ, temperature: 0.3 }),
      });
      if (resp.ok) return await resp.json();
      ultimoStatus = resp.status;
      ultimoDetalle = (await resp.text()).slice(0, 300);
      if (resp.status === 503 || resp.status === 429) { await sleep(600 * (intento + 1)); continue; }
      break;
    }
  }
  throw new HttpError(502, `Error de Groq (${ultimoStatus}): ${ultimoDetalle}`);
}

async function conversarGroq(pregunta: string, historial: any[], userClient: any): Promise<string> {
  const mensajes: any[] = [{ role: "system", content: SYSTEM_PROMPT }];
  for (const h of historial.slice(-10)) {
    mensajes.push({ role: h.rol === "model" ? "assistant" : "user", content: String(h.texto ?? "") });
  }
  mensajes.push({ role: "user", content: pregunta });

  for (let vuelta = 0; vuelta < 6; vuelta++) {
    const data = await unaLlamadaGroq(mensajes);
    const msg = data?.choices?.[0]?.message;
    if (!msg) return "No tengo una respuesta para eso.";
    const toolCalls = msg.tool_calls ?? [];
    if (toolCalls.length > 0) {
      // El assistant pidió herramientas: reenviar su mensaje y responder cada una.
      mensajes.push(msg);
      for (const tc of toolCalls) {
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(tc.function?.arguments ?? "{}"); } catch { /* args vacíos */ }
        const resultado = await ejecutarHerramienta(tc.function?.name ?? "", args, userClient);
        mensajes.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify({ resultado }) });
      }
      continue;
    }
    return String(msg.content ?? "").trim() || "No tengo una respuesta para eso.";
  }
  return "La consulta fue muy compleja; probá reformularla más simple.";
}

// ==============================
// Handler
// ==============================

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    if (!GEMINI_API_KEY && !GROQ_API_KEY) {
      throw new HttpError(500, "Falta configurar GEMINI_API_KEY o GROQ_API_KEY en los secretos de Supabase.");
    }

    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) throw new HttpError(401, "Falta sesión.");

    // Cliente CON LA IDENTIDAD DEL USUARIO: las lecturas respetan la RLS.
    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data: { user }, error: errUser } = await userClient.auth.getUser(jwt);
    if (errUser || !user) throw new HttpError(401, "Sesión inválida.");

    const { data: perfil } = await userClient
      .from("usuarios").select("area, activo").eq("id", user.id).single();
    if (!perfil?.activo || !AREAS_PERMITIDAS.includes((perfil as any).area)) {
      throw new HttpError(403, "El asistente está disponible por ahora solo para Dirección y Operaciones.");
    }

    const body = await req.json();
    const pregunta = String(body.pregunta ?? "").trim();
    if (!pregunta) throw new HttpError(400, "Falta la pregunta.");
    const historial = Array.isArray(body.historial) ? body.historial : [];

    // 1) Intentar Gemini. 2) Si agotó cupo (CuotaError) y hay Groq, usar Groq.
    try {
      if (!GEMINI_API_KEY) throw new CuotaError("Sin GEMINI_API_KEY");
      const contents: any[] = [];
      for (const h of historial.slice(-10)) {
        contents.push({ role: h.rol === "model" ? "model" : "user", parts: [{ text: String(h.texto ?? "") }] });
      }
      contents.push({ role: "user", parts: [{ text: pregunta }] });
      const respuesta = await conversarGemini(contents, userClient);
      return json({ respuesta, proveedor: "gemini" });
    } catch (e) {
      if (e instanceof CuotaError && GROQ_API_KEY) {
        const respuesta = await conversarGroq(pregunta, historial, userClient);
        return json({ respuesta, proveedor: "groq" });
      }
      throw e;
    }
  } catch (e: any) {
    if (e instanceof CuotaError) {
      // Ambos proveedores sin cupo (o no configurados).
      return json({ error: "El asistente está con mucha demanda en este momento. Probá de nuevo en unos segundos." }, 503);
    }
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error("Error asistente-ia:", e);
    return json({ error: e.message }, status);
  }
});
