import { useMemo, useRef, useState } from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import timeGridPlugin from "@fullcalendar/timegrid";
import interactionPlugin, { type EventResizeDoneArg } from "@fullcalendar/interaction";
import listPlugin from "@fullcalendar/list";
import esLocale from "@fullcalendar/core/locales/es";
import type { EventInput, EventClickArg, EventDropArg } from "@fullcalendar/core";
import { toast } from "sonner";
import { Calendar as CalendarIcon, RefreshCw, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { veTodo } from "@/lib/permisos";
import { useObras } from "@/modules/obras/useObras";
import { useNavigate } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import type { EstadoObra } from "@/types/database";
import { VistaPorTecnico } from "./VistaPorTecnico";
import { cn } from "@/lib/utils";

const COLOR_POR_ESTADO: Record<EstadoObra, { bg: string; text: string; border: string }> = {
  "Pendiente OIO": { bg: "#FBBF24", text: "#78350F", border: "#D97706" },  // amarillo
  "En ejecucion":  { bg: "#34D399", text: "#064E3B", border: "#059669" },  // verde
  "Para cierre":   { bg: "#F87171", text: "#7F1D1D", border: "#DC2626" },  // rojo
  "Cerrada":       { bg: "#F87171", text: "#7F1D1D", border: "#DC2626" },  // rojo
  "Cancelada":     { bg: "#F87171", text: "#7F1D1D", border: "#DC2626" },  // rojo
};

export function CalendarioPage() {
  const { profile } = useAuth();
  const { data: obras = [], refetch, isLoading } = useObras();
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const calendarRef = useRef<FullCalendar | null>(null);
  const [vista, setVista] = useState<"calendario" | "tecnicos">("calendario");

  // Permisos
  const area = profile?.area;
  const puedeEditar = area && ["Direccion", "Operaciones", "Paniol", "Comercial"].includes(area);
  const esTecnico = area === "Tecnico" && !veTodo(profile, "/obras");
  // La vista "Por técnico" muestra la carga de todo el equipo: solo para quienes ya ven lo general
  const veTecnicos = !!area && ["Direccion", "Operaciones", "Contabilidad"].includes(area);

  // Filtrar obras: técnicos solo ven las suyas Y activas
  const obrasVisibles = useMemo(() => {
    if (!profile) return [];
    if (esTecnico) {
      const filtradas = obras.filter(o =>
        o.tecnicos?.some(t => t.id === profile.id) &&
        (o.estado === "Pendiente OIO" || o.estado === "En ejecucion")
      );
      // DEBUG: log temporal para diagnosticar visibilidad
      console.log("[Calendario] Técnico:", profile.nombre, profile.id);
      console.log("[Calendario] Total obras recibidas:", obras.length);
      console.log("[Calendario] Obras donde aparezco como técnico:",
        obras.filter(o => o.tecnicos?.some(t => t.id === profile.id)).map(o => ({
          id: o.obra_id, estado: o.estado, fecha_inicio: o.fecha_inicio_est,
        }))
      );
      console.log("[Calendario] Obras visibles después de filtros:", filtradas.length);
      return filtradas;
    }
    return obras;
  }, [obras, profile, esTecnico]);

  // Convertir obras a eventos de FullCalendar
  const eventos: EventInput[] = useMemo(() => {
    return obrasVisibles
      .filter(o => o.fecha_inicio_est || o.fecha_inicio_real) // obras con alguna fecha
      .map(o => {
        const color = COLOR_POR_ESTADO[o.estado] ?? COLOR_POR_ESTADO["En ejecucion"];
        const start = o.fecha_inicio_real ?? o.fecha_inicio_est!;
        // FullCalendar usa "end" como EXCLUSIVO. Sumamos 1 día para que abarque el día final completo.
        let endDate = o.fecha_fin_real ?? o.fecha_fin_est ?? start;
        if (endDate) {
          const d = new Date(endDate + "T00:00:00");
          d.setDate(d.getDate() + 1);
          endDate = d.toISOString().slice(0, 10);
        }
        return {
          id: o.id,
          title: `${o.obra_id} — ${o.nombre_obra ?? "Sin nombre"}`,
          start,
          end: endDate ?? undefined,
          backgroundColor: color.bg,
          borderColor: color.border,
          textColor: color.text,
          allDay: true,
          editable: puedeEditar && o.estado !== "Cerrada" && o.estado !== "Cancelada",
          extendedProps: {
            obra: o,
          },
        };
      });
  }, [obrasVisibles, puedeEditar]);

  // Cuando arrastrás o redimensionás una obra
  const guardarCambio = async (eventId: string, start: Date, end: Date | null) => {
    setSaving(true);
    try {
      // FullCalendar entrega "end" exclusivo, restamos 1 día para guardar el día final inclusivo
      const startISO = toLocalDate(start);
      let endISO: string | null = null;
      if (end) {
        const d = new Date(end);
        d.setDate(d.getDate() - 1);
        endISO = toLocalDate(d);
      }
      const { error } = await supabase
        .from("obras")
        .update({
          fecha_inicio_est: startISO,
          fecha_fin_est: endISO ?? startISO,
        })
        .eq("id", eventId);
      if (error) throw error;
      toast.success("Fechas actualizadas");
      await refetch();
    } catch (e: any) {
      toast.error("Error al actualizar: " + e.message);
      // Revertir visualmente
      await refetch();
    } finally {
      setSaving(false);
    }
  };

  const handleEventDrop = (info: EventDropArg) => {
    if (!info.event.start) return;
    guardarCambio(info.event.id, info.event.start, info.event.end);
  };

  const handleEventResize = (info: EventResizeDoneArg) => {
    if (!info.event.start) return;
    guardarCambio(info.event.id, info.event.start, info.event.end);
  };

  const handleEventClick = (info: EventClickArg) => {
    navigate(`/obras/${info.event.id}`);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Calendario de obras</h1>
          <p className="text-sm text-muted-foreground">
            {esTecnico
              ? "Tus obras asignadas con sus fechas estimadas"
              : puedeEditar
              ? "Arrastrá las obras para cambiar fechas. Click para ver detalle."
              : "Vista general de todas las obras"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {veTecnicos && (
            <div className="inline-flex rounded-md border border-input p-0.5 bg-background" role="tablist" aria-label="Vista">
              {([
                { id: "calendario", label: "Calendario", icono: CalendarIcon },
                { id: "tecnicos", label: "Por técnico", icono: Users },
              ] as const).map(v => (
                <button
                  key={v.id}
                  type="button"
                  role="tab"
                  aria-selected={vista === v.id}
                  onClick={() => setVista(v.id)}
                  className={cn(
                    "flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-medium transition-colors",
                    vista === v.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
                  )}
                >
                  <v.icono className="h-3.5 w-3.5" />
                  {v.label}
                </button>
              ))}
            </div>
          )}
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isLoading || saving}>
            <RefreshCw className={`h-4 w-4 mr-1 ${(isLoading || saving) ? "animate-spin" : ""}`} />
            Actualizar
          </Button>
        </div>
      </div>

      {vista === "tecnicos" && veTecnicos ? (
        <VistaPorTecnico obras={obras} />
      ) : (
      <>

      {/* Leyenda */}
      <div className="flex flex-wrap gap-3 px-1 text-xs text-muted-foreground">
        <LegendDot color="#FBBF24" label="Pendiente OIO" />
        <LegendDot color="#34D399" label="En ejecución" />
        <LegendDot color="#F87171" label="Cerrada / Cancelada" />
      </div>

      {/* Para técnicos: lista visible de SUS obras asignadas con diagnóstico */}
      {esTecnico && (
        <div className="rounded-lg border bg-muted/30 p-3 text-xs space-y-1">
          <div className="font-semibold text-sm">
            🔍 Tus obras asignadas ({obras.filter(o => o.tecnicos?.some(t => t.id === profile?.id)).length} en total)
          </div>
          {obras.filter(o => o.tecnicos?.some(t => t.id === profile?.id)).length === 0 ? (
            <p className="text-muted-foreground italic">
              No figurás como técnico en ninguna obra. Pedí a Dirección u Operaciones que te asigne.
            </p>
          ) : (
            <ul className="space-y-0.5">
              {obras
                .filter(o => o.tecnicos?.some(t => t.id === profile?.id))
                .map(o => {
                  const esActiva = o.estado === "Pendiente OIO" || o.estado === "En ejecucion";
                  const tieneFecha = !!(o.fecha_inicio_est || o.fecha_inicio_real);
                  const visible = esActiva && tieneFecha;
                  return (
                    <li key={o.id} className="flex items-center gap-2 flex-wrap">
                      <span className={visible ? "text-foreground" : "text-muted-foreground line-through"}>
                        {o.obra_id} — {o.nombre_obra ?? "sin nombre"}
                      </span>
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted">
                        {o.estado}
                      </span>
                      {!visible && (
                        <span className="text-[10px] text-warning">
                          {!esActiva && "(no activa)"} {!tieneFecha && "(sin fecha)"}
                        </span>
                      )}
                    </li>
                  );
                })}
            </ul>
          )}
        </div>
      )}

      <div className="bg-card border rounded-lg p-1.5 sm:p-4 overflow-hidden">
        <FullCalendar
          ref={calendarRef}
          plugins={[dayGridPlugin, timeGridPlugin, listPlugin, interactionPlugin]}
          initialView="dayGridMonth"
          locale={esLocale}
          headerToolbar={{
            left: "prev,next",
            center: "title",
            right: "today dayGridMonth,listMonth",
          }}
          buttonText={{
            today: "Hoy",
            month: "Mes",
            week: "Sem",
            list: "Lista",
          }}
          events={eventos}
          editable={puedeEditar}
          eventStartEditable={puedeEditar}
          eventDurationEditable={puedeEditar}
          eventResizableFromStart={puedeEditar}
          eventDrop={handleEventDrop}
          eventResize={handleEventResize}
          eventClick={handleEventClick}
          height="auto"
          firstDay={1} // Lunes
          weekends={true}
          dayMaxEvents={2}
          moreLinkText={(n) => `+${n}`}
          eventTimeFormat={{ hour: "2-digit", minute: "2-digit" }}
          eventDisplay="block"
          aspectRatio={1.8}
          contentHeight="auto"
          titleFormat={{ year: "numeric", month: "short" }}
        />
      </div>

      </>
      )}

      {/* Modal de detalle de obra (reusa el existente) */}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />
      <span>{label}</span>
    </div>
  );
}

/** Convierte Date local a "YYYY-MM-DD" sin zona horaria UTC. */
function toLocalDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
