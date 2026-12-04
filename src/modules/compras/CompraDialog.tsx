import { useState, useEffect, useMemo } from "react";
import { Loader2, Trash2, Package, PenLine } from "lucide-react";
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
import { BuscadorProductos } from "@/components/ui/buscador-productos";
import { useCrearCompra, useEditarCompra } from "./useCompras";
import { useProveedores } from "@/modules/crm/proveedores/useProveedores";
import { useObras } from "@/modules/obras/useObras";
import { useInventario } from "@/modules/stock/useInventario";
import { useAuth } from "@/lib/auth";
import { puedeVerPreciosEnOC } from "@/lib/permissions";
import { formatCurrency } from "@/lib/utils";
import type { CompraConRelaciones } from "@/types/database";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // Si viene, el diálogo trabaja en modo EDICIÓN de esa OC.
  compra?: CompraConRelaciones | null;
}

type Fila = {
  _key: string;
  compra_item_id?: string | null;  // id del compra_item existente (modo edición)
  item_id: string | null;   // null = manual
  descripcion: string;
  manual: boolean;
  cantidad: number;
  precio: number;
  recibido?: number;        // cantidad ya recibida (modo edición), para resguardo
};

export function CompraDialog({ open, onOpenChange, compra }: Props) {
  const { profile } = useAuth();
  const verPrecios = puedeVerPreciosEnOC(profile?.area);
  const { data: proveedores = [] } = useProveedores();
  const { data: obras = [] } = useObras();
  const { data: items = [] } = useInventario();
  const crear = useCrearCompra();
  const editar = useEditarCompra();
  const esEdicion = !!compra;
  const guardando = crear.isPending || editar.isPending;

  const [proveedorId, setProveedorId] = useState<string | null>(null);
  const [obraId, setObraId] = useState<string | null>(null);
  const [moneda, setMoneda] = useState<"ARS" | "USD">("ARS");
  const [tc, setTc] = useState<string>("");
  const [observaciones, setObservaciones] = useState("");
  const [filas, setFilas] = useState<Fila[]>([]);

  useEffect(() => {
    if (!open) return;
    if (compra) {
      // Modo edición: precargar desde la OC.
      setProveedorId(compra.proveedor_id ?? null);
      setObraId(compra.obra_id ?? null);
      setMoneda(((compra.moneda ?? "ARS") as "ARS" | "USD"));
      setTc(compra.tc_billete != null ? String(compra.tc_billete) : "");
      setObservaciones(compra.observaciones ?? "");
      setFilas((compra.items ?? []).map((it: any) => ({
        _key: crypto.randomUUID(),
        compra_item_id: it.id,
        item_id: it.item_id ?? null,
        descripcion: it.descripcion ?? it.item?.descripcion ?? "",
        manual: !it.item_id,
        cantidad: Number(it.cantidad_solicitada) || 0,
        precio: Number(it.precio_unitario) || 0,
        recibido: Number(it.cantidad_recibida) || 0,
      })));
    } else {
      setProveedorId(null); setObraId(null); setMoneda("ARS"); setTc("");
      setObservaciones(""); setFilas([]);
    }
  }, [open, compra]);

  const obrasActivas = obras.filter(o => ["Pendiente OIO", "En ejecucion"].includes(o.estado));

  // Agregar producto del inventario: si ya está, suma 1; si no, nueva línea.
  const agregarProducto = (itemId: string) => {
    const inv = items.find(i => i.id === itemId);
    if (!inv) return;
    setFilas(prev => {
      const existe = prev.find(f => f.item_id === itemId);
      if (existe) {
        return prev.map(f => f._key === existe._key ? { ...f, cantidad: f.cantidad + 1 } : f);
      }
      return [...prev, {
        _key: crypto.randomUUID(), item_id: itemId, descripcion: inv.descripcion,
        manual: false, cantidad: 1, precio: (inv as any).precio_costo ?? 0,
      }];
    });
  };

  const agregarManual = () => {
    setFilas(prev => [...prev, {
      _key: crypto.randomUUID(), item_id: null, descripcion: "", manual: true, cantidad: 1, precio: 0,
    }]);
  };

  const setFila = (key: string, patch: Partial<Fila>) =>
    setFilas(prev => prev.map(f => f._key === key ? { ...f, ...patch } : f));
  const quitarFila = (key: string) => {
    const f = filas.find(x => x._key === key);
    if (f && (f.recibido ?? 0) > 0) {
      toast.error(`No podés quitar "${f.descripcion}": ya tiene ${f.recibido} recibido.`);
      return;
    }
    setFilas(prev => prev.filter(f => f._key !== key));
  };

  const filasValidas = filas.filter(f => (f.item_id || f.descripcion.trim()) && f.cantidad > 0);
  const total = useMemo(
    () => filasValidas.reduce((s, f) => s + f.cantidad * f.precio, 0),
    [filasValidas]
  );
  const tcNum = tc.trim() === "" ? null : Number(tc);
  const totalPesos = moneda === "USD" && tcNum ? total * tcNum : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proveedorId) { toast.error("Seleccioná un proveedor"); return; }
    if (filasValidas.length === 0) { toast.error("Agregá al menos un ítem"); return; }
    if (filas.some(f => f.manual && !f.descripcion.trim())) {
      toast.error("Hay ítems manuales sin descripción"); return;
    }
    // Resguardo en edición: no bajar una cantidad por debajo de lo ya recibido.
    const malRecibido = filasValidas.find(f => (f.recibido ?? 0) > 0 && f.cantidad < (f.recibido ?? 0));
    if (malRecibido) {
      toast.error(`"${malRecibido.descripcion}" ya tiene ${malRecibido.recibido} recibido; la cantidad no puede ser menor.`);
      return;
    }
    try {
      if (esEdicion && compra) {
        await editar.mutateAsync({
          id: compra.id,
          proveedor_id: proveedorId, obra_id: obraId, moneda, tc_billete: tcNum,
          observaciones: observaciones || null,
          items: filasValidas.map(f => ({
            id: f.compra_item_id ?? null,
            item_id: f.item_id, descripcion: f.descripcion,
            cantidad_solicitada: f.cantidad, precio_unitario: f.precio,
          })),
        });
        toast.success(`Orden ${compra.compra_id} actualizada`);
      } else {
        const oc = await crear.mutateAsync({
          proveedor_id: proveedorId, obra_id: obraId, moneda, tc_billete: tcNum,
          observaciones: observaciones || null,
          items: filasValidas.map(f => ({
            item_id: f.item_id, descripcion: f.descripcion,
            cantidad_solicitada: f.cantidad, precio_unitario: f.precio,
          })),
        });
        toast.success(`Orden ${oc.compra_id} creada`);
      }
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  const invOptions = useMemo(() => items.map(it => {
    const sku = (it as any).sku ? `SKU ${(it as any).sku}` : "";
    const marca = (it as any).marca ? String((it as any).marca) : "";
    const serie = (it as any).numero_serie ? `S/N ${(it as any).numero_serie}` : "";
    // searchText junta todo lo buscable: código interno, SKU, marca y serie.
    const partes = [it.item_id, sku, marca, serie].filter(Boolean);
    return {
      value: it.id,
      label: it.descripcion,
      searchText: partes.join(" · "),
      hint: `${it.stock_disponible} disp.`,
    };
  }), [items]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:w-auto max-w-[min(60rem,calc(100vw-2rem))] max-h-[92vh] overflow-y-auto overflow-x-hidden sm:p-6">
        <DialogHeader>
          <DialogTitle>{esEdicion ? `Editar orden ${compra?.compra_id}` : "Nueva orden de compra"}</DialogTitle>
          <DialogDescription>Buscá productos arriba; se agregan a la lista de abajo.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Proveedor *</Label>
              <Select value={proveedorId ?? ""} onValueChange={(v) => setProveedorId(v || null)}>
                <SelectTrigger><SelectValue placeholder="Seleccionar proveedor..." /></SelectTrigger>
                <SelectContent>
                  {proveedores.map(p => <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Obra (opcional)</Label>
              <Select value={obraId ?? "ninguna"} onValueChange={(v) => setObraId(v === "ninguna" ? null : v)}>
                <SelectTrigger><SelectValue placeholder="Sin obra asociada" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ninguna">— sin asociar —</SelectItem>
                  {obrasActivas.map(o => (
                    <SelectItem key={o.id} value={o.id}>
                      {o.obra_id} — {o.nombre_obra ?? o.cliente?.nombre ?? "Sin nombre"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Moneda de la orden</Label>
              <div className="flex gap-2">
                {([{ v: "ARS", label: "$ ARS" }, { v: "USD", label: "US$ USD" }] as const).map(opt => (
                  <button key={opt.v} type="button" onClick={() => setMoneda(opt.v)}
                    className={`flex-1 text-sm px-3 py-2 rounded-lg border transition-colors ${
                      moneda === opt.v
                        ? "bg-primary text-primary-foreground border-primary"
                        : "bg-background text-muted-foreground border-input hover:border-primary/30"
                    }`}>
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            {moneda === "USD" && (
              <div className="space-y-2">
                <Label>TC Billete (equivalente en $)</Label>
                <Input type="number" min="0" step="any" placeholder="Ej: 1050"
                  value={tc} onChange={(e) => setTc(e.target.value)} />
              </div>
            )}
          </div>

          {/* ===== Buscador fijo arriba ===== */}
          <div className="space-y-2">
            <Label>Ítems *</Label>
            <BuscadorProductos
              options={invOptions}
              onSelect={agregarProducto}
              onManual={agregarManual}
            />

            {/* ===== Lista de cargados ===== */}
            {filas.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-5 border rounded-md border-dashed">
                Todavía no agregaste ítems. Buscalos arriba o cargá uno manual.
              </p>
            ) : (
              <div className="border rounded-md divide-y max-h-[46vh] sm:max-h-[50vh] overflow-y-auto">
                {filas.map((f) => {
                  const sub = f.cantidad * f.precio;
                  return (
                    <div key={f._key} className="p-2.5 sm:p-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                      {/* descripción */}
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        {f.manual
                          ? <PenLine className="h-4 w-4 text-muted-foreground shrink-0" />
                          : <Package className="h-4 w-4 text-primary shrink-0" />}
                        {f.manual ? (
                          <Input className="h-9 flex-1" placeholder="Descripción del ítem manual"
                            value={f.descripcion}
                            onChange={(e) => setFila(f._key, { descripcion: e.target.value })} />
                        ) : (
                          <span className="text-sm truncate flex-1">
                            {f.descripcion}
                            {(f.recibido ?? 0) > 0 && (
                              <span className="ml-1 text-[10px] text-success">· {f.recibido} recibido</span>
                            )}
                          </span>
                        )}
                      </div>

                      {/* cantidad / precio / subtotal */}
                      <div className="flex items-end gap-2 sm:shrink-0">
                        <label className="flex-1 sm:flex-none sm:w-24">
                          <span className="block text-[10px] text-muted-foreground">Cantidad</span>
                          <Input className="h-9 text-right" type="number" min="0" step="any"
                            value={f.cantidad || ""}
                            onChange={(e) => setFila(f._key, { cantidad: parseFloat(e.target.value) || 0 })} />
                        </label>
                        {verPrecios && (
                          <label className="flex-1 sm:flex-none sm:w-28">
                            <span className="block text-[10px] text-muted-foreground">Precio</span>
                            <Input className="h-9 text-right" type="number" min="0" step="any"
                              value={f.precio || ""}
                              onChange={(e) => setFila(f._key, { precio: parseFloat(e.target.value) || 0 })} />
                          </label>
                        )}
                        {verPrecios && (
                          <div className="flex-1 sm:flex-none sm:w-28 text-right">
                            <span className="block text-[10px] text-muted-foreground">Subtotal</span>
                            <span className="block text-sm tabular-nums py-2 sm:py-0 truncate">
                              {formatCurrency(sub, moneda)}
                            </span>
                          </div>
                        )}
                        <button type="button" onClick={() => quitarFila(f._key)}
                          className="h-9 w-9 shrink-0 flex items-center justify-center text-destructive">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Total */}
          {verPrecios && filas.length > 0 && (
            <div className="flex justify-end">
              <div className="text-right">
                <div className="text-xs text-muted-foreground">Total ({moneda})</div>
                <div className="text-2xl font-bold">{formatCurrency(total, moneda)}</div>
                {totalPesos != null && (
                  <div className="text-xs text-muted-foreground mt-0.5">
                    ≈ {formatCurrency(totalPesos, "ARS")} (TC {tcNum})
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <Label>Observaciones</Label>
            <Textarea rows={2} placeholder="Detalles, condiciones especiales..."
              value={observaciones} onChange={(e) => setObservaciones(e.target.value)} />
          </div>

          <DialogFooter className="gap-2">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button type="submit" disabled={guardando}>
              {guardando && <Loader2 className="h-4 w-4 animate-spin" />}
              {esEdicion ? "Guardar cambios" : "Crear OC"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
