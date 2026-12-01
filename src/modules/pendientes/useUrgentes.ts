import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type {
  Pendiente, PendienteConRelaciones, TipoPedidoPendiente, PrioridadPendiente,
} from "@/types/database";

// Pendientes/urgentes con responsable (tabla `pendientes`), distinto del tablero
// operativo del CRM (ver usePendientes.ts). Key propia para no invalidar aquél.
const KEY = "urgentes";

/** Lista de pendientes. La RLS ya filtra: Dirección/Operaciones ven todos; el resto los propios. */
export function useUrgentes(soloAbiertos = false) {
  return useQuery({
    queryKey: [KEY, { soloAbiertos }],
    queryFn: async (): Promise<PendienteConRelaciones[]> => {
      let q = supabase
        .from("pendientes")
        .select(`
          *,
          obra:obras(id, obra_id, nombre_obra, sitio),
          responsable:usuarios!pendientes_responsable_id_fkey(id, nombre, email, area),
          creador:usuarios!pendientes_creado_por_fkey(id, nombre, email, area)
        `);
      if (soloAbiertos) q = q.eq("estado", "abierto");
      const { data, error } = await q
        .order("vence_el", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as PendienteConRelaciones[];
    },
  });
}

/** Cantidad de pendientes urgentes abiertos (para el badge del dashboard). */
export function useUrgentesCount() {
  return useQuery({
    queryKey: [KEY, "count-urgentes"],
    queryFn: async (): Promise<number> => {
      const { count, error } = await supabase
        .from("pendientes")
        .select("id", { count: "exact", head: true })
        .eq("estado", "abierto")
        .eq("prioridad", "urgente");
      if (error) throw error;
      return count ?? 0;
    },
  });
}

export type UrgenteInput = {
  reporte_id?: string | null;
  obra_id?: string | null;
  tipo_pedido: TipoPedidoPendiente;
  descripcion: string;
  responsable_id?: string | null;
  prioridad?: PrioridadPendiente;
  vence_el?: string | null;
};

export function useCrearUrgente() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: UrgenteInput) => {
      const userId = (await supabase.auth.getUser()).data.user?.id ?? null;
      const { data, error } = await supabase
        .from("pendientes")
        .insert({
          reporte_id: input.reporte_id ?? null,
          obra_id: input.obra_id ?? null,
          tipo_pedido: input.tipo_pedido,
          descripcion: input.descripcion,
          responsable_id: input.responsable_id ?? null,
          prioridad: input.prioridad ?? "urgente",
          vence_el: input.vence_el ?? null,
          creado_por: userId,
        } as any)
        .select()
        .single();
      if (error) throw error;
      return data as Pendiente;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export function useActualizarUrgente() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: string; patch: Partial<Pendiente> }) => {
      const { error } = await supabase
        .from("pendientes")
        .update({ ...patch, updated_at: new Date().toISOString() } as any)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export function useResolverUrgente() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("pendientes")
        .update({ estado: "resuelto", resuelto_at: new Date().toISOString() } as any)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

export function useEliminarUrgente() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("pendientes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}
