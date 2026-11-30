import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import type { Servicio } from "@/types/database";

const KEY = "servicios";

/** Lista de servicios. Por defecto solo activos. */
export function useServicios(soloActivos = true) {
  return useQuery({
    queryKey: [KEY, "lista", soloActivos],
    queryFn: async (): Promise<Servicio[]> => {
      let q = supabase.from("servicios").select("*").order("nombre");
      if (soloActivos) q = q.eq("activo", true);
      const { data, error } = await q;
      if (error) throw error;
      return (data ?? []) as Servicio[];
    },
  });
}

export type ServicioInput = {
  nombre: string;
  descripcion?: string | null;
  unidad?: string;
  precio_sugerido?: number;
  activo?: boolean;
};

export function useGuardarServicio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { id?: string; datos: ServicioInput }) => {
      if (args.id) {
        const { error } = await supabase.from("servicios").update(args.datos as any).eq("id", args.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("servicios").insert(args.datos as any);
        if (error) throw error;
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

/** Activa/desactiva un servicio (no se borra, para no perder historial). */
export function useToggleServicio() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (args: { id: string; activo: boolean }) => {
      const { error } = await supabase.from("servicios").update({ activo: args.activo } as any).eq("id", args.id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: [KEY] }),
  });
}
