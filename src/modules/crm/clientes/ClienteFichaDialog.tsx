import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FileDown, FileText, Building2, ClipboardList, Loader2, CheckCircle, Clock, XCircle, Receipt } from "lucide-react";
import { formatDate } from "@/lib/utils";
import type { Cliente, RemitoConRelaciones, EstadoPresupuesto } from "@/types/database";
import { useClienteDocs } from "./useClienteDocs";
import { RemitoExportarDialog } from "@/modules/remitos/RemitoExportarDialog";
import { ObraDetalle } from "@/modules/obras/ObraDetalle";
import { usePresupuestos } from "@/modules/presupuestos/usePresupuestos";
import { PresupuestoDialog } from "@/modules/presupuestos/PresupuestoDialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cliente: Cliente | null;
}

const ESTADO_OBRA: Record<string, string> = {
  "En ejecucion": "bg-success/15 text-success border-success/30",
  "Pendiente OIO": "bg-warning/15 text-warning border-warning/30",
  "Para cierre": "bg-primary/15 text-primary border-primary/30",
  "Cerrada": "bg-muted text-muted-foreground border-border",
  "Cancelada": "bg-destructive/15 text-destructive border-destructive/30",
};

const ESTADO_PRES: Record<EstadoPresupuesto, { cls: string; icon: any }> = {
  Pendiente: { cls: "bg-warning/15 text-warning border-warning/30", icon: Clock },
  Confirmado: { cls: "bg-success/15 text-success border-success/30", icon: CheckCircle },
  Rechazado: { cls: "bg-destructive/15 text-destructive border-destructive/30", icon: XCircle },
};

export function ClienteFichaDialog({ open, onOpenChange, cliente }: Props) {
  const { obras, remitos, reportes } = useClienteDocs(open ? cliente?.id ?? null : null);
  const { data: presupuestos = [], isLoading: presuLoading } = usePresupuestos(
    cliente?.id ?? undefined,
    open && !!cliente?.id
  );
  const [remitoExportar, setRemitoExportar] = useState<RemitoConRelaciones | null>(null);
  const [obraDetalle, setObraDetalle] = useState<string | null>(null);
  const [presupuestoEditar, setPresupuestoEditar] = useState<string | null>(null);

  if (!cliente) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <div className="mb-2">
            <h2 className="text-xl font-bold">{cliente.nombre}</h2>
            <p className="text-sm text-muted-foreground">
              {cliente.cliente_id}
              {cliente.cuit ? ` · CUIT ${cliente.cuit}` : ""}
            </p>
          </div>

          <Tabs defaultValue="resumen">
            <TabsList>
              <TabsTrigger value="resumen">Resumen</TabsTrigger>
              <TabsTrigger value="obras">
                Obras{obras.data ? ` (${obras.data.length})` : ""}
              </TabsTrigger>
              <TabsTrigger value="remitos">
                Remitos{remitos.data ? ` (${remitos.data.length})` : ""}
              </TabsTrigger>
              <TabsTrigger value="presupuestos">
                Presupuestos{presupuestos.length ? ` (${presupuestos.length})` : ""}
              </TabsTrigger>
              <TabsTrigger value="reportes">Reportes</TabsTrigger>
            </TabsList>

            {/* ---- Resumen ---- */}
            <TabsContent value="resumen" className="space-y-2 pt-3 text-sm">
              <Dato label="Contacto" valor={cliente.contacto} />
              <Dato label="Email" valor={cliente.email} />
              <Dato label="Teléfono" valor={cliente.telefono} />
              <Dato label="Dirección" valor={cliente.direccion} />
              {cliente.notas && (
                <div className="pt-2">
                  <p className="text-muted-foreground text-xs">Notas</p>
                  <p>{cliente.notas}</p>
                </div>
              )}
            </TabsContent>

            {/* ---- Obras ---- */}
            <TabsContent value="obras" className="pt-3">
              {obras.isLoading ? (
                <Cargando />
              ) : (obras.data ?? []).length === 0 ? (
                <Vacio icon={Building2} texto="Este cliente no tiene obras." />
              ) : (
                <div className="space-y-2">
                  {obras.data!.map((o: any) => (
                    <button
                      key={o.id}
                      onClick={() => setObraDetalle(o.id)}
                      className="w-full text-left flex items-center justify-between gap-3 rounded-lg border p-3 hover:border-primary/50 transition-colors"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold">{o.obra_id}</span>
                          <Badge variant="outline" className={ESTADO_OBRA[o.estado] ?? ""}>
                            {o.estado}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">
                          {o.nombre_obra ?? o.sitio ?? "—"}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* ---- Remitos ---- */}
            <TabsContent value="remitos" className="pt-3">
              {remitos.isLoading ? (
                <Cargando />
              ) : (remitos.data ?? []).length === 0 ? (
                <Vacio icon={FileText} texto="Este cliente no tiene remitos." />
              ) : (
                <div className="space-y-2">
                  {remitos.data!.map((r) => {
                    const firmado = r.firma_estado === "firmado";
                    return (
                      <div
                        key={r.id}
                        className="flex items-center justify-between gap-3 rounded-lg border p-3"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold">{r.remito_id}</span>
                            {firmado ? (
                              <Badge variant="outline" className="bg-success/15 text-success border-success/30">
                                <CheckCircle className="h-3 w-3 mr-1" /> Firmado
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="bg-warning/15 text-warning border-warning/30">
                                <Clock className="h-3 w-3 mr-1" /> Pendiente
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {formatDate(r.fecha)}
                            {r.obra ? ` · ${r.obra.obra_id}` : ""}
                            {firmado && r.firma_nombre ? ` · ${r.firma_nombre}` : ""}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          className="shrink-0"
                          onClick={() => setRemitoExportar(r)}
                        >
                          <FileDown className="h-4 w-4 mr-1" /> PDF
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {/* ---- Presupuestos ---- */}
            <TabsContent value="presupuestos" className="pt-3">
              {presuLoading ? (
                <Cargando />
              ) : presupuestos.length === 0 ? (
                <Vacio icon={Receipt} texto="Este cliente no tiene presupuestos." />
              ) : (
                <div className="space-y-2">
                  {presupuestos.map((p) => {
                    const badge = ESTADO_PRES[p.estado];
                    const Icon = badge.icon;
                    return (
                      <button
                        key={p.id}
                        onClick={() => setPresupuestoEditar(p.id)}
                        className="w-full text-left flex items-center justify-between gap-3 rounded-lg border p-3 hover:border-primary/50 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-semibold">{p.presupuesto_id}</span>
                            <Badge variant="outline" className={badge.cls}>
                              <Icon className="h-3 w-3 mr-1" /> {p.estado}
                            </Badge>
                            <Badge variant="outline">{p.moneda}</Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {formatDate(p.fecha)}
                            {p.creador?.nombre ? ` · ${p.creador.nombre}` : ""}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </TabsContent>

            {/* ---- Reportes ---- */}
            <TabsContent value="reportes" className="pt-3">
              {reportes.isLoading ? (
                <Cargando />
              ) : (reportes.data ?? []).length === 0 ? (
                <Vacio icon={ClipboardList} texto="No hay reportes en las obras de este cliente." />
              ) : (
                <div className="space-y-2">
                  {reportes.data!.map((rep: any) => (
                    <button
                      key={rep.id}
                      onClick={() => rep.obra?.id && setObraDetalle(rep.obra.id)}
                      className="w-full text-left rounded-lg border p-3 hover:border-primary/50 transition-colors"
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-semibold">{rep.reporte_id}</span>
                        {rep.obra && (
                          <span className="text-xs text-muted-foreground">{rep.obra.obra_id}</span>
                        )}
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {formatDate(rep.fecha)}
                        {rep.tecnico?.nombre ? ` · ${rep.tecnico.nombre}` : ""}
                      </p>
                      {rep.descripcion && (
                        <p className="text-sm mt-1 line-clamp-2">{rep.descripcion}</p>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Reusa diálogos existentes */}
      <RemitoExportarDialog
        open={!!remitoExportar}
        onOpenChange={(o) => !o && setRemitoExportar(null)}
        remito={remitoExportar}
      />
      <ObraDetalle
        open={!!obraDetalle}
        onOpenChange={(o) => !o && setObraDetalle(null)}
        obraId={obraDetalle}
      />
      <PresupuestoDialog
        open={!!presupuestoEditar}
        onOpenChange={(o) => !o && setPresupuestoEditar(null)}
        presupuestoId={presupuestoEditar}
      />
    </>
  );
}

function Dato({ label, valor }: { label: string; valor?: string | null }) {
  if (!valor) return null;
  return (
    <div className="flex gap-2">
      <span className="text-muted-foreground w-24 shrink-0">{label}</span>
      <span>{valor}</span>
    </div>
  );
}

function Cargando() {
  return (
    <div className="flex items-center justify-center py-8 text-muted-foreground">
      <Loader2 className="h-5 w-5 animate-spin" />
    </div>
  );
}

function Vacio({ icon: Icon, texto }: { icon: any; texto: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
      <Icon className="h-8 w-8 mb-2 opacity-40" />
      <p className="text-sm">{texto}</p>
    </div>
  );
}
