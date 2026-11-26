import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, FileText, Package } from "lucide-react";
import { toast } from "sonner";
import { usePresupuesto, useVincularRemito } from "./usePresupuestos";
import { useCrearRemito } from "@/modules/remitos/useRemitos";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presupuestoId: string | null;
}

/**
 * Genera un remito de los materiales de un presupuesto que todavía no se
 * remitieron. Sirve para entregar en tandas: lo que hay en stock ahora y,
 * más adelante, lo que ingresa de las OC de faltantes.
 */
export function RemitirMaterialesDialog({ open, onOpenChange, presupuestoId }: Props) {
  const { data: p, isLoading } = usePresupuesto(open ? presupuestoId : null);
  const crearRemito = useCrearRemito();
  const vincularRemito = useVincularRemito();

  const [seleccion, setSeleccion] = useState<Record<string, boolean>>({});
  const [descontarStock, setDescontarStock] = useState(false);
  const [procesando, setProcesando] = useState(false);

  const items = p?.items ?? [];

  // Pendientes de remitir: material de stock, no mano de obra, no remitido
  const pendientes = useMemo(
    () => items.filter((it) => it.item_id && !it.es_mano_obra && !it.remitido),
    [items],
  );

  useEffect(() => {
    if (!open || !p) return;
    setDescontarStock(false);
    // preseleccionar los que tienen stock suficiente
    const sel: Record<string, boolean> = {};
    for (const it of pendientes) {
      const stock = it.item?.stock_disponible ?? 0;
      sel[it.id] = stock >= it.cantidad && stock > 0;
    }
    setSeleccion(sel);
  }, [open, p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (open && !isLoading && !p) return null;

  const seleccionados = pendientes.filter((it) => seleccion[it.id]);

  const handleRemitir = async () => {
    if (!p) return;
    if (seleccionados.length === 0) { toast.error("Elegí al menos un material"); return; }
    setProcesando(true);
    try {
      const rem = await crearRemito.mutateAsync({
        obra_id: p.obra_id ?? null,
        cliente_id: p.cliente_id,
        observaciones: `Entrega de materiales del presupuesto ${p.presupuesto_id}.`,
        descontar_stock: descontarStock,
        items: seleccionados.map((it) => ({
          item_id: it.item_id, descripcion_libre: null, unidad: it.unidad, cantidad: it.cantidad,
        })),
      });
      await vincularRemito.mutateAsync({
        presupuestoId: p.id,
        remitoId: (rem as any).id,
        itemIds: seleccionados.map((it) => it.id),
      });
      toast.success(`Remito generado con ${seleccionados.length} material(es)`);
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    } finally {
      setProcesando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !procesando && onOpenChange(o)}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
        {isLoading || !p ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-1">
              <FileText className="h-5 w-5 text-primary" />
              <h2 className="text-xl font-bold">Remitir materiales · {p.presupuesto_id}</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-3">
              {p.cliente?.nombre ?? "—"}
            </p>

            {pendientes.length === 0 ? (
              <div className="py-8 text-center text-muted-foreground">
                <p>No quedan materiales por remitir de este presupuesto.</p>
              </div>
            ) : (
              <>
                <p className="text-[11px] text-muted-foreground mb-2">
                  Estos son los materiales que todavía no remitiste. Preseleccioné los que tienen
                  stock suficiente; podés remitir otros igual (p. ej. si entregás aunque no figure en stock).
                </p>
                <div className="space-y-1.5 mb-3">
                  {pendientes.map((it) => {
                    const stock = it.item?.stock_disponible ?? 0;
                    const falta = stock < it.cantidad;
                    return (
                      <label key={it.id} className="flex items-start gap-2 text-sm rounded-md border p-2">
                        <input type="checkbox" className="mt-1 shrink-0" checked={!!seleccion[it.id]}
                          onChange={(e) => setSeleccion((s) => ({ ...s, [it.id]: e.target.checked }))} />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start gap-2">
                            <Package className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-0.5" />
                            <span className="break-words">{it.descripcion}</span>
                          </div>
                          <div className="flex items-center gap-2 mt-1 pl-5 flex-wrap">
                            <span className="text-xs text-muted-foreground">{it.cantidad} {it.unidad}</span>
                            <Badge variant="outline" className={falta
                              ? "bg-warning/15 text-warning border-warning/30"
                              : "bg-success/15 text-success border-success/30"}>
                              stock {stock}
                            </Badge>
                          </div>
                        </div>
                      </label>
                    );
                  })}
                </div>
                <label className="flex items-center gap-2 text-xs mb-3">
                  <input type="checkbox" checked={descontarStock}
                    onChange={(e) => setDescontarStock(e.target.checked)} />
                  Descontar del stock al generar el remito (genera movimientos de retiro)
                </label>
              </>
            )}

            <div className="flex justify-end gap-2 border-t pt-3">
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={procesando}>
                Cerrar
              </Button>
              {pendientes.length > 0 && (
                <Button onClick={handleRemitir} disabled={procesando || seleccionados.length === 0}>
                  {procesando && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                  Generar remito ({seleccionados.length})
                </Button>
              )}
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
