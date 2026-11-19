import { useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FileDown, Package, ShoppingCart, Loader2 } from "lucide-react";
import { formatDate, formatCurrency } from "@/lib/utils";
import type { Proveedor, CompraConRelaciones } from "@/types/database";
import { useProveedorDocs } from "./useProveedorDocs";
import { ExportarOcDialog } from "@/modules/compras/ExportarOcDialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proveedor: Proveedor | null;
}

const ESTADO_OC: Record<string, string> = {
  Solicitada: "bg-warning/15 text-warning border-warning/30",
  Aprobada: "bg-primary/15 text-primary border-primary/30",
  Parcial: "bg-primary/15 text-primary border-primary/30",
  Recibida: "bg-success/15 text-success border-success/30",
  Rechazada: "bg-destructive/15 text-destructive border-destructive/30",
  Cancelada: "bg-muted text-muted-foreground border-border",
};

export function ProveedorFichaDialog({ open, onOpenChange, proveedor }: Props) {
  const { ocs, ingresos } = useProveedorDocs(open ? proveedor?.id ?? null : null);
  const [ocExportar, setOcExportar] = useState<CompraConRelaciones | null>(null);

  if (!proveedor) return null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
          <div className="mb-2">
            <h2 className="text-xl font-bold">{proveedor.nombre}</h2>
            <p className="text-sm text-muted-foreground">
              {proveedor.proveedor_id}
              {proveedor.cuit ? ` · CUIT ${proveedor.cuit}` : ""}
            </p>
          </div>

          <Tabs defaultValue="resumen">
            <TabsList>
              <TabsTrigger value="resumen">Resumen</TabsTrigger>
              <TabsTrigger value="ocs">
                Órdenes de Compra{ocs.data ? ` (${ocs.data.length})` : ""}
              </TabsTrigger>
              <TabsTrigger value="ingresos">Mercadería ingresada</TabsTrigger>
            </TabsList>

            {/* ---- Resumen ---- */}
            <TabsContent value="resumen" className="space-y-2 pt-3 text-sm">
              <Dato label="Contacto" valor={proveedor.contacto} />
              <Dato label="Email" valor={proveedor.email} />
              <Dato label="Teléfono" valor={proveedor.telefono} />
              <Dato label="Dirección" valor={proveedor.direccion} />
              {proveedor.notas && (
                <div className="pt-2">
                  <p className="text-muted-foreground text-xs">Notas</p>
                  <p>{proveedor.notas}</p>
                </div>
              )}
            </TabsContent>

            {/* ---- Órdenes de Compra ---- */}
            <TabsContent value="ocs" className="pt-3">
              {ocs.isLoading ? (
                <Cargando />
              ) : (ocs.data ?? []).length === 0 ? (
                <Vacio icon={ShoppingCart} texto="Este proveedor no tiene órdenes de compra." />
              ) : (
                <div className="space-y-2">
                  {ocs.data!.map((oc) => (
                    <div
                      key={oc.id}
                      className="flex items-center justify-between gap-3 rounded-lg border p-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold">{oc.compra_id}</span>
                          <Badge
                            variant="outline"
                            className={ESTADO_OC[oc.estado] ?? ""}
                          >
                            {oc.estado}
                          </Badge>
                        </div>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {formatDate(oc.fecha_solicitud)}
                          {oc.obra ? ` · ${oc.obra.obra_id}` : ""}
                          {oc.total_estimado != null
                            ? ` · ${formatCurrency(oc.total_estimado, oc.moneda)}`
                            : ""}
                        </p>
                      </div>
                      <Button
                        variant="outline"
                        size="sm"
                        className="shrink-0"
                        onClick={() => setOcExportar(oc)}
                      >
                        <FileDown className="h-4 w-4 mr-1" /> PDF
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>

            {/* ---- Mercadería ingresada ---- */}
            <TabsContent value="ingresos" className="pt-3">
              {ingresos.isLoading ? (
                <Cargando />
              ) : (ingresos.data ?? []).length === 0 ? (
                <Vacio icon={Package} texto="No se registró mercadería ingresada desde este proveedor." />
              ) : (
                <div className="space-y-2">
                  {ingresos.data!.map((m: any) => (
                    <div key={m.id} className="rounded-lg border p-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-sm">
                          {m.item?.descripcion ?? "—"}
                        </span>
                        <span className="text-sm font-semibold shrink-0">
                          {m.cantidad} {m.item?.unidad ?? ""}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        {formatDate(m.fecha)}
                        {m.item?.item_id ? ` · ${m.item.item_id}` : ""}
                        {m.oc_codigo ? ` · ${m.oc_codigo}` : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </TabsContent>
          </Tabs>
        </DialogContent>
      </Dialog>

      {/* Reusa el diálogo de exportación de OC ya existente */}
      <ExportarOcDialog
        open={!!ocExportar}
        onOpenChange={(o) => !o && setOcExportar(null)}
        compra={ocExportar}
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
