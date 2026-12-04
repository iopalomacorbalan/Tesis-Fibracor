// Arma un link a Google Calendar con el evento prellenado (sin API / sin OAuth).
// Al abrirlo, Google Calendar muestra el evento ya cargado para confirmar/guardar.
// Doc del formato: calendar.google.com/calendar/render?action=TEMPLATE&...

export interface EventoCalendar {
  titulo: string;
  detalle?: string;
  ubicacion?: string;
  /** Fecha del evento (YYYY-MM-DD). Si no hay hora, se crea como evento de día completo. */
  fecha?: string | null;
  /** Hora inicio "HH:MM" opcional; si falta, día completo. */
  horaInicio?: string | null;
  /** Duración en minutos si hay hora (default 60). */
  duracionMin?: number;
  /** Correos a invitar. */
  invitados?: string[];
}

function pad(n: number) { return String(n).padStart(2, "0"); }

/** Formatea para Google Calendar. Día completo: YYYYMMDD/YYYYMMDD (fin = día siguiente). */
function rangoFechas(ev: EventoCalendar): string | null {
  if (!ev.fecha) return null;
  const [y, m, d] = ev.fecha.split("-").map(Number);
  if (!y || !m || !d) return null;

  if (ev.horaInicio && /^\d{1,2}:\d{2}$/.test(ev.horaInicio)) {
    const [hh, mm] = ev.horaInicio.split(":").map(Number);
    const start = new Date(y, m - 1, d, hh, mm);
    const end = new Date(start.getTime() + (ev.duracionMin ?? 60) * 60000);
    const fmt = (dt: Date) =>
      `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}T${pad(dt.getHours())}${pad(dt.getMinutes())}00`;
    return `${fmt(start)}/${fmt(end)}`;
  }

  // Día completo: fin es el día siguiente (regla de Google para all-day).
  const start = new Date(y, m - 1, d);
  const end = new Date(start.getTime() + 24 * 3600 * 1000);
  const fmt = (dt: Date) => `${dt.getFullYear()}${pad(dt.getMonth() + 1)}${pad(dt.getDate())}`;
  return `${fmt(start)}/${fmt(end)}`;
}

export function linkGoogleCalendar(ev: EventoCalendar): string {
  const params = new URLSearchParams();
  params.set("action", "TEMPLATE");
  params.set("text", ev.titulo);
  if (ev.detalle) params.set("details", ev.detalle);
  if (ev.ubicacion) params.set("location", ev.ubicacion);
  const dates = rangoFechas(ev);
  if (dates) params.set("dates", dates);
  const invitados = (ev.invitados ?? []).filter(Boolean);
  if (invitados.length > 0) params.set("add", invitados.join(","));
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}
