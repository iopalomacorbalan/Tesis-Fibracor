import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

const KEY = "productos_proveedor";

export type ProductoProveedor = {
  id: string;
  proveedor: string;
  codigo_prov: string;
  descripcion: string;
  marca: string | null;
  categoria: string | null;
  precio: number | null;
  moneda: string | null;
  stock_prov: number | null;
  ultima_sync: string | null;
  activo: boolean;
};

export type SyncLog = {
  id: string;
  proveedor: string;
  inicio: string;
  fin: string | null;
  ok: boolean | null;
  total_items: number | null;
  nuevos: number | null;
  actualizados: number | null;
  mensaje: string | null;
};

/** Busca productos del catálogo del proveedor (ej. MASNET). */
export function useProductosProveedor(busqueda: string, proveedor = "MASNET") {
  return useQuery({
    queryKey: [KEY, proveedor, busqueda],
    queryFn: async (): Promise<ProductoProveedor[]> => {
      let q = supabase
        .from("productos_proveedor")
        .select("*")
        .eq("proveedor", proveedor)
        .eq("activo", true)
        .order("descripcion")
        .limit(50);
      const t = busqueda.trim();
      if (t) q = q.or(`descripcion.ilike.%${t}%,codigo_prov.ilike.%${t}%,marca.ilike.%${t}%`);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as ProductoProveedor[];
    },
    enabled: busqueda.trim().length >= 2,
  });
}

/** Última sincronización del proveedor (para mostrar "actualizado hace…"). */
export function useUltimaSync(proveedor = "MASNET") {
  return useQuery({
    queryKey: [KEY, "sync", proveedor],
    queryFn: async (): Promise<SyncLog | null> => {
      const { data, error } = await supabase
        .from("sync_proveedor_log")
        .select("*")
        .eq("proveedor", proveedor)
        .order("inicio", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return (data as SyncLog) ?? null;
    },
  });
}

/** Cuántos productos hay cargados del proveedor. */
export function useConteoProveedor(proveedor = "MASNET") {
  return useQuery({
    queryKey: [KEY, "conteo", proveedor],
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from("productos_proveedor")
        .select("id", { count: "exact", head: true })
        .eq("proveedor", proveedor)
        .eq("activo", true);
      if (error) throw error;
      return count ?? 0;
    },
  });
}

/** Dispara la sincronización (Edge Function sync-masnet) con el JWT del usuario. */
export function useSincronizarProveedor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<{ total: number; nuevos: number; con_cambio_precio: number }> => {
      const { data, error } = await supabase.functions.invoke("sync-masnet", { body: {} });
      if (error) {
        let msg = error.message;
        try {
          const ctx = (error as any).context;
          if (ctx && typeof ctx.json === "function") {
            const body = await ctx.json();
            if (body?.error) msg = body.error;
          }
        } catch { /* mensaje genérico */ }
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [KEY] });
    },
  });
}
