import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { CompraConRelaciones } from "@/types/database";

/**
 * Documentos asociados a un proveedor:
 *  - Órdenes de Compra (con estado, ítems, obra)
 *  - Mercadería ingresada al stock desde ese proveedor (movimientos Ingreso_compra
 *    vinculados a sus OCs)
 */
export function useProveedorDocs(proveedorId: string | null) {
  // --- Órdenes de compra del proveedor ---
  const ocs = useQuery({
    queryKey: ["proveedor-docs", "ocs", proveedorId],
    enabled: !!proveedorId,
    queryFn: async (): Promise<CompraConRelaciones[]> => {
      const { data, error } = await supabase
        .from("compras")
        .select(`
          *,
          obra:obras(id, obra_id, nombre_obra),
          proveedor:proveedores(*),
          items:compra_items(
            id, descripcion, cantidad_solicitada, cantidad_recibida,
            precio_unitario, item_id
          )
        `)
        .eq("proveedor_id", proveedorId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  // --- Mercadería ingresada: movimientos Ingreso_compra de las OCs de este proveedor ---
  const ingresos = useQuery({
    queryKey: ["proveedor-docs", "ingresos", proveedorId],
    enabled: !!proveedorId,
    queryFn: async () => {
      // 1) ids de las compras del proveedor
      const { data: compras } = await supabase
        .from("compras")
        .select("id, compra_id")
        .eq("proveedor_id", proveedorId);
      const compraIds = (compras ?? []).map((c: any) => c.id);
      if (compraIds.length === 0) return [];

      // mapa id -> código legible de la OC
      const codigoPorCompra = new Map(
        (compras ?? []).map((c: any) => [c.id, c.compra_id])
      );

      // 2) movimientos de ingreso vinculados a esas compras
      const { data, error } = await supabase
        .from("movimientos")
        .select(`
          id, mov_id, cantidad, fecha, compra_id, observaciones,
          item:inventario(id, item_id, descripcion, unidad)
        `)
        .in("compra_id", compraIds)
        .eq("tipo", "Ingreso_compra")
        .order("fecha", { ascending: false });
      if (error) throw error;

      return (data ?? []).map((m: any) => ({
        ...m,
        oc_codigo: codigoPorCompra.get(m.compra_id) ?? null,
      }));
    },
  });

  return { ocs, ingresos };
}
