import { useState } from "react";
import { Briefcase, User, Calendar, Camera } from "lucide-react";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Lightbox } from "@/components/ui/lightbox";
import { formatDate } from "@/lib/utils";
import type { ReporteConRelaciones } from "@/types/database";
import { FotoThumb } from "@/components/FotoThumb";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  reporte: ReporteConRelaciones | null;
}

export function ReporteDetalle({ open, onOpenChange, reporte }: Props) {
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  if (!reporte) return null;

  const fotos = reporte.fotos ?? [];
  const lightboxImages = fotos
    .filter(f => f.url)
    .map(f => ({
      url: f.url as string,
      caption: f.caption ?? null,
    }));

  const isLightboxOpen = lightboxIndex !== null;

  return (
    <>
      <Dialog open={open && !isLightboxOpen} onOpenChange={(o) => { if (!isLightboxOpen) onOpenChange(o); }}>
        <DialogContent className="w-[calc(100vw-1rem)] sm:w-auto sm:max-w-3xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
          <DialogHeader>
            <DialogTitle>{reporte.reporte_id}</DialogTitle>
            <DialogDescription>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs mt-1">
                <span className="flex items-center gap-1"><Calendar className="h-3 w-3" />{formatDate(reporte.fecha)}</span>
                {reporte.obra && (
                  <span className="flex items-center gap-1">
                    <Briefcase className="h-3 w-3" />
                    {reporte.obra.obra_id} {reporte.obra.nombre_obra && `· ${reporte.obra.nombre_obra}`}
                  </span>
                )}
                {reporte.tecnico && (
                  <span className="flex items-center gap-1">
                    <User className="h-3 w-3" />
                    {reporte.tecnico.nombre}
                  </span>
                )}
              </div>
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            {/* Badge de tipo + contacto en sitio */}
            {reporte.tipo && reporte.tipo !== "general" && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-primary/15 text-primary border border-primary/30">
                  {reporte.tipo === "actuacion" ? "🔧 Actuación técnica" : "🏗️ Avance de obra"}
                </span>
                {reporte.contacto_sitio && (
                  <span className="text-xs text-muted-foreground">Contacto: {reporte.contacto_sitio}</span>
                )}
              </div>
            )}

            {/* ===== Actuación técnica ===== */}
            {reporte.tipo === "actuacion" && (
              <div className="space-y-3">
                <Campo titulo="⚠️ Falla reportada" valor={reporte.falla_reportada} />
                <Campo titulo="🔍 Causa encontrada" valor={reporte.causa_encontrada} />
                <Campo titulo="🛠️ Trabajo realizado" valor={reporte.trabajos_realizados} />
                <Campo titulo="📍 Ubicación exacta" valor={reporte.ubicacion_exacta} />
                <Campo titulo="📦 Materiales usados" valor={reporte.materiales_usados} />
                <Campo titulo="✅ Pruebas / Mediciones" valor={reporte.pruebas_mediciones} />
                {reporte.estado_final && (
                  <div>
                    <h3 className="text-sm font-semibold mb-1">📌 Estado final</h3>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium border ${
                      reporte.estado_final === "resuelto" ? "bg-success/15 text-success border-success/30"
                      : reporte.estado_final === "provisorio" ? "bg-warning/15 text-warning border-warning/30"
                      : "bg-destructive/15 text-destructive border-destructive/30"}`}>
                      {reporte.estado_final === "resuelto" ? "Resuelto 100%" : reporte.estado_final === "provisorio" ? "Provisorio" : "Pendiente"}
                    </span>
                  </div>
                )}
                {(reporte.foto_antes || reporte.foto_despues || reporte.foto_etiquetas) && (
                  <div>
                    <h3 className="text-sm font-semibold mb-1">📸 Fotos adjuntas</h3>
                    <div className="flex gap-2 text-xs">
                      {reporte.foto_antes && <span className="px-2 py-0.5 rounded-full bg-muted">Antes</span>}
                      {reporte.foto_despues && <span className="px-2 py-0.5 rounded-full bg-muted">Después</span>}
                      {reporte.foto_etiquetas && <span className="px-2 py-0.5 rounded-full bg-muted">Etiquetas</span>}
                    </div>
                  </div>
                )}
                <Campo titulo="💡 Observaciones / Pendientes" valor={reporte.pendientes} />
              </div>
            )}

            {/* ===== Avance de obra ===== */}
            {reporte.tipo === "avance" && (
              <div className="space-y-3">
                <Campo titulo="🏢 Sector" valor={reporte.sector} />
                <div className="text-xs font-semibold text-primary">📈 Avance del día</div>
                <Campo titulo="Canalización" valor={reporte.avance_canalizacion} />
                <Campo titulo="Tendido" valor={reporte.avance_tendido} />
                <Campo titulo="Conectorización / Montaje" valor={reporte.avance_conectorizacion} />
                {reporte.pct_avance != null && (
                  <div>
                    <h3 className="text-sm font-semibold mb-1">% Avance del sector</h3>
                    <p className="text-sm">{reporte.pct_avance}%</p>
                  </div>
                )}
                <div className="text-xs font-semibold text-primary">🚧 Desvíos y bloqueos</div>
                <Campo titulo="Cambios s/plano" valor={reporte.cambios_plano} />
                <Campo titulo="Demoras / Impedimentos" valor={reporte.demoras_impedimentos} />
                <div className="text-xs font-semibold text-primary">📦 Materiales y próxima jornada</div>
                <Campo titulo="Consumo relevante hoy" valor={reporte.materiales_usados} />
                <Campo titulo="Faltantes urgentes (48 hs)" valor={reporte.faltantes_urgentes} />
                <Campo titulo="Objetivo de mañana" valor={reporte.objetivo_manana} />
                {reporte.sector_limpio != null && (
                  <div>
                    <h3 className="text-sm font-semibold mb-1">🧹 Sector limpio y acopiado</h3>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium border ${reporte.sector_limpio ? "bg-success/15 text-success border-success/30" : "bg-destructive/15 text-destructive border-destructive/30"}`}>
                      {reporte.sector_limpio ? "Sí" : "No"}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* ===== General (formato anterior) ===== */}
            {(!reporte.tipo || reporte.tipo === "general") && (
              <>
                {reporte.descripcion && (
                  <div>
                    <h3 className="text-sm font-semibold mb-1">Descripción general</h3>
                    <p className="text-sm whitespace-pre-wrap">{reporte.descripcion}</p>
                  </div>
                )}
                {reporte.trabajos_realizados && (
                  <div>
                    <h3 className="text-sm font-semibold mb-1">Trabajos realizados</h3>
                    <p className="text-sm whitespace-pre-wrap">{reporte.trabajos_realizados}</p>
                  </div>
                )}
                {reporte.pendientes && (
                  <div>
                    <h3 className="text-sm font-semibold mb-1">Observaciones / Pendientes</h3>
                    <p className="text-sm whitespace-pre-wrap">{reporte.pendientes}</p>
                  </div>
                )}
              </>
            )}

            {reporte.fotos && reporte.fotos.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold mb-2 flex items-center gap-2">
                  <Camera className="h-4 w-4" />
                  Fotos ({reporte.fotos.length})
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {reporte.fotos.map((f, idx) => (
                    <button
                      key={f.id}
                      onClick={() => setLightboxIndex(idx)}
                      className="aspect-square rounded-md overflow-hidden border hover:border-primary transition-colors"
                    >
                      <FotoThumb
                        thumbUrl={(f as any).thumb_url}
                        url={f.url}
                        alt={f.caption ?? ""}
                        className="w-full h-full hover:scale-105 transition-transform"
                      />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Lightbox
        images={lightboxImages}
        initialIndex={lightboxIndex ?? 0}
        open={lightboxIndex !== null}
        onClose={() => setLightboxIndex(null)}
      />
    </>
  );
}

/** Muestra un campo título + valor solo si el valor tiene contenido. */
function Campo({ titulo, valor }: { titulo: string; valor: string | null | undefined }) {
  if (!valor) return null;
  return (
    <div>
      <h3 className="text-sm font-semibold mb-1">{titulo}</h3>
      <p className="text-sm whitespace-pre-wrap">{valor}</p>
    </div>
  );
}
