import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Loader2, CheckCircle, Package, Building2, FileText } from "lucide-react";
import { toast } from "sonner";
import { usePresupuesto, useCambiarEstadoPresupuesto, useVincularRemito, useVincularObra } from "./usePresupuestos";
import { useCrearRemito } from "@/modules/remitos/useRemitos";
import { useCrearObra } from "@/modules/obras/useObras";
import { subtotalItem, calcularTotales } from "./calculos";
import { formatCurrency } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presupuestoId: string | null;
}

/**
 * Flujo de confirmación de un presupuesto:
 *  - marca el presupuesto como Confirmado
 *  - opcional: genera un remito de los materiales en stock (sin mano de obra)
 *  - opcional: crea una obra a nombre del cliente con los ítems en el alcance
 */
export function ConfirmarPresupuestoDialog({ open, onOpenChange, presupuestoId }: Props) {
  const { data: p, isLoading } = usePresupuesto(open ? presupuestoId : null);
  const cambiarEstado = useCambiarEstadoPresupuesto();
  const crearRemito = useCrearRemito();
  const crearObra = useCrearObra();
  const vincularRemito = useVincularRemito();
  const vincularObra = useVincularObra();

  const [genRemito, setGenRemito] = useState(true);
  const [genObra, setGenObra] = useState(true);
  const [descontarStock, setDescontarStock] = useState(false);
  const [nombreObra, setNombreObra] = useState("");
  // ítems seleccionados para el remito (por id de presupuesto_item)
  const [seleccion, setSeleccion] = useState<Record<string, boolean>>({});
  const [procesando, setProcesando] = useState(false);

  const items = p?.items ?? [];

  // Materiales remitibles: con item_id (stock), que no sean mano de obra y no estén ya remitidos
  const remitibles = useMemo(
    () => items.filter((it) => it.item_id && !it.es_mano_obra && !it.remitido),
    [items],
  );

  useEffect(() => {
    if (!open || !p) return;
    setGenRemito(remitibles.length > 0);
    setGenObra(!p.obra_id); // si ya tiene obra, no re-crear por defecto
    setDescontarStock(false);
    setNombreObra(p.cliente?.nombre ? `Obra ${p.cliente.nombre}` : `Obra ${p.presupuesto_id}`);
    // preseleccionar los que tengan stock suficiente
    const sel: Record<string, boolean> = {};
    for (const it of remitibles) {
      const stock = it.item?.stock_disponible ?? 0;
      sel[it.id] = stock >= it.cantidad && stock > 0;
    }
    setSeleccion(sel);
  }, [open, p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (open && !isLoading && !p) {
    return null;
  }

  const totales = p ? calcularTotales(p, items) : null;
  const moneda = (p?.moneda ?? "ARS") as "ARS" | "USD";

  const itemsSeleccionados = remitibles.filter((it) => seleccion[it.id]);

  const handleConfirmar = async () => {
    if (!p) return;
    setProcesando(true);
    try {
      // 1) marcar confirmado
      await cambiarEstado.mutateAsync({ id: p.id, estado: "Confirmado" });

      // 2) crear obra (opcional)
      if (genObra) {
        // Volcar los ítems al alcance técnico (texto)
        const lineas = items.map((it) =>
          `• ${it.cantidad} ${it.unidad ?? "ud."} — ${it.descripcion}${it.es_mano_obra ? " (mano de obra)" : ""}`
        );
        const alcance = [
          `Generada desde el presupuesto ${p.presupuesto_id}.`,
          "",
          "Ítems:",
          ...lineas,
        ].join("\n");
        // Monto: total con IVA del presupuesto (en ARS si hay TC, si no en su moneda)
        const montoBase = totales?.totalConIva ?? 0;
        const monto = moneda === "USD" && p.tc_billete ? montoBase * p.tc_billete : montoBase;

        const obra = await crearObra.mutateAsync({
          cliente_id: p.cliente_id,
          nombre_obra: nombreObra.trim() || `Obra ${p.presupuesto_id}`,
          alcance_tecnico: alcance,
          presupuesto: monto,
          observaciones: `Creada automáticamente desde ${p.presupuesto_id}.`,
        });
        await vincularObra.mutateAsync({ presupuestoId: p.id, obraId: (obra as any).id });
      }

      // 3) crear remito (opcional) con los materiales seleccionados
      if (genRemito && itemsSeleccionados.length > 0) {
        const rem = await crearRemito.mutateAsync({
          obra_id: null,
          cliente_id: p.cliente_id,
          observaciones: `Entrega de materiales del presupuesto ${p.presupuesto_id}.`,
          descontar_stock: descontarStock,
          items: itemsSeleccionados.map((it) => ({
            item_id: it.item_id,
            descripcion_libre: null,
            unidad: it.unidad,
            cantidad: it.cantidad,
          })),
        });
        await vincularRemito.mutateAsync({
          presupuestoId: p.id,
          remitoId: (rem as any).id,
          itemIds: itemsSeleccionados.map((it) => it.id),
        });
      }

      const partes = ["Presupuesto confirmado"];
      if (genObra) partes.push("obra creada");
      if (genRemito && itemsSeleccionados.length > 0) partes.push("remito generado");
      toast.success(partes.join(" · "));
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error al confirmar: " + e.message);
    } finally {
      setProcesando(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !procesando && onOpenChange(o)}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        {isLoading || !p ? (
          <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin" /></div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-1">
              <CheckCircle className="h-5 w-5 text-success" />
              <h2 className="text-xl font-bold">Confirmar {p.presupuesto_id}</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              {p.cliente?.nombre ?? "—"} · {formatCurrency(totales?.totalConIva ?? 0, moneda)}
            </p>

            {/* ---- Crear obra ---- */}
            <div className="border rounded-lg p-3 mb-3">
              <label className="flex items-center gap-2 font-medium">
                <input type="checkbox" checked={genObra}
                  onChange={(e) => setGenObra(e.target.checked)} />
                <Building2 className="h-4 w-4 text-primary" />
                Crear obra desde este presupuesto
              </label>
              {p.obra_id && (
                <p className="text-xs text-warning mt-1 pl-6">
                  Este presupuesto ya tiene una obra vinculada; si tildás, se crea otra.
                </p>
              )}
              {genObra && (
                <div className="mt-2 pl-6">
                  <Label className="text-xs">Nombre de la obra</Label>
                  <Input value={nombreObra} onChange={(e) => setNombreObra(e.target.value)} />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Los ítems del presupuesto se vuelcan al alcance técnico de la obra.
                  </p>
                </div>
              )}
            </div>

            {/* ---- Generar remito ---- */}
            <div className="border rounded-lg p-3 mb-3">
              <label className="flex items-center gap-2 font-medium">
                <input type="checkbox" checked={genRemito}
                  onChange={(e) => setGenRemito(e.target.checked)}
                  disabled={remitibles.length === 0} />
                <FileText className="h-4 w-4 text-primary" />
                Generar remito de materiales
              </label>
              {remitibles.length === 0 ? (
                <p className="text-xs text-muted-foreground mt-1 pl-6">
                  No hay materiales de stock remitibles (la mano de obra no se remite).
                </p>
              ) : genRemito && (
                <div className="mt-2 pl-6 space-y-1.5">
                  <p className="text-[11px] text-muted-foreground">
                    Elegí qué materiales entrar al remito. Preseleccioné los que tienen stock suficiente.
                  </p>
                  {remitibles.map((it) => {
                    const stock = it.item?.stock_disponible ?? 0;
                    const falta = stock < it.cantidad;
                    return (
                      <label key={it.id} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={!!seleccion[it.id]}
                          onChange={(e) => setSeleccion((s) => ({ ...s, [it.id]: e.target.checked }))} />
                        <Package className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="flex-1 min-w-0 truncate">{it.descripcion}</span>
                        <span className="text-xs text-muted-foreground shrink-0">
                          {it.cantidad} {it.unidad}
                        </span>
                        <Badge variant="outline" className={falta
                          ? "bg-warning/15 text-warning border-warning/30"
                          : "bg-success/15 text-success border-success/30"}>
                          stock {stock}
                        </Badge>
                      </label>
                    );
                  })}
                  <label className="flex items-center gap-2 text-xs mt-2 pt-2 border-t">
                    <input type="checkbox" checked={descontarStock}
                      onChange={(e) => setDescontarStock(e.target.checked)} />
                    Descontar del stock al generar el remito (genera movimientos de retiro)
                  </label>
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t pt-3">
              <Button variant="outline" onClick={() => onOpenChange(false)} disabled={procesando}>
                Cancelar
              </Button>
              <Button onClick={handleConfirmar} disabled={procesando}>
                {procesando && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
                Confirmar presupuesto
              </Button>
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
