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
// ⚠️ IMPORTANTE: los NOMBRES DE CAMPOS de la respuesta de MASNET (precio, stock,
//    código, etc.) están asumidos en mapearProducto(). Cuando tengamos el token
//    y veamos una respuesta real, SOLO hay que ajustar esa función.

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

// ⚠️ AJUSTAR cuando veamos la respuesta real de MASNET.
// Recibe un producto crudo de la API y lo mapea a nuestra tabla.
// Los nombres de abajo (codigo, descripcion, precio, stock, marca, categoria)
// son los MÁS PROBABLES, pero hay que confirmarlos con una respuesta real.
function mapearProducto(p: any) {
  const num = (v: any) => {
    const n = Number(String(v ?? "").replace(/[^\d.-]/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  return {
    proveedor: PROVEEDOR,
    codigo_prov: String(p.codigo ?? p.sku ?? p.id ?? "").trim(),
    descripcion: String(p.descripcion ?? p.nombre ?? p.titulo ?? "").trim(),
    marca: p.marca ?? p.brand ?? null,
    categoria: p.categoria ?? p.rubro ?? null,
    precio: num(p.precio ?? p.precio_lista ?? p.price),
    moneda: (p.moneda ?? p.currency ?? "ARS").toString().toUpperCase().includes("USD") ? "USD" : "ARS",
    stock_prov: num(p.stock ?? p.stock_disponible ?? p.cantidad),
    extra: p, // guardamos el crudo por si falta algún campo
    ultima_sync: new Date().toISOString(),
    activo: true,
  };
}

// Trae todas las páginas del catálogo (100 por vez).
async function traerCatalogoMasnet(): Promise<any[]> {
  const todos: any[] = [];
  let offset = 0;
  const limit = 100;
  // Tope de seguridad para no colgarse si algo sale mal (máx 100 páginas = 10.000 items).
  for (let pagina = 0; pagina < 100; pagina++) {
    const url = `${MASNET_URL}?limit=${limit}&offset=${offset}`;
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // ⚠️ AJUSTAR: la forma de pasar user_id + token puede variar. Según la doc,
      //    el token reemplaza %token% y el user es api-XXXXX. Lo mandamos en el
      //    body y también como query, para cubrir ambas variantes.
      body: JSON.stringify({ user_id: MASNET_USER_ID, token: MASNET_TOKEN, limit, offset }),
    });
    if (!resp.ok) {
      const detalle = (await resp.text()).slice(0, 300);
      throw new Error(`MASNET respondió ${resp.status}: ${detalle}`);
    }
    const data = await resp.json();
    // ⚠️ AJUSTAR: la lista puede venir en data, data.productos, data.items, etc.
    const lista: any[] = Array.isArray(data) ? data
      : data.productos ?? data.items ?? data.data ?? [];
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
