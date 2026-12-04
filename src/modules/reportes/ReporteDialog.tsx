import { useState, useEffect, useRef, useMemo } from "react";
import { Loader2, Camera, X, Upload, Trash2, Users, ClipboardList, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  useCrearReporte, useEditarReporte, useAgregarFotos, useEliminarFoto,
} from "./useReportes";
import { useObras, useObra } from "@/modules/obras/useObras";
import { useUsuarios } from "@/modules/obras/useUsuarios";
import { useAuth } from "@/lib/auth";
import { procesarImagenes } from "@/lib/imageProcessing";
import { TimePicker } from "@/components/ui/time-picker";
import { supabase } from "@/lib/supabase";
import type { ReporteConRelaciones, TipoReporte, EstadoFinalReporte, TipoPedidoPendiente } from "@/types/database";
import { useCrearUrgente } from "@/modules/pendientes/useUrgentes";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  obraIdFijo?: string;
  reporte?: ReporteConRelaciones | null; // si viene → modo edición
}

export function ReporteDialog({ open, onOpenChange, obraIdFijo, reporte }: Props) {
  const isEdit = !!reporte;
  const { profile } = useAuth();
  const { data: obras = [] } = useObras();
  const { data: obraActual } = useObra(obraIdFijo ?? "");
  const { data: todosUsuarios = [] } = useUsuarios();
  const crear = useCrearReporte();
  const editar = useEditarReporte();
  const crearPendiente = useCrearUrgente();
  const agregarFotos = useAgregarFotos();
  const eliminarFoto = useEliminarFoto();
  const fileRef = useRef<HTMLInputElement>(null);
  const fileRefGaleria = useRef<HTMLInputElement>(null);

  const [obraId, setObraId] = useState<string>(obraIdFijo ?? "");
  const [fecha, setFecha] = useState(new Date().toISOString().slice(0, 10));
  const [tipo, setTipo] = useState<TipoReporte>("actuacion");
  const [descripcion, setDescripcion] = useState("");
  const [trabajos, setTrabajos] = useState("");
  const [pendientes, setPendientes] = useState("");
  const [horaEntrada, setHoraEntrada] = useState("");
  const [horaSalida, setHoraSalida] = useState("");
  const [asistentes, setAsistentes] = useState<string[]>([]);
  const [fotos, setFotos] = useState<File[]>([]);
  const [previews, setPreviews] = useState<string[]>([]);
  const [procesandoFotos, setProcesandoFotos] = useState(false);

  // Campos de plantilla (se usan según el tipo elegido)
  const [contactoSitio, setContactoSitio] = useState("");
  const [materialesUsados, setMaterialesUsados] = useState("");
  // Actuación técnica
  const [fallaReportada, setFallaReportada] = useState("");
  const [causaEncontrada, setCausaEncontrada] = useState("");
  const [ubicacionExacta, setUbicacionExacta] = useState("");
  const [pruebasMediciones, setPruebasMediciones] = useState("");
  const [estadoFinal, setEstadoFinal] = useState<EstadoFinalReporte | "">("");
  const [fotoAntes, setFotoAntes] = useState(false);
  const [fotoDespues, setFotoDespues] = useState(false);
  const [fotoEtiquetas, setFotoEtiquetas] = useState(false);
  // Avance de obra
  const [sector, setSector] = useState("");
  const [avCanalizacion, setAvCanalizacion] = useState("");
  const [avTendido, setAvTendido] = useState("");
  const [avConectorizacion, setAvConectorizacion] = useState("");
  const [pctAvance, setPctAvance] = useState<string>("");
  const [cambiosPlano, setCambiosPlano] = useState("");
  const [demoras, setDemoras] = useState("");
  const [faltantes, setFaltantes] = useState("");
  const [objetivoManana, setObjetivoManana] = useState("");
  const [sectorLimpio, setSectorLimpio] = useState<boolean | null>(null);

  // Pendiente a asignar (opcional, nace del reporte)
  const [dejarPendiente, setDejarPendiente] = useState(false);
  const [pendTipo, setPendTipo] = useState<TipoPedidoPendiente>("material");
  const [pendDescripcion, setPendDescripcion] = useState("");
  const [pendResponsable, setPendResponsable] = useState("");
  const [pendVence, setPendVence] = useState("");

  useEffect(() => {
    if (open) {
      if (reporte) {
        // Modo edición - cargar datos existentes
        setObraId(reporte.obra_id);
        setFecha(reporte.fecha.slice(0, 10));
        setTipo((reporte.tipo ?? "general") as TipoReporte);
        setDescripcion(reporte.descripcion ?? "");
        setTrabajos(reporte.trabajos_realizados ?? "");
        setPendientes(reporte.pendientes ?? "");
        setHoraEntrada(reporte.hora_entrada?.slice(0, 5) ?? "");
        setHoraSalida(reporte.hora_salida?.slice(0, 5) ?? "");
        setAsistentes((reporte.tecnicos_presentes ?? []).map(t => t.id));
        // Campos de plantilla
        setContactoSitio(reporte.contacto_sitio ?? "");
        setMaterialesUsados(reporte.materiales_usados ?? "");
        setFallaReportada(reporte.falla_reportada ?? "");
        setCausaEncontrada(reporte.causa_encontrada ?? "");
        setUbicacionExacta(reporte.ubicacion_exacta ?? "");
        setPruebasMediciones(reporte.pruebas_mediciones ?? "");
        setEstadoFinal((reporte.estado_final ?? "") as EstadoFinalReporte | "");
        setFotoAntes(!!reporte.foto_antes);
        setFotoDespues(!!reporte.foto_despues);
        setFotoEtiquetas(!!reporte.foto_etiquetas);
        setSector(reporte.sector ?? "");
        setAvCanalizacion(reporte.avance_canalizacion ?? "");
        setAvTendido(reporte.avance_tendido ?? "");
        setAvConectorizacion(reporte.avance_conectorizacion ?? "");
        setPctAvance(reporte.pct_avance != null ? String(reporte.pct_avance) : "");
        setCambiosPlano(reporte.cambios_plano ?? "");
        setDemoras(reporte.demoras_impedimentos ?? "");
        setFaltantes(reporte.faltantes_urgentes ?? "");
        setObjetivoManana(reporte.objetivo_manana ?? "");
        setSectorLimpio(reporte.sector_limpio ?? null);
      } else {
        // Modo creación - sin nadie pre-tildado
        setObraId(obraIdFijo ?? "");
        setFecha(new Date().toISOString().slice(0, 10));
        setTipo("actuacion");
        setDescripcion("");
        setTrabajos("");
        setPendientes("");
        setHoraEntrada("");
        setHoraSalida("");
        setAsistentes([]);
        setContactoSitio(""); setMaterialesUsados("");
        setFallaReportada(""); setCausaEncontrada(""); setUbicacionExacta("");
        setPruebasMediciones(""); setEstadoFinal("");
        setFotoAntes(false); setFotoDespues(false); setFotoEtiquetas(false);
        setSector(""); setAvCanalizacion(""); setAvTendido(""); setAvConectorizacion("");
        setPctAvance(""); setCambiosPlano(""); setDemoras(""); setFaltantes("");
        setObjetivoManana(""); setSectorLimpio(null);
        // Pendiente: por defecto no, vencimiento +48hs
        setDejarPendiente(false);
        setPendTipo("material");
        setPendDescripcion("");
        setPendResponsable("");
        setPendVence(new Date(Date.now() + 48 * 3600 * 1000).toISOString().slice(0, 10));
      }
      setFotos([]);
      setPreviews([]);
    }
  }, [open, obraIdFijo, reporte]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;

    // Limpiar inputs primero
    if (fileRef.current) fileRef.current.value = "";
    if (fileRefGaleria.current) fileRefGaleria.current.value = "";

    // Procesar las imágenes (convierte HEIC → JPG, comprime, normaliza)
    setProcesandoFotos(true);
    try {
      const { exitosas, fallidas } = await procesarImagenes(files);

      // Generar previews de las exitosas
      const nuevosPreviews: string[] = [];
      for (const f of exitosas) {
        const url = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = (ev) => resolve(ev.target?.result as string);
          reader.readAsDataURL(f);
        });
        nuevosPreviews.push(url);
      }

      setFotos(prev => [...prev, ...exitosas]);
      setPreviews(prev => [...prev, ...nuevosPreviews]);

      if (fallidas.length > 0) {
        toast.error(
          `${fallidas.length} foto(s) no pudieron procesarse: ${fallidas[0].error}`,
          { duration: 5000 }
        );
      }
      if (exitosas.length > 0) {
        toast.success(`${exitosas.length} foto(s) lista(s) para subir`);
      }
    } catch (e: any) {
      toast.error("Error procesando las imágenes: " + e.message);
    } finally {
      setProcesandoFotos(false);
    }
  };

  const removeFotoNueva = (idx: number) => {
    setFotos(fotos.filter((_, i) => i !== idx));
    setPreviews(previews.filter((_, i) => i !== idx));
  };

  const removeFotoExistente = async (foto: any) => {
    if (!confirm("¿Eliminar esta foto?")) return;
    try {
      await eliminarFoto.mutateAsync(foto);
      toast.success("Foto eliminada");
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  const horasCalculadas = useMemo(() => {
    if (!horaEntrada || !horaSalida) return 0;
    const [h1, m1] = horaEntrada.split(":").map(Number);
    const [h2, m2] = horaSalida.split(":").map(Number);
    const start = h1 * 60 + m1;
    const end = h2 * 60 + m2;
    if (end <= start) return 0;
    return (end - start) / 60;
  }, [horaEntrada, horaSalida]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!obraId) { toast.error("Seleccioná una obra"); return; }
    // Validación mínima según el tipo
    if (tipo === "actuacion" && !fallaReportada && !trabajos) {
      toast.error("Completá al menos la falla reportada o el trabajo realizado");
      return;
    }
    if (tipo === "avance" && !avCanalizacion && !avTendido && !avConectorizacion && !trabajos) {
      toast.error("Cargá algún avance del día (canalización, tendido, conectorización o trabajos)");
      return;
    }
    if (tipo === "general" && !descripcion && !trabajos) {
      toast.error("Completá descripción o trabajos realizados");
      return;
    }
    if (!horaEntrada || !horaSalida) {
      toast.error("Las horas de entrada y salida son obligatorias");
      return;
    }
    if (horasCalculadas <= 0) {
      toast.error("La hora de salida debe ser posterior a la de entrada");
      return;
    }
    if (asistentes.length === 0) {
      toast.error("Tildá al menos un asistente (incluido vos si trabajaste)");
      return;
    }

    // Campos de plantilla según el tipo (los que no aplican quedan en null)
    const esActuacion = tipo === "actuacion";
    const esAvance = tipo === "avance";
    const camposPlantilla = {
      tipo,
      contacto_sitio: contactoSitio || null,
      materiales_usados: materialesUsados || null,
      // actuación
      falla_reportada: esActuacion ? (fallaReportada || null) : null,
      causa_encontrada: esActuacion ? (causaEncontrada || null) : null,
      ubicacion_exacta: esActuacion ? (ubicacionExacta || null) : null,
      pruebas_mediciones: esActuacion ? (pruebasMediciones || null) : null,
      estado_final: esActuacion ? (estadoFinal || null) : null,
      foto_antes: esActuacion ? fotoAntes : false,
      foto_despues: esActuacion ? fotoDespues : false,
      foto_etiquetas: esActuacion ? fotoEtiquetas : false,
      // avance
      sector: esAvance ? (sector || null) : null,
      avance_canalizacion: esAvance ? (avCanalizacion || null) : null,
      avance_tendido: esAvance ? (avTendido || null) : null,
      avance_conectorizacion: esAvance ? (avConectorizacion || null) : null,
      pct_avance: esAvance && pctAvance.trim() !== "" ? Number(pctAvance) : null,
      cambios_plano: esAvance ? (cambiosPlano || null) : null,
      demoras_impedimentos: esAvance ? (demoras || null) : null,
      faltantes_urgentes: esAvance ? (faltantes || null) : null,
      objetivo_manana: esAvance ? (objetivoManana || null) : null,
      sector_limpio: esAvance ? sectorLimpio : null,
    };

    try {
      let reporteId: string;
      if (isEdit && reporte) {
        // EDITAR
        await editar.mutateAsync({
          id: reporte.id,
          patch: {
            obra_id: obraId,
            fecha,
            descripcion: descripcion || null,
            trabajos_realizados: trabajos || null,
            pendientes: pendientes || null,
            hora_entrada: horaEntrada,
            hora_salida: horaSalida,
            ...camposPlantilla,
          },
        });
        reporteId = reporte.id;
        // Subir nuevas fotos si las hay
        if (fotos.length > 0) {
          await agregarFotos.mutateAsync({ reporteId: reporte.id, fotos });
        }
        toast.success(`Reporte ${reporte.reporte_id} actualizado`);
      } else {
        // CREAR
        const rep = await crear.mutateAsync({
          obra_id: obraId,
          fecha,
          descripcion: descripcion || undefined,
          trabajos_realizados: trabajos || undefined,
          pendientes: pendientes || undefined,
          hora_entrada: horaEntrada,
          hora_salida: horaSalida,
          fotos: fotos.length > 0 ? fotos : undefined,
          ...camposPlantilla,
        });
        reporteId = rep.id;
        toast.success(`Reporte ${rep.reporte_id} creado${fotos.length > 0 ? ` con ${fotos.length} fotos` : ""}`);
      }

      // Guardar técnicos presentes (siempre se reescribe la lista completa)
      await supabase.from("reporte_tecnicos").delete().eq("reporte_id", reporteId);
      if (asistentes.length > 0) {
        await supabase.from("reporte_tecnicos").insert(
          asistentes.map(tid => ({ reporte_id: reporteId, tecnico_id: tid }))
        );
      }

      // Crear pendiente si se marcó (solo al crear el reporte)
      if (!isEdit && dejarPendiente && pendDescripcion.trim()) {
        try {
          await crearPendiente.mutateAsync({
            reporte_id: reporteId,
            obra_id: obraId,
            tipo_pedido: pendTipo,
            descripcion: pendDescripcion.trim(),
            responsable_id: pendResponsable || null,
            prioridad: "urgente",
            vence_el: pendVence || null,
          });
          toast.success("Pendiente registrado en el tablero");
        } catch (ep: any) {
          toast.error("El reporte se guardó, pero el pendiente no: " + ep.message);
        }
      }

      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  const fotosExistentes = reporte?.fotos ?? [];
  const loading = crear.isPending || editar.isPending || agregarFotos.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl p-0 gap-0 flex flex-col overflow-hidden">
        <DialogHeader className="px-4 sm:px-8 pt-5 sm:pt-7 pb-4 border-b border-border pr-12">
          <DialogTitle className="text-xl">{isEdit ? `Editar reporte ${reporte?.reporte_id}` : "Nuevo reporte"}</DialogTitle>
          <DialogDescription>
            {isEdit ? "Modificá los datos del reporte." : "Documentá los trabajos en obra con texto y fotos. Los campos con * son obligatorios."}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 flex-1">
          <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-5 sm:py-6">
            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5 lg:gap-6">
              {/* ───────── Columna izquierda: qué se hizo ───────── */}
              <div className="lg:col-span-3 space-y-5">
                <Seccion icono={ClipboardList} titulo="Datos del reporte">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-2 sm:col-span-2">
                      <Label>Obra *</Label>
                      <Select value={obraId} onValueChange={setObraId} disabled={!!obraIdFijo}>
                        <SelectTrigger>
                          <SelectValue placeholder="Seleccionar obra..." />
                        </SelectTrigger>
                        <SelectContent>
                          {obras.map(o => (
                            <SelectItem key={o.id} value={o.id}>
                              {o.obra_id} — {o.nombre_obra ?? o.cliente?.nombre ?? "Sin nombre"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Fecha *</Label>
                      <Input
                        type="date"
                        value={fecha}
                        onChange={(e) => setFecha(e.target.value)}
                      />
                    </div>
                  </div>

                  {/* Tipo de reporte (plantilla) */}
                  <div className="space-y-2">
                    <Label>Tipo de reporte *</Label>
                    <Select value={tipo} onValueChange={(v) => setTipo(v as TipoReporte)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="actuacion">🔧 Actuación técnica (visita / reparación)</SelectItem>
                        <SelectItem value="avance">🏗️ Avance de obra (parte diario)</SelectItem>
                        {tipo === "general" && <SelectItem value="general">Reporte general (formato anterior)</SelectItem>}
                      </SelectContent>
                    </Select>
                  </div>

                  {/* Contacto en sitio (común a actuación y avance) */}
                  {tipo !== "general" && (
                    <div className="space-y-2">
                      <Label>Contacto en sitio</Label>
                      <Input
                        placeholder="Nombre de quien recibe / coordina en el lugar"
                        value={contactoSitio}
                        onChange={(e) => setContactoSitio(e.target.value)}
                      />
                    </div>
                  )}
                </Seccion>

                <Seccion icono={Wrench} titulo="Detalle del trabajo">
                  {/* ====== PLANTILLA: ACTUACIÓN TÉCNICA ====== */}
                  {tipo === "actuacion" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>⚠️ Falla reportada</Label>
                        <Textarea rows={2} placeholder="Qué reportó el cliente..." value={fallaReportada} onChange={(e) => setFallaReportada(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>🔍 Causa encontrada</Label>
                        <Textarea rows={2} placeholder="Diagnóstico / origen del problema..." value={causaEncontrada} onChange={(e) => setCausaEncontrada(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>🛠️ Trabajo realizado</Label>
                        <Textarea rows={3} placeholder="Qué se hizo para resolver..." value={trabajos} onChange={(e) => setTrabajos(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>📍 Ubicación exacta</Label>
                        <Input placeholder="Rack / Patchera / Puesto / Cámara" value={ubicacionExacta} onChange={(e) => setUbicacionExacta(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>📦 Materiales usados</Label>
                        <Textarea rows={2} placeholder="Materiales empleados..." value={materialesUsados} onChange={(e) => setMaterialesUsados(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>✅ Pruebas / Mediciones</Label>
                        <Textarea rows={2} placeholder="Link, dBm, certificación, ping..." value={pruebasMediciones} onChange={(e) => setPruebasMediciones(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>📌 Estado final</Label>
                        <Select value={estadoFinal || "sin"} onValueChange={(v) => setEstadoFinal(v === "sin" ? "" : v as EstadoFinalReporte)}>
                          <SelectTrigger><SelectValue placeholder="Seleccionar..." /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="sin">— Sin definir —</SelectItem>
                            <SelectItem value="resuelto">Resuelto 100%</SelectItem>
                            <SelectItem value="provisorio">Provisorio</SelectItem>
                            <SelectItem value="pendiente">Pendiente</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div className="space-y-2">
                        <Label>📸 Fotos adjuntas</Label>
                        <div className="flex flex-wrap gap-2">
                          {([["Antes", fotoAntes, setFotoAntes], ["Después", fotoDespues, setFotoDespues], ["Etiquetas", fotoEtiquetas, setFotoEtiquetas]] as const).map(([lbl, val, set]) => (
                            <button key={lbl} type="button" onClick={() => (set as any)(!val)}
                              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${val ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground border-input hover:border-primary/40"}`}>
                              {val ? "✓ " : ""}{lbl}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>💡 Observaciones / Pendientes</Label>
                        <Textarea rows={2} placeholder="Observaciones o pendientes..." value={pendientes} onChange={(e) => setPendientes(e.target.value)} />
                      </div>
                    </div>
                  )}

                  {/* ====== PLANTILLA: AVANCE DE OBRA ====== */}
                  {tipo === "avance" && (
                    <div className="space-y-4">
                      <div className="space-y-2">
                        <Label>🏢 Sector</Label>
                        <Input placeholder="Obra / sector del día" value={sector} onChange={(e) => setSector(e.target.value)} />
                      </div>
                      <div className="text-xs font-semibold text-primary pt-1">📈 Avance del día</div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div className="space-y-2">
                          <Label>Canalización</Label>
                          <Input placeholder="mts y tipo" value={avCanalizacion} onChange={(e) => setAvCanalizacion(e.target.value)} />
                        </div>
                        <div className="space-y-2">
                          <Label>Tendido</Label>
                          <Input placeholder="mts / tiradas UTP o FO" value={avTendido} onChange={(e) => setAvTendido(e.target.value)} />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <Label>Conectorización / Montaje</Label>
                        <Input placeholder="puestos, fusiones, racks, cámaras" value={avConectorizacion} onChange={(e) => setAvConectorizacion(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>% Avance estimado del sector</Label>
                        <Input type="number" min="0" max="100" placeholder="0 - 100" value={pctAvance} onChange={(e) => setPctAvance(e.target.value)} />
                      </div>
                      <div className="text-xs font-semibold text-primary pt-1">🚧 Desvíos y bloqueos</div>
                      <div className="space-y-2">
                        <Label>Cambios s/plano</Label>
                        <Textarea rows={2} placeholder="Aclarar si aprobó DO..." value={cambiosPlano} onChange={(e) => setCambiosPlano(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Demoras / Impedimentos</Label>
                        <Textarea rows={2} placeholder="Sin luz, acceso cerrado, otros gremios..." value={demoras} onChange={(e) => setDemoras(e.target.value)} />
                      </div>
                      <div className="text-xs font-semibold text-primary pt-1">📦 Materiales y próxima jornada</div>
                      <div className="space-y-2">
                        <Label>Consumo relevante hoy</Label>
                        <Textarea rows={2} placeholder="Materiales consumidos hoy..." value={materialesUsados} onChange={(e) => setMaterialesUsados(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Faltantes urgentes (48 hs)</Label>
                        <Textarea rows={2} placeholder="Qué falta para no frenar..." value={faltantes} onChange={(e) => setFaltantes(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Objetivo de mañana</Label>
                        <Textarea rows={2} placeholder="Meta para la próxima jornada..." value={objetivoManana} onChange={(e) => setObjetivoManana(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>🧹 Sector limpio y acopiado</Label>
                        <div className="flex gap-2">
                          <button type="button" onClick={() => setSectorLimpio(true)}
                            className={`px-4 py-1.5 rounded-full text-xs font-medium border ${sectorLimpio === true ? "bg-success text-success-foreground border-success" : "bg-background text-muted-foreground border-input hover:border-primary/40"}`}>Sí</button>
                          <button type="button" onClick={() => setSectorLimpio(false)}
                            className={`px-4 py-1.5 rounded-full text-xs font-medium border ${sectorLimpio === false ? "bg-destructive text-destructive-foreground border-destructive" : "bg-background text-muted-foreground border-input hover:border-primary/40"}`}>No</button>
                        </div>
                      </div>

                      {/* Dejar un pendiente a un responsable (nace del reporte) */}
                      <BloquePendiente
                        activo={dejarPendiente}
                        onToggle={(v) => {
                          setDejarPendiente(v);
                          if (v && !pendDescripcion) setPendDescripcion(faltantes || "");
                        }}
                        tipo={pendTipo} setTipo={setPendTipo}
                        descripcion={pendDescripcion} setDescripcion={setPendDescripcion}
                        responsable={pendResponsable} setResponsable={setPendResponsable}
                        vence={pendVence} setVence={setPendVence}
                        usuarios={todosUsuarios}
                      />
                    </div>
                  )}

                  {/* Pendiente también disponible en actuación técnica */}
                  {tipo === "actuacion" && (
                    <div className="space-y-4">
                      <BloquePendiente
                        activo={dejarPendiente}
                        onToggle={(v) => {
                          setDejarPendiente(v);
                          if (v && !pendDescripcion) setPendDescripcion(pendientes || "");
                        }}
                        tipo={pendTipo} setTipo={setPendTipo}
                        descripcion={pendDescripcion} setDescripcion={setPendDescripcion}
                        responsable={pendResponsable} setResponsable={setPendResponsable}
                        vence={pendVence} setVence={setPendVence}
                        usuarios={todosUsuarios}
                      />
                    </div>
                  )}

                  {/* ====== REPORTE GENERAL (formato anterior) ====== */}
                  {tipo === "general" && (
                    <>
                      <div className="space-y-2">
                        <Label>Descripción general</Label>
                        <Textarea rows={2} placeholder="Resumen del día..." value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Trabajos realizados</Label>
                        <Textarea rows={3} placeholder="• Tendido de fibra X metros&#10;• Fusión de Y empalmes..." value={trabajos} onChange={(e) => setTrabajos(e.target.value)} />
                      </div>
                      <div className="space-y-2">
                        <Label>Observaciones / Pendientes / Próximos pasos</Label>
                        <Textarea rows={2} placeholder="Tareas pendientes para próxima visita..." value={pendientes} onChange={(e) => setPendientes(e.target.value)} />
                      </div>
                    </>
                  )}
                </Seccion>
              </div>

              {/* ───────── Columna derecha: quién, cuándo y fotos ───────── */}
              <div className="lg:col-span-2 space-y-5">
                <Seccion icono={Users} titulo="Asistencia y horario *">
                  <div className="grid grid-cols-2 gap-3">
                    <TimePicker
                      label="Hora de entrada"
                      value={horaEntrada}
                      onChange={setHoraEntrada}
                      required
                    />
                    <TimePicker
                      label="Hora de salida"
                      value={horaSalida}
                      onChange={setHoraSalida}
                      required
                    />
                  </div>

                  {horasCalculadas > 0 && (
                    <div className="rounded-md bg-background/50 border border-border px-3 py-2 text-sm text-muted-foreground">
                      Total: <b className="text-foreground">{horasCalculadas.toFixed(2)} horas</b>
                      {asistentes.length > 0 && (
                        <> · {asistentes.length} asistente{asistentes.length > 1 ? "s" : ""} · <b className="text-primary">{(horasCalculadas * asistentes.length).toFixed(2)} horas-hombre</b></>
                      )}
                    </div>
                  )}

                  {/* Asistentes a la obra - todos los usuarios activos, nadie pre-tildado */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm">¿Quiénes asistieron? <span className="text-destructive">*</span></Label>
                      {asistentes.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {asistentes.length} seleccionado{asistentes.length > 1 ? "s" : ""}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Marcá a quienes estuvieron presentes (incluido vos si trabajaste). Sólo los marcados van a contar en las horas.
                    </p>
                    {todosUsuarios.length > 0 ? (
                      <div className="flex flex-wrap gap-2">
                        {todosUsuarios.map(u => {
                          const asignado = obraActual?.tecnicos?.some(t => t.id === u.id);
                          return (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => {
                                setAsistentes(prev =>
                                  prev.includes(u.id)
                                    ? prev.filter(id => id !== u.id)
                                    : [...prev, u.id]
                                );
                              }}
                              className={`px-3 py-1.5 rounded-full text-xs font-medium border transition-colors ${
                                asistentes.includes(u.id)
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-background text-muted-foreground border-input hover:border-primary/40"
                              }`}
                            >
                              {u.nombre}
                              {asignado && <span className="ml-1 opacity-60">·</span>}
                              {!asignado && <span className="ml-1 text-[10px] opacity-60">({u.area})</span>}
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground italic">No hay usuarios activos.</p>
                    )}
                  </div>
                </Seccion>

                <Seccion icono={Camera} titulo={`Fotos (${fotosExistentes.length + fotos.length})`}>
                  {/* Fotos existentes (en modo edición) */}
                  {isEdit && fotosExistentes.length > 0 && (
                    <div className="space-y-2">
                      <Label>Fotos actuales ({fotosExistentes.length})</Label>
                      <div className="grid grid-cols-3 gap-2">
                        {fotosExistentes.map((f: any) => (
                          <div key={f.id} className="relative aspect-square">
                            <img
                              loading="lazy"
                              decoding="async"
                              src={f.url}
                              alt=""
                              className="w-full h-full object-cover rounded-md border"
                            />
                            <button
                              type="button"
                              onClick={() => removeFotoExistente(f)}
                              className="absolute top-1 right-1 h-6 w-6 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center hover:bg-destructive/80"
                              title="Eliminar foto"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    {isEdit && <Label>Agregar fotos nuevas ({fotos.length})</Label>}
                    <div className="rounded-md border-2 border-dashed border-muted-foreground/25 p-4">
                      {/* Input para cámara (solo en mobile) */}
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/*,.heic,.heif"
                        multiple
                        capture="environment"
                        onChange={handleFileChange}
                        className="hidden"
                        id="upload-fotos-camara"
                      />
                      {/* Input para galería (sin capture) */}
                      <input
                        ref={fileRefGaleria}
                        type="file"
                        accept="image/*,.heic,.heif"
                        multiple
                        onChange={handleFileChange}
                        className="hidden"
                        id="upload-fotos-galeria"
                      />
                      <div className="flex flex-col items-center gap-2">
                        {procesandoFotos ? (
                          <>
                            <Loader2 className="h-8 w-8 text-primary animate-spin" />
                            <p className="text-sm font-medium text-primary">Procesando imágenes...</p>
                            <p className="text-xs text-muted-foreground text-center">
                              Esto puede tardar unos segundos si son fotos de iPhone (HEIC).
                            </p>
                          </>
                        ) : (
                          <>
                            <Camera className="h-8 w-8 text-muted-foreground" />
                            <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => fileRef.current?.click()}
                                disabled={procesandoFotos}
                              >
                                <Camera className="h-3.5 w-3.5" /> Tomar foto
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => fileRefGaleria.current?.click()}
                                disabled={procesandoFotos}
                              >
                                <Upload className="h-3.5 w-3.5" /> Desde galería
                              </Button>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              Podés subir múltiples imágenes a la vez
                            </p>
                          </>
                        )}
                      </div>
                    </div>

                    {previews.length > 0 && (
                      <div className="grid grid-cols-3 gap-2 mt-2">
                        {previews.map((src, idx) => (
                          <div key={idx} className="relative aspect-square">
                            <img
                              loading="lazy"
                              decoding="async"
                              src={src}
                              alt={`Foto ${idx + 1}`}
                              className="w-full h-full object-cover rounded-md border"
                            />
                            <button
                              type="button"
                              onClick={() => removeFotoNueva(idx)}
                              className="absolute top-1 right-1 h-6 w-6 rounded-full bg-destructive text-destructive-foreground flex items-center justify-center hover:bg-destructive/80"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Seccion>
              </div>
            </div>
          </div>

          <DialogFooter className="gap-2 px-4 sm:px-8 py-4 border-t border-border bg-card">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={loading}>
              {loading && <Loader2 className="h-4 w-4 animate-spin" />}
              {isEdit ? "Guardar cambios" : "Guardar reporte"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Tarjeta con título para agrupar campos relacionados */
function Seccion({
  icono: Icono, titulo, children,
}: { icono: React.ComponentType<{ className?: string }>; titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-lg border border-border bg-secondary/20 p-4 sm:p-5 space-y-4">
      <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        <Icono className="h-4 w-4" />
        {titulo}
      </h3>
      {children}
    </section>
  );
}

// ===== Bloque reutilizable: dejar un pendiente a un responsable =====
function BloquePendiente(props: {
  activo: boolean;
  onToggle: (v: boolean) => void;
  tipo: TipoPedidoPendiente;
  setTipo: (v: TipoPedidoPendiente) => void;
  descripcion: string;
  setDescripcion: (v: string) => void;
  responsable: string;
  setResponsable: (v: string) => void;
  vence: string;
  setVence: (v: string) => void;
  usuarios: { id: string; nombre: string; area: string }[];
}) {
  const { activo, onToggle, tipo, setTipo, descripcion, setDescripcion, responsable, setResponsable, vence, setVence, usuarios } = props;
  return (
    <div className="rounded-lg border border-warning/40 bg-warning/5 p-3 space-y-3">
      <button
        type="button"
        onClick={() => onToggle(!activo)}
        className="flex items-center gap-2 text-sm font-medium"
      >
        <span className={`h-4 w-4 rounded border flex items-center justify-center text-[10px] ${activo ? "bg-warning text-warning-foreground border-warning" : "border-input"}`}>
          {activo ? "✓" : ""}
        </span>
        🔔 Dejar un pendiente a un responsable
      </button>

      {activo && (
        <div className="space-y-3 pt-1">
          <p className="text-[11px] text-muted-foreground">
            Queda registrado como pendiente. Dirección y el responsable lo ven en el tablero de Pendientes, y se puede agendar en Calendar.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs">Tipo de pedido</Label>
              <Select value={tipo} onValueChange={(v) => setTipo(v as TipoPedidoPendiente)}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="material">📦 Falta material</SelectItem>
                  <SelectItem value="asistencia">🛟 Asistencia remota</SelectItem>
                  <SelectItem value="reparacion">🔧 Reparación / 3ro</SelectItem>
                  <SelectItem value="otro">📝 Otro</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Responsable</Label>
              <Select value={responsable || "sin"} onValueChange={(v) => setResponsable(v === "sin" ? "" : v)}>
                <SelectTrigger className="h-9"><SelectValue placeholder="¿A quién?" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="sin">— Sin asignar —</SelectItem>
                  {usuarios.map(u => (
                    <SelectItem key={u.id} value={u.id}>{u.nombre} ({u.area})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">¿Qué se necesita?</Label>
            <Textarea rows={2} placeholder="Ej: 2 cajas de UTP Cat6 para no frenar el tendido..." value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs">Vence el</Label>
            <Input type="date" value={vence} onChange={(e) => setVence(e.target.value)} className="h-9" />
          </div>
        </div>
      )}
    </div>
  );
}
