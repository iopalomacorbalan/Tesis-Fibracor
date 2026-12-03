import { useMutation } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";

export type MensajeChat = {
  rol: "user" | "model";
  texto: string;
};

/** Envía una pregunta al asistente IA (Edge Function asistente-ia) con el historial reciente. */
export function usePreguntarAsistente() {
  return useMutation({
    mutationFn: async (args: { pregunta: string; historial: MensajeChat[] }): Promise<string> => {
      const { data, error } = await supabase.functions.invoke("asistente-ia", {
        body: { pregunta: args.pregunta, historial: args.historial },
      });
      if (error) {
        // El cuerpo de error de la función trae { error: "..." }
        let msg = error.message;
        try {
          const ctx = (error as any).context;
          if (ctx && typeof ctx.json === "function") {
            const body = await ctx.json();
            if (body?.error) msg = body.error;
          }
        } catch { /* se queda con el mensaje genérico */ }
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);
      return String(data?.respuesta ?? "Sin respuesta.");
    },
  });
}
