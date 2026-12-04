// Edge Function: sync-masnet
// Sincroniza el catálogo de MASNET (lista de precios + stock) a la tabla
// productos_proveedor. Pensada para correr programada (cron) o a pedido.
//
// Seguridad:
//  - Credenciales de MASNET como secretos: MASNET_USER_ID (ej. api-13096) y
//    MASNET_TOKEN (clave privada que llega por mail). Nunca en el navegador.
//  - Escribe con SERVICE_ROLE (saltea RLS) porque es un proceso de servidor.
//  - Protegida por un secreto propio (SYNC_SECRET) para que no la dispare
//    cualquiera: hay que mandar el header x-sync-secret con ese valor, o un JWT
//    de usuario con área Direccion/Operaciones.
//
// Mapeo según la documentación oficial de la API v1 de MASNET (campos confirmados).
// Pendiente del lado de MASNET: habilitar el acceso a la API (devolvía 403
// Forbidden con credenciales válidas). Cuando esté habilitado, funciona sin cambios.

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const MASNET_USER_ID = Deno.env.get("MASNET_USER_ID") ?? "";
const MASNET_TOKEN = Deno.env.get("MASNET_TOKEN") ?? "";
const SYNC_SECRET = Deno.env.get("SYNC_SECRET") ?? "";

const PROVEEDOR = "MASNET";
// Endpoint de productos (POST, hasta 100 por página).
const MASNET_URL = "https://masnet.com.ar/api/v1/productos";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sync-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

// Mapea un producto crudo de MASNET a nuestra tabla, según la documentación
// oficial de la API v1 (campos confirmados):
//   id, codigo_alfa, codigo_producto (SKU), nombre, categoria, sub_categoria,
//   marca, precio (costo, con impuesto interno), iva, moneda (1=ARS, 2=USD),
//   nivel_stock (bajo/alto), stock_total, stock_deposito_cliente, stock_deposito_cd,
//   ean, link, creado, actualizado, etc.
// Para FIBRACOR el precio relevante es `precio` (costo del proveedor).
function mapearProducto(p: any) {
  const num = (v: any) => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(String(v).replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  // moneda: 1 = Pesos (ARS), 2 = Dólares (USD).
  const moneda = String(p.moneda) === "2" ? "USD" : "ARS";
  // Stock: preferimos stock_total; si no hay, usamos el nivel (bajo/alto) como texto.
  const stockNum = num(p.stock_total);
  return {
    proveedor: PROVEEDOR,
    // Código del proveedor: usamos su id único (fallback a codigo_producto/codigo_alfa).
    codigo_prov: String(p.id ?? p.codigo_producto ?? p.codigo_alfa ?? "").trim(),
    descripcion: String(p.nombre ?? "").trim(),
    marca: p.marca ?? null,
    categoria: [p.categoria, p.sub_categoria].filter(Boolean).join(" / ") || null,
    precio: num(p.precio), // precio de COSTO del proveedor (incluye impuesto interno)
    moneda,
    stock_prov: stockNum,
    // Guardamos campos útiles extra (incluye nivel_stock, SKU, EAN, link, depósitos, PVP).
    extra: {
      codigo_alfa: p.codigo_alfa ?? null,
      codigo_producto: p.codigo_producto ?? null, // SKU fabricante
      sub_categoria: p.sub_categoria ?? null,
      iva: p.iva ?? null,
      nivel_stock: p.nivel_stock ?? null, // bajo / alto (cuando no hay número)
      stock_deposito_cliente: p.stock_deposito_cliente ?? null,
      stock_deposito_cd: p.stock_deposito_cd ?? null,
      pvp_ars: p.pvp_ars ?? null,
      pvp_usd: p.pvp_usd ?? null,
      ean: p.ean ?? null,
      link: p.link ?? null,
      actualizado: p.actualizado ?? null,
    },
    ultima_sync: new Date().toISOString(),
    activo: true,
  };
}

// Trae todas las páginas del catálogo (100 por vez).
async function traerCatalogoMasnet(): Promise<any[]> {
  const todos: any[] = [];
  let offset = 0;
  const limit = 100;
  // Tope de seguridad para no colgarse si algo sale mal (máx 200 páginas = 20.000 items).
  for (let pagina = 0; pagina < 200; pagina++) {
    // Según la doc: limit y offset van en la QUERY; el BODY lleva solo las
    // credenciales (user_id + token). Mandar limit en el body daba 400.
    const url = `${MASNET_URL}?limit=${limit}&offset=${offset}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Accept": "application/json" },
      body: JSON.stringify({ user_id: MASNET_USER_ID, token: MASNET_TOKEN }),
    });
    const texto = await resp.text();
    let data: any = null;
    try { data = JSON.parse(texto); } catch { /* no json */ }

    // MASNET responde 200 con un cuerpo { code, message } ante errores lógicos
    // (403 Forbidden, 401 Unauthorised, 429, etc.). Los detectamos acá.
    if (data && data.code && data.message && !Array.isArray(data)) {
      throw new Error(`MASNET: ${data.code} ${data.message}. ` +
        `Si es 403, el acceso a la API puede no estar habilitado todavía del lado de MASNET.`);
    }
    if (!resp.ok) {
      throw new Error(`MASNET respondió ${resp.status}: ${texto.slice(0, 200)}`);
    }

    const lista: any[] = Array.isArray(data) ? data
      : data?.productos ?? data?.items ?? data?.data ?? data?.results ?? [];
    todos.push(...lista);
    if (lista.length < limit) break; // última página
    offset += limit;
  }
  return todos;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // ----- Autorización: secreto de sync O usuario Direccion/Operaciones -----
  const secretoHeader = req.headers.get("x-sync-secret") ?? "";
  let autorizado = SYNC_SECRET && secretoHeader === SYNC_SECRET;

  if (!autorizado) {
    // Alternativa: JWT de un usuario con área permitida (botón "Actualizar").
    const authHeader = req.headers.get("Authorization") ?? "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (jwt) {
      const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        global: { headers: { Authorization: authHeader } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: { user } } = await userClient.auth.getUser(jwt);
      if (user) {
        const { data: perfil } = await userClient
          .from("usuarios").select("area, activo").eq("id", user.id).single();
        if (perfil?.activo && ["Direccion", "Operaciones"].includes((perfil as any).area)) {
          autorizado = true;
        }
      }
    }
  }
  if (!autorizado) return json({ error: "No autorizado." }, 401);

  if (!MASNET_USER_ID || !MASNET_TOKEN) {
    return json({ error: "Faltan los secretos MASNET_USER_ID y/o MASNET_TOKEN." }, 500);
  }

  // Cliente admin (service role) para escribir el catálogo.
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Abrir registro de sync.
  const { data: logRow } = await admin.from("sync_proveedor_log")
    .insert({ proveedor: PROVEEDOR, inicio: new Date().toISOString() })
    .select("id").single();
  const logId = (logRow as any)?.id;

  try {
    const crudos = await traerCatalogoMasnet();
    const mapeados = crudos
      .map(mapearProducto)
      .filter((p) => p.codigo_prov && p.descripcion);

    if (mapeados.length === 0) {
      throw new Error("La API no devolvió productos (revisar credenciales o el mapeo de campos).");
    }

    // ----- Alerta de precio: detectar cambios antes de sobrescribir -----
    // Traemos los precios actuales para comparar y contar cuántos cambiaron.
    const { data: previos } = await admin
      .from("productos_proveedor")
      .select("codigo_prov, precio")
      .eq("proveedor", PROVEEDOR);
    const precioPrevio = new Map<string, number | null>(
      ((previos as any[]) ?? []).map((r) => [r.codigo_prov, r.precio]),
    );

    // Upsert por (proveedor, codigo_prov).
    const { error: errUpsert } = await admin
      .from("productos_proveedor")
      .upsert(mapeados, { onConflict: "proveedor,codigo_prov" });
    if (errUpsert) throw errUpsert;

    const nuevos = mapeados.filter((p) => !precioPrevio.has(p.codigo_prov)).length;
    const cambioPrecio = mapeados.filter((p) =>
      precioPrevio.has(p.codigo_prov) && precioPrevio.get(p.codigo_prov) !== p.precio
    ).length;

    // Cerrar log.
    if (logId) {
      await admin.from("sync_proveedor_log").update({
        fin: new Date().toISOString(), ok: true,
        total_items: mapeados.length, nuevos, actualizados: cambioPrecio,
        mensaje: `OK. ${mapeados.length} productos, ${nuevos} nuevos, ${cambioPrecio} con cambio de precio.`,
      }).eq("id", logId);
    }

    return json({
      ok: true, proveedor: PROVEEDOR, total: mapeados.length,
      nuevos, con_cambio_precio: cambioPrecio,
    });
  } catch (e: any) {
    if (logId) {
      await admin.from("sync_proveedor_log").update({
        fin: new Date().toISOString(), ok: false, mensaje: String(e.message ?? e).slice(0, 500),
      }).eq("id", logId);
    }
    console.error("sync-masnet error:", e);
    return json({ error: String(e.message ?? e) }, 502);
  }
});
