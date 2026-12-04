// Edge Function: asistente-ia
// Asistente de IA del CRM FIBRACOR — Etapa 1: SOLO LECTURA, datos internos.
//
// Seguridad (lo importante):
//  - Valida el JWT del usuario y su área (solo Direccion/Operaciones por ahora).
//  - Las herramientas de lectura corren con un cliente creado CON EL JWT DEL
//    USUARIO (no service role), así la RLS filtra solo. La IA ve únicamente lo
//    que el usuario puede ver. No se puede engañar al modelo para revelar lo
//    que la base no le entrega.
//  - A la IA se le manda SOLO texto interno de FIBRACOR (incluye nombres de
//    clientes, obras y proveedores internos; no se expone CUIT salvo pedido).
//    Decisión del 04/12: el asistente puede ver clientes para responder por
//    nombre. La RLS del usuario sigue limitando qué filas ve.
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
    description: "Lista remitos (entregas de materiales ya hechas). Se puede filtrar por obra, por cliente (parte del nombre) y por estado de firma. Para saber lo que FALTA entregar, usá ver_entregas_pendientes en su lugar.",
    parameters: {
      type: "object",
      properties: {
        obra: { type: "string", description: "Parte del código (ej. OB-0012) o del nombre de la obra. Opcional." },
        cliente: { type: "string", description: "Parte del nombre del cliente. Opcional." },
        firma: { type: "string", description: "pendiente | firmado | todos. Coincidencia parcial. Por defecto todos." },
        limite: { type: "number", description: "Cuántos traer (máx 20). Por defecto 10." },
      },
    },
  },
  {
    name: "ver_presupuestos",
    description: "Lista presupuestos/cotizaciones (estados: Pendiente, Confirmado). Filtros por estado, por obra y por cliente (todos por coincidencia parcial).",
    parameters: {
      type: "object",
      properties: {
        estado: { type: "string", description: "Estado o parte de él (ej. confirmado, pendiente). Opcional." },
        obra: { type: "string", description: "Parte del código o nombre de la obra. Opcional." },
        cliente: { type: "string", description: "Parte del nombre del cliente. Opcional." },
        limite: { type: "number", description: "Cuántos traer (máx 20). Por defecto 10." },
      },
    },
  },
  {
    name: "ver_obras",
    description: "Lista obras/proyectos, incluyendo el cliente de cada una. Filtros por estado (coincidencia parcial) y por obra (parte del código O del nombre).",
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
  {
    name: "buscar_cliente",
    description: "Busca clientes de FIBRACOR por nombre (coincidencia parcial, tolera espacios: 'cablecity' encuentra 'CABLE CITY') y lista sus obras. Útil para ubicar a qué cliente pertenece una obra o para responder preguntas sobre un cliente por su nombre.",
    parameters: {
      type: "object",
      properties: {
        texto: { type: "string", description: "Parte del nombre del cliente (ej. 'Cablecity', 'Holcim')." },
      },
      required: ["texto"],
    },
  },
  {
    name: "ver_entregas_pendientes",
    description: "Responde 'qué falta entregar/remitir' a un cliente o en una obra. Lista los materiales de presupuestos CONFIRMADOS que todavía no se remitieron (quedaron pendientes de entrega). No incluye mano de obra.",
    parameters: {
      type: "object",
      properties: {
        cliente: { type: "string", description: "Parte del nombre del cliente (ej. 'Cablecity'). Opcional si se da obra." },
        obra: { type: "string", description: "Parte del código o nombre de la obra. Opcional si se da cliente." },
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

// Resuelve clientes por nombre o código (parcial y TOLERANTE A ESPACIOS).
// "cablecity" debe encontrar "CABLE CITY": se arma un patrón que intercala
// comodines entre cada palabra, y además se prueba el texto tal cual.
async function resolverClientes(userClient: any, texto: string) {
  const t = texto.trim();
  if (!t) return [];
  // Patrón "palabra1%palabra2%..." para tolerar espacios faltantes o de más.
  const palabras = t.split(/\s+/).filter(Boolean);
  const patronPalabras = `%${palabras.join("%")}%`;
  // Caso "cablecity" (sin espacios) contra "cable city": insertar comodín entre letras
  // es demasiado laxo; en su lugar probamos el texto crudo y el de palabras.
  const { data } = await userClient
    .from("clientes")
    .select("id, cliente_id, nombre")
    .or(`nombre.ilike.%${t}%,nombre.ilike.${patronPalabras},cliente_id.ilike.%${t}%`)
    .limit(20);
  let res = (data as any[]) ?? [];
  // Fallback: si no hubo match y el texto no tiene espacios, comparar ignorando
  // espacios del lado de la base (trae candidatos y filtra en memoria).
  if (res.length === 0 && !/\s/.test(t)) {
    const { data: todos } = await userClient
      .from("clientes").select("id, cliente_id, nombre").limit(500);
    const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
    const objetivo = norm(t);
    res = ((todos as any[]) ?? []).filter((c: any) => norm(c.nombre ?? "").includes(objetivo));
  }
  return res;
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
    const cliente = String(args.cliente ?? "").trim();
    const firma = String(args.firma ?? "todos").trim().toLowerCase();
    const limite = Math.min(Number(args.limite ?? 10) || 10, 20);
    let q = userClient
      .from("remitos")
      .select("remito_id, fecha, firma_estado, facturacion_estado, recibido_por, observaciones, obra:obras(obra_id, nombre_obra), cliente:clientes(nombre)")
      .order("fecha", { ascending: false })
      .limit(limite);
    if (obra) {
      const obras = await resolverObras(userClient, obra);
      if (obras.length === 0) return { remitos: [], nota: `No encontré obras que coincidan con "${obra}".` };
      q = q.in("obra_id", obras.map((o: any) => o.id));
    }
    if (cliente) {
      const clientes = await resolverClientes(userClient, cliente);
      if (clientes.length === 0) return { remitos: [], nota: `No encontré clientes que coincidan con "${cliente}".` };
      q = q.in("cliente_id", clientes.map((c: any) => c.id));
    }
    if (firma && firma !== "todos") q = q.ilike("firma_estado", `%${firma}%`);
    const { data, error } = await q;
    if (error) return { error: error.message };
    return { remitos: data ?? [] };
  }

  if (nombre === "ver_presupuestos") {
    const estado = String(args.estado ?? "todos").trim().toLowerCase();
    const obra = String(args.obra ?? "").trim();
    const cliente = String(args.cliente ?? "").trim();
    const limite = Math.min(Number(args.limite ?? 10) || 10, 20);
    let q = userClient
      .from("presupuestos")
      .select("presupuesto_id, fecha, estado, moneda, validez_dias, observaciones, obra:obras(obra_id, nombre_obra), cliente:clientes(nombre)")
      .order("fecha", { ascending: false })
      .limit(limite);
    if (estado && estado !== "todos") q = q.ilike("estado", `%${estado}%`);
    if (obra) {
      const obras = await resolverObras(userClient, obra);
      if (obras.length === 0) return { presupuestos: [], nota: `No encontré obras que coincidan con "${obra}".` };
      q = q.in("obra_id", obras.map((o: any) => o.id));
    }
    if (cliente) {
      const clientes = await resolverClientes(userClient, cliente);
      if (clientes.length === 0) return { presupuestos: [], nota: `No encontré clientes que coincidan con "${cliente}".` };
      q = q.in("cliente_id", clientes.map((c: any) => c.id));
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
      .select("obra_id, nombre_obra, sitio, estado, fecha_inicio_est, fecha_fin_est, fecha_inicio_real, fecha_fin_real, observaciones, cliente:clientes(nombre)")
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

  if (nombre === "buscar_cliente") {
    const texto = String(args.texto ?? "").trim();
    if (!texto) return { error: "Indicá parte del nombre del cliente." };
    const clientes = await resolverClientes(userClient, texto);
    if (clientes.length === 0) return { clientes: [], nota: `No encontré clientes que coincidan con "${texto}".` };
    // Para cada cliente, traer sus obras (código + nombre + estado).
    const resultado = [];
    for (const c of clientes.slice(0, 8)) {
      const { data: obras } = await userClient
        .from("obras")
        .select("obra_id, nombre_obra, estado")
        .eq("cliente_id", c.id)
        .order("fecha_inicio_est", { ascending: false, nullsFirst: false })
        .limit(15);
      resultado.push({
        cliente_id: c.cliente_id, nombre: c.nombre, obras: obras ?? [],
      });
    }
    return { clientes: resultado };
  }

  if (nombre === "ver_entregas_pendientes") {
    const cliente = String(args.cliente ?? "").trim();
    const obra = String(args.obra ?? "").trim();
    if (!cliente && !obra) return { error: "Indicá un cliente o una obra." };

    // Resolver el/los presupuestos CONFIRMADOS en juego.
    let presQ = userClient
      .from("presupuestos")
      .select("id, presupuesto_id, cliente_id, obra_id, estado, cliente:clientes(nombre), obra:obras(obra_id, nombre_obra)")
      .eq("estado", "Confirmado");

    if (cliente) {
      const clientes = await resolverClientes(userClient, cliente);
      if (clientes.length === 0) return { entregas: [], nota: `No encontré clientes que coincidan con "${cliente}".` };
      if (clientes.length > 1) {
        return {
          ambiguo: true,
          mensaje: `Hay varios clientes que coinciden con "${cliente}". Especificá cuál.`,
          opciones: clientes.map((c: any) => ({ cliente_id: c.cliente_id, nombre: c.nombre })),
        };
      }
      presQ = presQ.eq("cliente_id", clientes[0].id);
    }
    if (obra) {
      const obras = await resolverObras(userClient, obra);
      if (obras.length === 0) return { entregas: [], nota: `No encontré obras que coincidan con "${obra}".` };
      presQ = presQ.in("obra_id", obras.map((o: any) => o.id));
    }

    const { data: presupuestos, error: ePres } = await presQ.limit(30);
    if (ePres) return { error: ePres.message };
    if (!presupuestos || presupuestos.length === 0) {
      return { entregas: [], nota: "No hay presupuestos confirmados que coincidan." };
    }

    // Traer los ítems pendientes de remitir (materiales, no mano de obra).
    const presIds = (presupuestos as any[]).map((p: any) => p.id);
    const { data: items, error: eItems } = await userClient
      .from("presupuesto_items")
      .select("presupuesto_id, descripcion, unidad, cantidad, remitido, es_mano_obra")
      .in("presupuesto_id", presIds)
      .eq("remitido", false)
      .eq("es_mano_obra", false);
    if (eItems) return { error: eItems.message };

    // Armar la respuesta agrupada por presupuesto/obra.
    const porPres = new Map<string, any>();
    for (const p of presupuestos as any[]) {
      porPres.set(p.id, {
        presupuesto_id: p.presupuesto_id,
        cliente: p.cliente?.nombre ?? null,
        obra: p.obra ? `${p.obra.obra_id} — ${p.obra.nombre_obra ?? ""}`.trim() : null,
        faltan_entregar: [] as any[],
      });
    }
    for (const it of (items as any[]) ?? []) {
      const g = porPres.get(it.presupuesto_id);
      if (g) g.faltan_entregar.push({ descripcion: it.descripcion, cantidad: it.cantidad, unidad: it.unidad });
    }
    const entregas = [...porPres.values()].filter((g: any) => g.faltan_entregar.length > 0);
    return {
      entregas,
      nota: entregas.length === 0 ? "No hay materiales pendientes de entrega (todo remitido)." : undefined,
    };
  }

  return { error: `Herramienta desconocida: ${nombre}` };
}

const SYSTEM_PROMPT = `Sos el asistente interno del CRM de FIBRACOR S.A.S. (telecomunicaciones y cableado
estructurado, Córdoba, Argentina). Ayudás a Dirección y Operaciones a consultar sus datos.

CÓMO FUNCIONA EL NEGOCIO (modelo de datos):
- CLIENTE: la empresa a la que FIBRACOR le presta servicio (ej. Cablecity, Holcim). Tiene obras.
- OBRA: un proyecto/trabajo para un cliente. Tiene un código (ej. OB-0012) y pertenece a un cliente.
- PRESUPUESTO (cotización): lo que se le cotiza a un cliente para una obra. Cuando está "Confirmado",
  es trabajo que se va a ejecutar. Sus ítems pueden ser materiales o mano de obra.
- REMITO: el comprobante de ENTREGA de materiales al cliente/obra. "Entregar", "remitir" y "despachar"
  son lo mismo. Un remito se firma cuando el cliente lo recibe.
- "QUÉ FALTA ENTREGAR / REMITIR a un cliente u obra": son los materiales de presupuestos confirmados
  que todavía no se remitieron. Para eso usá la herramienta ver_entregas_pendientes.
- ORDEN DE COMPRA (OC): lo que FIBRACOR le COMPRA a un PROVEEDOR (no al cliente). "Recibir" una OC es
  cuando llega la mercadería del proveedor.
- STOCK/INVENTARIO: materiales que FIBRACOR tiene. PENDIENTES: pedidos urgentes internos.
- REPORTE: parte de obra que carga un técnico (actuación técnica o avance).

VOCABULARIO: "entregar/remitir/despachar" = remito. "comprar/pedir a proveedor" = orden de compra.
"facturar" = estado de facturación del remito. Si el usuario nombra un cliente, usá buscar_cliente
o las herramientas que aceptan 'cliente'.

REGLAS:
- Respondé en español rioplatense, claro y breve. Cuando listes cosas, usá viñetas.
- Usá SIEMPRE las herramientas para traer datos reales; nunca inventes cantidades, nombres ni cifras.
- No hace falta el dato exacto: los filtros aceptan coincidencias parciales (parte del nombre del
  cliente, del código o nombre de la obra, del estado, del proveedor). Elegí el filtro que mejor
  represente lo que pide el usuario, y encadená herramientas si hace falta (ej. buscar_cliente para
  ubicar sus obras y después ver sus remitos o entregas pendientes).
- Si una herramienta devuelve "ambiguo" con opciones, mostrásela al usuario y pedile que elija.
- Si una herramienta no devuelve resultados, decilo con naturalidad; no inventes.
- Podés nombrar clientes, obras y proveedores internos (es uso interno de FIBRACOR).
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
