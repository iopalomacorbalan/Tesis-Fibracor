import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type {
  PresupuestoConRelaciones, PresupuestoItem, EstadoPresupuesto,
} from "@/types/database";

const KEY = "presupuestos";

/** Lista de presupuestos (opcionalmente filtrada por cliente).
 *  `enabled` permite evitar la carga (p. ej. con la ficha del cliente cerrada). */
export function usePresupuestos(clienteId?: string, enabled = true) {
  return useQuery({
    queryKey: [KEY, "lista", clienteId ?? "todos"],
    enabled,
    queryFn: async (): Promise<PresupuestoConRelaciones[]> => {
      let q = supabase
        .from("presupuestos")
        .select(`
          *,
          cliente:clientes(id, cliente_id, nombre, cuit),
          creador:usuarios!presupuestos_created_by_fkey(id, nombre)
        `)
        .order("created_at", { ascending: false });
      if (clienteId) q = q.eq("cliente_id", clienteId);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });
}

/** Un presupuesto con sus ítems. */
export function usePresupuesto(id: string | null) {
  return useQuery({
    queryKey: [KEY, "detalle", id],
    enabled: !!id,
    queryFn: async (): Promise<PresupuestoConRelaciones | null> => {
      const { data, error } = await supabase
        .from("presupuestos")
        .select(`
          *,
          cliente:clientes(*),
          creador:usuarios!presupuestos_created_by_fkey(id, nombre),
          items:presupuesto_items(
            *,
            item:inventario(id, item_id, descripcion, unidad, stock_disponible, precio_costo, proveedor_principal_id, marca, sku, ficha_tecnica_url)
          )
        `)
        .eq("id", id)
        .single();
      if (error) throw error;
      // ordenar ítems por 'orden'
      if (data?.items) data.items.sort((a: any, b: any) => (a.orden ?? 0) - (b.orden ?? 0));
      return data as any;
    },
  });
}

export interface PresupuestoInput {
  cliente_id: string | null;
  fecha?: string;
  validez_dias?: number;
  moneda: "ARS" | "USD";
  margen_global: number;
  mostrar_stock_pdf: boolean;
  observaciones?: string | null;
  condicion_iva: import("@/types/database").CondicionIva;
  tc_billete?: number | null;
}

export type ItemInput = Omit<
  PresupuestoItem,
  "id" | "presupuesto_id" | "created_at" | "item"
>;

/** Crea o actualiza un presupuesto con todos sus ítems (reemplaza los ítems). */
export function useGuardarPresupuesto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: {
      id?: string;
      datos: PresupuestoInput;
      items: ItemInput[];
    }) => {
      const userResp = await supabase.auth.getUser();
      const userId = userResp.data.user?.id ?? null;

      let presupuestoId = args.id;

      if (presupuestoId) {
        // actualizar cabecera
        const { error } = await supabase
          .from("presupuestos")
          .update({ ...args.datos } as any)
          .eq("id", presupuestoId);
        if (error) throw error;
        // borrar ítems viejos y recrear (más simple y seguro)
        await supabase.from("presupuesto_items").delete().eq("presupuesto_id", presupuestoId);
      } else {
        // crear cabecera (el trigger pone PRES-XXX)
        const { data, error } = await supabase
          .from("presupuestos")
          .insert({ ...args.datos, created_by: userId } as any)
          .select("id")
          .single();
        if (error) throw error;
        presupuestoId = data.id;
      }

      // insertar ítems
      if (args.items.length > 0) {
        const filas = args.items.map((it, i) => ({
          ...it,
          presupuesto_id: presupuestoId,
          orden: it.orden ?? i,
        }));
        const { error: errItems } = await supabase.from("presupuesto_items").insert(filas as any);
        if (errItems) throw errItems;
      }

      return presupuestoId!;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [KEY] });
    },
  });
}

/** Cambia solo el estado (Pendiente/Confirmado/Rechazado). */
export function useCambiarEstadoPresupuesto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { id: string; estado: EstadoPresupuesto }) => {
      const { error } = await supabase
        .from("presupuestos")
        .update({ estado: args.estado } as any)
        .eq("id", args.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export function useEliminarPresupuesto() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("presupuestos").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

/** Enlaza un remito generado al presupuesto y marca como remitidos los ítems incluidos. */
export function useVincularRemito() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { presupuestoId: string; remitoId: string; itemIds: string[] }) => {
      // Guardar el último remito en la cabecera (referencia).
      const { error } = await supabase
        .from("presupuestos")
        .update({ remito_id: args.remitoId } as any)
        .eq("id", args.presupuestoId);
      if (error) throw error;

      // Marcar los ítems como remitidos. Pedimos .select() para saber cuántas
      // filas se actualizaron: si RLS u otra causa impide el update, devuelve
      // 0 filas sin error, y así lo detectamos en vez de fallar en silencio.
      if (args.itemIds.length > 0) {
        const { data: updated, error: e2 } = await supabase
          .from("presupuesto_items")
          .update({ remitido: true } as any)
          .in("id", args.itemIds)
          .select("id");
        if (e2) throw e2;
        if (!updated || updated.length < args.itemIds.length) {
          throw new Error(
            "El remito se generó, pero no se pudieron marcar todos los ítems como remitidos " +
            `(${updated?.length ?? 0}/${args.itemIds.length}). Avisá para revisar permisos.`
          );
        }
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

/** Enlaza una obra creada al presupuesto. */
export function useVincularObra() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { presupuestoId: string; obraId: string }) => {
      const { error } = await supabase
        .from("presupuestos")
        .update({ obra_id: args.obraId } as any)
        .eq("id", args.presupuestoId);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

/** Búsqueda de ítems de inventario para agregar al presupuesto. */
export function useBuscarInventario(busqueda: string) {
  return useQuery({
    queryKey: ["inventario-buscar", busqueda],
    enabled: busqueda.trim().length >= 2,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("inventario")
        .select("id, item_id, descripcion, unidad, stock_disponible, precio_costo, moneda_costo, marca, sku, ficha_tecnica_url")
        .eq("activo", true)
        .or(`descripcion.ilike.%${busqueda}%,item_id.ilike.%${busqueda}%,codigo_barras.ilike.%${busqueda}%,sku.ilike.%${busqueda}%,marca.ilike.%${busqueda}%`)
        .order("descripcion")
        .limit(20);
      if (error) throw error;
      return data ?? [];
    },
  });
}
