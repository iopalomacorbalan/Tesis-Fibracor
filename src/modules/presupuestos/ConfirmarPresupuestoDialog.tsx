import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Loader2, CheckCircle, Package, Building2, FileText, ShoppingCart } from "lucide-react";
import { toast } from "sonner";
import { usePresupuesto, useCambiarEstadoPresupuesto, useVincularRemito, useVincularObra } from "./usePresupuestos";
import { useCrearRemito } from "@/modules/remitos/useRemitos";
import { useCrearObra } from "@/modules/obras/useObras";
import { useCrearCompra } from "@/modules/compras/useCompras";
import { useProveedores } from "@/modules/crm/proveedores/useProveedores";
import { calcularTotales } from "./calculos";
import { formatCurrency } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presupuestoId: string | null;
}

/** Estado editable de un faltante a comprar. */
interface FilaCompra {
  presupuestoItemId: string;
  itemId: string;
  descripcion: string;
  unidad: string;
  cantidadComprar: number;
  precio: number;
  proveedorId: string | null;
  incluir: boolean;
}

/**
 * Flujo de confirmación de un presupuesto:
 *  - marca el presupuesto como Confirmado
 *  - opcional: crea una obra con los ítems en el alcance
 *  - opcional: genera un remito de los materiales en stock (sin mano de obra)
 *  - opcional: genera órdenes de compra de los faltantes (una OC por proveedor)
 */
export function ConfirmarPresupuestoDialog({ open, onOpenChange, presupuestoId }: Props) {
  const { data: p, isLoading } = usePresupuesto(open ? presupuestoId : null);
  const { data: proveedores = [] } = useProveedores();
  const cambiarEstado = useCambiarEstadoPresupuesto();
  const crearRemito = useCrearRemito();
  const crearObra = useCrearObra();
  const crearCompra = useCrearCompra();
  const vincularRemito = useVincularRemito();
  const vincularObra = useVincularObra();

  const [genRemito, setGenRemito] = useState(true);
  const [genObra, setGenObra] = useState(true);
  const [genCompras, setGenCompras] = useState(true);
  const [descontarStock, setDescontarStock] = useState(false);
  const [nombreObra, setNombreObra] = useState("");
  const [seleccion, setSeleccion] = useState<Record<string, boolean>>({});
  const [compras, setCompras] = useState<FilaCompra[]>([]);
  const [procesando, setProcesando] = useState(false);

  const items = p?.items ?? [];

  // Materiales remitibles: con item_id (stock), que no sean mano de obra y no estén ya remitidos
  const remitibles = useMemo(
    () => items.filter((it) => it.item_id && !it.es_mano_obra && !it.remitido),
    [items],
  );

  // Faltantes: materiales de stock (no mano de obra) cuyo stock no alcanza la cantidad cotizada
  const faltantes = useMemo(
    () => items.filter((it) => {
      if (!it.item_id || it.es_mano_obra) return false;
      const stock = it.item?.stock_disponible ?? 0;
      return stock < it.cantidad;
    }),
    [items],
  );

  useEffect(() => {
    if (!open || !p) return;
    setGenRemito(remitibles.length > 0);
    setGenObra(!p.obra_id);
    setGenCompras(faltantes.length > 0);
    setDescontarStock(false);
    setNombreObra(p.cliente?.nombre ? `Obra ${p.cliente.nombre}` : `Obra ${p.presupuesto_id}`);

    // Remito: preseleccionar los que tengan stock suficiente
    const sel: Record<string, boolean> = {};
    for (const it of remitibles) {
      const stock = it.item?.stock_disponible ?? 0;
      sel[it.id] = stock >= it.cantidad && stock > 0;
    }
    setSeleccion(sel);

    // Compras: una fila por faltante, cantidad = diferencia, proveedor principal del ítem
    setCompras(faltantes.map((it) => {
      const stock = it.item?.stock_disponible ?? 0;
      const falta = Math.max(it.cantidad - stock, 0);
      return {
        presupuestoItemId: it.id,
        itemId: it.item_id as string,
        descripcion: it.descripcion,
        unidad: it.unidad ?? "ud.",
        cantidadComprar: falta,
        precio: it.item?.precio_costo ?? 0,
        proveedorId: it.item?.proveedor_principal_id ?? null,
        incluir: true,
      };
    }));
  }, [open, p?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (open && !isLoading && !p) return null;

  const totales = p ? calcularTotales(p, items) : null;
  const moneda = (p?.moneda ?? "ARS") as "ARS" | "USD";

  const itemsSeleccionados = remitibles.filter((it) => seleccion[it.id]);
  const comprasIncluidas = compras.filter((c) => c.incluir && c.cantidadComprar > 0);

  const provOptions = useMemo(
    () => proveedores.map((pr) => ({ value: pr.id, label: pr.nombre, searchText: pr.cuit ?? "" })),
    [proveedores],
  );
  // Agrupar compras incluidas por proveedor (para avisar cuántas OC saldrán)
  const gruposProv = useMemo(() => {
    const m = new Map<string, FilaCompra[]>();
    for (const c of comprasIncluidas) {
      const key = c.proveedorId ?? "__sin__";
      const arr = m.get(key);
      if (arr) arr.push(c);
      else m.set(key, [c]);
    }
    return m;
  }, [comprasIncluidas]);

  const hayCompraSinProveedor = comprasIncluidas.some((c) => !c.proveedorId);

  const actualizarCompra = (id: string, patch: Partial<FilaCompra>) =>
    setCompras((prev) => prev.map((c) => c.presupuestoItemId === id ? { ...c, ...patch } : c));

  const handleConfirmar = async () => {
    if (!p) return;
    if (genCompras && hayCompraSinProveedor) {
      toast.error("Asigná un proveedor a cada ítem a comprar (o destildalo)");
      return;
    }
    setProcesando(true);
    try {
      // 1) marcar confirmado
      await cambiarEstado.mutateAsync({ id: p.id, estado: "Confirmado" });

      // 2) crear obra (opcional), separando materiales y mano de obra
      if (genObra) {
        const fmtLinea = (it: any) =>
          `• ${it.cantidad} ${it.unidad ?? "ud."} — ${it.descripcion}`;
        const materiales = items.filter((it) => !it.es_mano_obra).map(fmtLinea);
        const manoObra = items.filter((it) => it.es_mano_obra).map(fmtLinea);

        const materialesDetalle = materiales.length
          ? materiales.join("\n")
          : "(sin materiales en el presupuesto)";
        const manoObraDetalle = manoObra.length
          ? manoObra.join("\n")
          : "(sin tareas de mano de obra cargadas)";

        // alcance_tecnico: resumen legible (compat con lo anterior)
        const alcance = [
          `Generada desde el presupuesto ${p.presupuesto_id}.`,
          "", "MATERIALES:", materialesDetalle,
          "", "MANO DE OBRA / TAREAS:", manoObraDetalle,
        ].join("\n");

        const montoBase = totales?.totalConIva ?? 0;
        const monto = moneda === "USD" && p.tc_billete ? montoBase * p.tc_billete : montoBase;
        const obra = await crearObra.mutateAsync({
          cliente_id: p.cliente_id,
          nombre_obra: nombreObra.trim() || `Obra ${p.presupuesto_id}`,
          alcance_tecnico: alcance,
          materiales_detalle: materialesDetalle,
          mano_obra_detalle: manoObraDetalle,
          presupuesto: monto,
          observaciones: `Creada automáticamente desde ${p.presupuesto_id}.`,
        });
        await vincularObra.mutateAsync({ presupuestoId: p.id, obraId: (obra as any).id });
      }

      // 3) remito (opcional)
      if (genRemito && itemsSeleccionados.length > 0) {
        const rem = await crearRemito.mutateAsync({
          obra_id: null,
          cliente_id: p.cliente_id,
          observaciones: `Entrega de materiales del presupuesto ${p.presupuesto_id}.`,
          descontar_stock: descontarStock,
          items: itemsSeleccionados.map((it) => ({
            item_id: it.item_id, descripcion_libre: null, unidad: it.unidad, cantidad: it.cantidad,
          })),
        });
        await vincularRemito.mutateAsync({
          presupuestoId: p.id, remitoId: (rem as any).id,
          itemIds: itemsSeleccionados.map((it) => it.id),
        });
      }

      // 4) órdenes de compra de faltantes: una por proveedor
      let ocCreadas = 0;
      if (genCompras && comprasIncluidas.length > 0) {
        for (const [provId, filas] of gruposProv.entries()) {
          if (provId === "__sin__") continue; // ya validado arriba
          await crearCompra.mutateAsync({
            proveedor_id: provId,
            obra_id: null,
            presupuesto_id: p.id,
            moneda,
            observaciones: `Faltantes del presupuesto ${p.presupuesto_id}.`,
            items: filas.map((c) => ({
              item_id: c.itemId,
              descripcion: c.descripcion,
              cantidad_solicitada: c.cantidadComprar,
              precio_unitario: c.precio,
            })),
          });
          ocCreadas++;
        }
      }

      const partes = ["Presupuesto confirmado"];
      if (genObra) partes.push("obra creada");
      if (genRemito && itemsSeleccionados.length > 0) partes.push("remito generado");
      if (ocCreadas > 0) partes.push(`${ocCreadas} OC generada${ocCreadas > 1 ? "s" : ""}`);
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
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-2xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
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
                <input type="checkbox" checked={genObra} onChange={(e) => setGenObra(e.target.checked)} />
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
                  onChange={(e) => setGenRemito(e.target.checked)} disabled={remitibles.length === 0} />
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
                    Elegí qué materiales entran al remito. Preseleccioné los que tienen stock suficiente.
                  </p>
                  {remitibles.map((it) => {
                    const stock = it.item?.stock_disponible ?? 0;
                    const falta = stock < it.cantidad;
                    return (
                      <label key={it.id}
                        className={`flex items-center gap-2 text-sm ${falta ? "opacity-60" : ""}`}>
                        <input type="checkbox" checked={!!seleccion[it.id]} disabled={falta}
                          onChange={(e) => setSeleccion((s) => ({ ...s, [it.id]: e.target.checked }))} />
                        <Package className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="flex-1 min-w-0 truncate">{it.descripcion}</span>
                        <span className="text-xs text-muted-foreground shrink-0">{it.cantidad} {it.unidad}</span>
                        <Badge variant="outline" className={falta
                          ? "bg-warning/15 text-warning border-warning/30"
                          : "bg-success/15 text-success border-success/30"}>
                          {falta ? `sin stock (${stock})` : `stock ${stock}`}
                        </Badge>
                      </label>
                    );
                  })}
                  <p className="text-[11px] text-muted-foreground pt-1">
                    Los que no tienen stock no se pueden remitir ahora; quedan para después, cuando ingrese la compra.
                  </p>
                  <label className="flex items-center gap-2 text-xs mt-2 pt-2 border-t">
                    <input type="checkbox" checked={descontarStock}
                      onChange={(e) => setDescontarStock(e.target.checked)} />
                    Descontar del stock al generar el remito (genera movimientos de retiro)
                  </label>
                </div>
              )}
            </div>

            {/* ---- Órdenes de compra de faltantes ---- */}
            <div className="border rounded-lg p-3 mb-3">
              <label className="flex items-center gap-2 font-medium">
                <input type="checkbox" checked={genCompras}
                  onChange={(e) => setGenCompras(e.target.checked)} disabled={faltantes.length === 0} />
                <ShoppingCart className="h-4 w-4 text-primary" />
                Generar orden de compra de faltantes
              </label>
              {faltantes.length === 0 ? (
                <p className="text-xs text-muted-foreground mt-1 pl-6">
                  No hay faltantes: hay stock suficiente de todos los materiales.
                </p>
              ) : genCompras && (
                <div className="mt-2 pl-6 space-y-2">
                  <p className="text-[11px] text-muted-foreground">
                    Se arma <b>una OC por proveedor</b>. Revisá cantidad, precio y proveedor de cada ítem.
                  </p>
                  {compras.map((c) => (
                    <div key={c.presupuestoItemId} className="rounded-md border p-2 bg-secondary/20 space-y-2">
                      <label className="flex items-center gap-2 text-sm">
                        <input type="checkbox" checked={c.incluir}
                          onChange={(e) => actualizarCompra(c.presupuestoItemId, { incluir: e.target.checked })} />
                        <span className="flex-1 min-w-0 truncate font-medium">{c.descripcion}</span>
                      </label>
                      {c.incluir && (
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pl-6">
                          <div>
                            <Label className="text-[10px]">Cantidad a comprar</Label>
                            <Input type="number" value={c.cantidadComprar || ""}
                              onChange={(e) => actualizarCompra(c.presupuestoItemId, { cantidadComprar: Number(e.target.value) || 0 })} />
                          </div>
                          <div>
                            <Label className="text-[10px]">Precio unit. ({moneda})</Label>
                            <Input type="number" value={c.precio || ""}
                              onChange={(e) => actualizarCompra(c.presupuestoItemId, { precio: Number(e.target.value) || 0 })} />
                          </div>
                          <div className="col-span-2 sm:col-span-1">
                            <Label className="text-[10px]">Proveedor</Label>
                            <SearchableSelect
                              value={c.proveedorId}
                              onChange={(v) => actualizarCompra(c.presupuestoItemId, { proveedorId: v })}
                              placeholder="Elegir proveedor…"
                              options={provOptions}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                  {comprasIncluidas.length > 0 && (
                    <p className="text-[11px] text-muted-foreground pt-1">
                      Se generarán <b>{gruposProv.size - (hayCompraSinProveedor ? 1 : 0)}</b> OC
                      {hayCompraSinProveedor && <span className="text-destructive"> · hay ítems sin proveedor</span>}
                    </p>
                  )}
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
