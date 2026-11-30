import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { RemitoConRelaciones } from "@/types/database";

/**
 * Documentos asociados a un cliente:
 *  - Obras del cliente
 *  - Remitos (con estado de firma)
 *  - Reportes de las obras del cliente
 */
export function useClienteDocs(clienteId: string | null) {
  // --- Obras del cliente ---
  const obras = useQuery({
    queryKey: ["cliente-docs", "obras", clienteId],
    enabled: !!clienteId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("obras")
        .select("id, obra_id, nombre_obra, sitio, estado, fecha_inicio_est, fecha_fin_est")
        .eq("cliente_id", clienteId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  // --- Remitos del cliente (directos + los de sus obras) ---
  const remitos = useQuery({
    queryKey: ["cliente-docs", "remitos", clienteId],
    enabled: !!clienteId,
    queryFn: async (): Promise<RemitoConRelaciones[]> => {
      // ids de las obras del cliente
      const { data: obrasCli } = await supabase
        .from("obras")
        .select("id")
        .eq("cliente_id", clienteId);
      const obraIds = (obrasCli ?? []).map((o: any) => o.id);

      // remitos: cliente_id directo OR obra pertenece al cliente
      const filtros = [`cliente_id.eq.${clienteId}`];
      if (obraIds.length > 0) filtros.push(`obra_id.in.(${obraIds.join(",")})`);

      const { data, error } = await supabase
        .from("remitos")
        .select(`
          *,
          obra:obras(id, obra_id, nombre_obra, sitio),
          cliente_directo:clientes!remitos_cliente_id_fkey(*)
        `)
        .or(filtros.join(","))
        .order("fecha", { ascending: false });
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  // --- Reportes de las obras del cliente ---
  const reportes = useQuery({
    queryKey: ["cliente-docs", "reportes", clienteId],
    enabled: !!clienteId,
    queryFn: async () => {
      const { data: obrasCli } = await supabase
        .from("obras")
        .select("id")
        .eq("cliente_id", clienteId);
      const obraIds = (obrasCli ?? []).map((o: any) => o.id);
      if (obraIds.length === 0) return [];

      const { data, error } = await supabase
        .from("reportes")
        .select(`
          id, reporte_id, fecha, descripcion,
          obra:obras(id, obra_id, nombre_obra),
          tecnico:usuarios!reportes_tecnico_id_fkey(id, nombre)
        `)
        .in("obra_id", obraIds)
        .order("fecha", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  return { obras, remitos, reportes };
}
