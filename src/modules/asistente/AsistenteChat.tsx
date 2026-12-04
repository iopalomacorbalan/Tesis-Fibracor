import { useState, useRef, useEffect } from "react";
import { Bot, Send, X, Loader2, Sparkles } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { usePreguntarAsistente, type MensajeChat } from "./useAsistente";

const SUGERENCIAS = [
  "¿Qué pendientes urgentes hay?",
  "¿Cuánto stock de UTP Cat6 tengo?",
  "Últimos reportes de avance",
];

/** Botón flotante + panel de chat del asistente IA. Solo para Dirección/Operaciones. */
export function AsistenteChat() {
  const { profile } = useAuth();
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [mensajes, setMensajes] = useState<MensajeChat[]>([]);
  const preguntar = usePreguntarAsistente();
  const finRef = useRef<HTMLDivElement>(null);

  const area = profile?.area;
  const habilitado = area === "Direccion" || area === "Operaciones";

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [mensajes, preguntar.isPending]);

  if (!habilitado) return null;

  const enviar = async (preguntaTexto?: string) => {
    const q = (preguntaTexto ?? texto).trim();
    if (!q || preguntar.isPending) return;
    setTexto("");
    const historial = mensajes.slice(-10);
    setMensajes((m) => [...m, { rol: "user", texto: q }]);
    try {
      const respuesta = await preguntar.mutateAsync({ pregunta: q, historial });
      setMensajes((m) => [...m, { rol: "model", texto: respuesta }]);
    } catch (e: any) {
      setMensajes((m) => [...m, { rol: "model", texto: "⚠️ " + (e.message ?? "Error al consultar.") }]);
    }
  };

  return (
    <>
      {/* Botón flotante */}
      {!abierto && (
        <button
          type="button"
          onClick={() => setAbierto(true)}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full bg-primary text-primary-foreground shadow-lg px-4 py-3 hover:brightness-110 transition"
          aria-label="Abrir asistente"
        >
          <Sparkles className="h-5 w-5" />
          <span className="text-sm font-semibold hidden sm:inline">Asistente</span>
        </button>
      )}

      {/* Panel */}
      {abierto && (
        <div className="fixed bottom-0 right-0 sm:bottom-5 sm:right-5 z-50 w-full sm:w-[400px] h-[85vh] sm:h-[600px] max-h-[100vh] bg-background border border-border sm:rounded-xl shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 px-4 py-3 border-b bg-primary text-primary-foreground">
            <div className="flex items-center gap-2">
              <Bot className="h-5 w-5" />
              <div className="leading-tight">
                <div className="font-semibold text-sm">Asistente FIBRACOR</div>
                <div className="text-[11px] opacity-80">Consultas internas · solo lectura</div>
              </div>
            </div>
            <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" className="p-1 rounded hover:bg-white/15">
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Mensajes */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {mensajes.length === 0 && (
              <div className="text-sm text-muted-foreground space-y-3">
                <p>Preguntame sobre stock, pendientes o reportes. Por ejemplo:</p>
                <div className="flex flex-col gap-2">
                  {SUGERENCIAS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => enviar(s)}
                      className="text-left text-sm rounded-lg border border-input px-3 py-2 hover:border-primary/50 hover:bg-muted/40 transition"
                    >
                      {s}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] italic">Por ahora solo consulto datos; todavía no puedo crear ni modificar nada.</p>
              </div>
            )}

            {mensajes.map((m, i) => (
              <div key={i} className={`flex ${m.rol === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${
                    m.rol === "user"
                      ? "bg-primary text-primary-foreground rounded-br-sm"
                      : "bg-muted text-foreground rounded-bl-sm"
                  }`}
                >
                  {m.texto}
                </div>
              </div>
            ))}

            {preguntar.isPending && (
              <div className="flex justify-start">
                <div className="bg-muted rounded-2xl rounded-bl-sm px-3.5 py-2.5">
                  <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
                </div>
              </div>
            )}
            <div ref={finRef} />
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => { e.preventDefault(); enviar(); }}
            className="border-t p-3 flex items-end gap-2"
          >
            <textarea
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); enviar(); }
              }}
              rows={1}
              placeholder="Escribí tu consulta…"
              className="flex-1 resize-none rounded-lg border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-ring max-h-28"
            />
            <button
              type="submit"
              disabled={!texto.trim() || preguntar.isPending}
              className="rounded-lg bg-primary text-primary-foreground p-2.5 disabled:opacity-40 hover:brightness-110 transition"
              aria-label="Enviar"
            >
              <Send className="h-4 w-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
