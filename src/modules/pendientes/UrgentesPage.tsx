import { useState, useMemo } from "react";
import { Bell, Loader2, CalendarPlus, Check, Trash2, Clock, AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { useUsuarios } from "@/modules/obras/useUsuarios";
import { formatDate } from "@/lib/utils";
import { useUrgentes, useResolverUrgente, useEliminarUrgente } from "./useUrgentes";
import { linkGoogleCalendar } from "./calendarLink";
import type { PendienteConRelaciones, TipoPedidoPendiente } from "@/types/database";

const TIPO_LABEL: Record<TipoPedidoPendiente, string> = {
  material: "📦 Falta material",
  asistencia: "🛟 Asistencia remota",
  reparacion: "🔧 Reparación / 3ro",
  otro: "📝 Otro",
};

export function UrgentesPage() {
  const { profile } = useAuth();
  const esDireccion = profile?.area === "Direccion";
  const { data: pendientes = [], isLoading } = useUrgentes(false);
  const resolver = useResolverUrgente();
  const eliminar = useEliminarUrgente();

  const [filtro, setFiltro] = useState<"abiertos" | "todos">("abiertos");
  const [agendar, setAgendar] = useState<PendienteConRelaciones | null>(null);

  const lista = useMemo(
    () => pendientes.filter(p => filtro === "todos" || p.estado === "abierto"),
    [pendientes, filtro],
  );

  const hoy = new Date().toISOString().slice(0, 10);

  const handleResolver = async (p: PendienteConRelaciones) => {
    try { await resolver.mutateAsync(p.id); toast.success("Pendiente marcado como resuelto"); }
    catch (e: any) { toast.error("Error: " + e.message); }
  };

  const handleEliminar = async (p: PendienteConRelaciones) => {
    if (!confirm("¿Eliminar este pendiente?")) return;
    try { await eliminar.mutateAsync(p.id); toast.success("Pendiente eliminado"); }
    catch (e: any) { toast.error("Error: " + e.message); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bell className="h-6 w-6 text-primary" /> Pendientes / Urgentes
          </h1>
          <p className="text-muted-foreground text-sm">
            {esDireccion ? "Todos los pendientes del equipo." : "Pendientes que creaste o que te asignaron."}
          </p>
        </div>
        <div className="flex gap-1 rounded-lg border p-1 bg-muted/30">
          <button onClick={() => setFiltro("abiertos")}
            className={`px-3 py-1 rounded text-sm ${filtro === "abiertos" ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}>Abiertos</button>
          <button onClick={() => setFiltro("todos")}
            className={`px-3 py-1 rounded text-sm ${filtro === "todos" ? "bg-background shadow-sm font-medium" : "text-muted-foreground"}`}>Todos</button>
        </div>
      </div>

      {isLoading ? (
        <div className="flex justify-center py-10 text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : lista.length === 0 ? (
        <Card><CardContent className="py-10 text-center text-muted-foreground">
          <Bell className="h-10 w-10 mx-auto mb-2 opacity-40" />
          <p>{filtro === "abiertos" ? "No hay pendientes abiertos." : "No hay pendientes."}</p>
        </CardContent></Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {lista.map((p) => {
            const vencido = p.estado === "abierto" && p.vence_el && p.vence_el < hoy;
            const resuelto = p.estado === "resuelto";
            return (
              <Card key={p.id} className={resuelto ? "opacity-60" : vencido ? "border-destructive/50" : p.prioridad === "urgente" ? "border-warning/50" : ""}>
                <CardContent className="p-4 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold">{TIPO_LABEL[p.tipo_pedido]}</span>
                      {p.prioridad === "urgente" && !resuelto && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-warning/15 text-warning border border-warning/30 font-semibold">URGENTE</span>
                      )}
                      {resuelto && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-success/15 text-success border border-success/30 font-semibold">RESUELTO</span>}
                    </div>
                    {p.vence_el && (
                      <span className={`text-xs flex items-center gap-1 ${vencido ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                        {vencido ? <AlertTriangle className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
                        {formatDate(p.vence_el)}
                      </span>
                    )}
                  </div>

                  <p className="text-sm whitespace-pre-wrap">{p.descripcion}</p>

                  <div className="text-xs text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                    {p.obra && <span>Obra: {p.obra.obra_id}{p.obra.nombre_obra ? ` · ${p.obra.nombre_obra}` : ""}</span>}
                    {p.responsable && <span>Responsable: <b className="text-foreground">{p.responsable.nombre}</b></span>}
                    {p.creador && <span>Pedido por: {p.creador.nombre}</span>}
                  </div>

                  {!resuelto && (
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button type="button" size="sm" variant="outline" onClick={() => setAgendar(p)}>
                        <CalendarPlus className="h-3.5 w-3.5 mr-1" /> Agendar en Calendar
                      </Button>
                      <Button type="button" size="sm" variant="ghost" className="text-success" onClick={() => handleResolver(p)}>
                        <Check className="h-3.5 w-3.5 mr-1" /> Resolver
                      </Button>
                      {esDireccion && (
                        <Button type="button" size="sm" variant="ghost" className="text-destructive" onClick={() => handleEliminar(p)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {agendar && (
        <AgendarDialog
          pendiente={agendar}
          onClose={() => setAgendar(null)}
        />
      )}
    </div>
  );
}

/** Diálogo para elegir invitados y abrir Google Calendar con el evento prellenado. */
function AgendarDialog({ pendiente, onClose }: { pendiente: PendienteConRelaciones; onClose: () => void }) {
  const { data: usuarios = [] } = useUsuarios();
  // Por defecto: el responsable tildado
  const [seleccion, setSeleccion] = useState<string[]>(
    pendiente.responsable_id ? [pendiente.responsable_id] : [],
  );

  // Preferir el email real (Calendar); caer al de login si no hay.
  const mailDe = (u: { email: string; email_calendar: string | null }) => u.email_calendar || u.email;
  const usuariosConMail = usuarios.filter(u => mailDe(u));

  const toggle = (id: string) =>
    setSeleccion(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);

  const abrirCalendar = () => {
    const invitados = usuariosConMail
      .filter(u => seleccion.includes(u.id))
      .map(u => mailDe(u))
      .filter(Boolean);

    const obraTxt = pendiente.obra
      ? `${pendiente.obra.obra_id}${pendiente.obra.nombre_obra ? ` - ${pendiente.obra.nombre_obra}` : ""}`
      : "";
    const titulo = `FIBRACOR · ${TIPO_LABEL[pendiente.tipo_pedido].replace(/^[^ ]+ /, "")}${obraTxt ? ` · ${obraTxt}` : ""}`;
    const detalle = [
      pendiente.descripcion,
      obraTxt ? `Obra: ${obraTxt}` : "",
      pendiente.responsable ? `Responsable: ${pendiente.responsable.nombre}` : "",
      pendiente.creador ? `Pedido por: ${pendiente.creador.nombre}` : "",
    ].filter(Boolean).join("\n");

    const url = linkGoogleCalendar({
      titulo,
      detalle,
      ubicacion: pendiente.obra?.sitio ?? undefined,
      fecha: pendiente.vence_el,
      invitados,
    });
    window.open(url, "_blank", "noopener,noreferrer");
    onClose();
  };

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="w-[calc(100vw-1rem)] sm:w-auto sm:max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Agendar en Google Calendar</DialogTitle>
          <DialogDescription>
            Se abre Google Calendar con el evento ya cargado. Elegí a quién invitar; después confirmás "Guardar" en Calendar.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="text-sm">
            <b>{pendiente.descripcion}</b>
            {pendiente.vence_el && <div className="text-xs text-muted-foreground mt-0.5">Fecha: {formatDate(pendiente.vence_el)}</div>}
          </div>

          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">Invitar a:</p>
            <div className="flex flex-wrap gap-2">
              {usuariosConMail.map(u => (
                <button key={u.id} type="button" onClick={() => toggle(u.id)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                    seleccion.includes(u.id) ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-input hover:border-primary/40"}`}
                  title={mailDe(u)}>
                  {seleccion.includes(u.id) ? "✓ " : ""}{u.nombre}
                  {u.id === pendiente.responsable_id && <span className="ml-1 opacity-70">(resp.)</span>}
                </button>
              ))}
            </div>
            {usuariosConMail.length === 0 && (
              <p className="text-xs text-muted-foreground italic">Ningún usuario tiene email cargado.</p>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button onClick={abrirCalendar}>
            <CalendarPlus className="h-4 w-4 mr-1" /> Abrir Calendar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
