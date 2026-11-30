import { useState, useEffect, useMemo } from "react";
import { Loader2, Trash2, PenLine, Package } from "lucide-react";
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
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useCrearCompra } from "./useCompras";
import { useProveedores } from "@/modules/crm/proveedores/useProveedores";
import { useObras } from "@/modules/obras/useObras";
import { useInventario } from "@/modules/stock/useInventario";
import { useAuth } from "@/lib/auth";
import { puedeVerPreciosEnOC } from "@/lib/permissions";
import { formatCurrency } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Fila = {
  _key: string;
  item_id: string | null;   // null = manual (o fila vacía)
  descripcion: string;
  manual: boolean;          // true = renglón manual (descripción a mano)
  cantidad: number;
  precio: number;
};

const filaVacia = (): Fila => ({
  _key: crypto.randomUUID(), item_id: null, descripcion: "", manual: false, cantidad: 1, precio: 0,
});

export function CompraDialog({ open, onOpenChange }: Props) {
  const { profile } = useAuth();
  const verPrecios = puedeVerPreciosEnOC(profile?.area);
  const { data: proveedores = [] } = useProveedores();
  const { data: obras = [] } = useObras();
  const { data: items = [] } = useInventario();
  const crear = useCrearCompra();

  const [proveedorId, setProveedorId] = useState<string | null>(null);
  const [obraId, setObraId] = useState<string | null>(null);
  const [moneda, setMoneda] = useState<"ARS" | "USD">("ARS");
  const [tc, setTc] = useState<string>("");
  const [observaciones, setObservaciones] = useState("");
  const [filas, setFilas] = useState<Fila[]>([filaVacia()]);

  useEffect(() => {
    if (open) {
      setProveedorId(null); setObraId(null); setMoneda("ARS"); setTc("");
      setObservaciones(""); setFilas([filaVacia()]);
    }
  }, [open]);

  const obrasActivas = obras.filter(o => ["Pendiente OIO", "En ejecucion"].includes(o.estado));

  // Mantener siempre una fila vacía al final
  const asegurarVacia = (arr: Fila[]): Fila[] => {
    const ultima = arr[arr.length - 1];
    const ultimaLlena = ultima && (ultima.item_id || ultima.descripcion.trim());
    return ultimaLlena ? [...arr, filaVacia()] : arr;
  };

  const setFila = (key: string, patch: Partial<Fila>) => {
    setFilas(prev => asegurarVacia(prev.map(f => f._key === key ? { ...f, ...patch } : f)));
  };

  const elegirProducto = (key: string, value: string | null) => {
    const inv = value ? items.find(i => i.id === value) : null;
    setFila(key, {
      item_id: value, manual: false,
      descripcion: inv?.descripcion ?? "",
      precio: inv?.precio_costo ?? 0,
    });
  };

  const hacerManual = (key: string) => setFila(key, { manual: true, item_id: null, descripcion: "" });

  const quitarFila = (key: string) => {
    setFilas(prev => {
      const r = prev.filter(f => f._key !== key);
      return r.length === 0 ? [filaVacia()] : asegurarVacia(r);
    });
  };

  // Filas con contenido real (las que se guardan)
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

    try {
      const oc = await crear.mutateAsync({
        proveedor_id: proveedorId,
        obra_id: obraId,
        moneda,
        tc_billete: tcNum,
        observaciones: observaciones || null,
        items: filasValidas.map(f => ({
          item_id: f.item_id,
          descripcion: f.descripcion,
          cantidad_solicitada: f.cantidad,
          precio_unitario: f.precio,
        })),
      });
      toast.success(`Orden ${oc.compra_id} creada`);
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  const invOptions = useMemo(() => items.map(it => ({
    value: it.id,
    label: it.descripcion,
    searchText: `${it.item_id}${it.numero_serie ? ` · S/N ${it.numero_serie}` : ""}`,
    hint: `${it.stock_disponible} disp.`,
  })), [items]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-4xl max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>Nueva orden de compra</DialogTitle>
          <DialogDescription>Cargá los ítems como en una planilla: la fila de abajo se suma sola.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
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

          {/* Moneda + TC */}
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
                <Label>TC Billete (para ver equivalente en $)</Label>
                <Input type="number" min="0" step="any" placeholder="Ej: 1050"
                  value={tc} onChange={(e) => setTc(e.target.value)} />
              </div>
            )}
          </div>

          {/* ===== Grilla de ítems ===== */}
          <div className="space-y-1.5">
            <Label>Ítems *</Label>
            <div className="border rounded-md overflow-hidden">
              {/* encabezado (solo desktop) */}
              <div className={`hidden sm:grid gap-1 px-2 py-1.5 bg-secondary/40 text-[11px] font-medium text-muted-foreground
                ${verPrecios ? "sm:grid-cols-[1fr_4rem_5rem_5rem_1.5rem]" : "sm:grid-cols-[1fr_5rem_1.5rem]"}`}>
                <span>Producto</span>
                <span className="text-right">Cant.</span>
                {verPrecios && <span className="text-right">Precio</span>}
                {verPrecios && <span className="text-right">Subtotal</span>}
                <span></span>
              </div>
              {/* filas: tarjeta apilada en mobile, grilla en desktop */}
              <div className="max-h-[46vh] overflow-y-auto divide-y">
                {filas.map((f) => {
                  const sub = f.cantidad * f.precio;
                  const vacia = !f.item_id && !f.descripcion.trim();
                  return (
                    <div key={f._key}
                      className={`px-2 py-2 flex flex-col gap-2
                        sm:grid sm:gap-1 sm:py-1.5 sm:items-center
                        ${verPrecios ? "sm:grid-cols-[1fr_4rem_5rem_5rem_1.5rem]" : "sm:grid-cols-[1fr_5rem_1.5rem]"}`}>
                      {/* producto / descripción + borrar (el borrar va acá en mobile) */}
                      <div className="min-w-0 flex items-center gap-1">
                        {f.manual ? (
                          <Input className="h-9 sm:h-8 flex-1" placeholder="Descripción (manual)"
                            value={f.descripcion}
                            onChange={(e) => setFila(f._key, { descripcion: e.target.value })} />
                        ) : (
                          <div className="flex items-center gap-1 flex-1 min-w-0">
                            <SearchableSelect
                              value={f.item_id}
                              onChange={(v) => elegirProducto(f._key, v)}
                              placeholder="Buscar producto…"
                              options={invOptions}
                            />
                            {vacia && (
                              <button type="button" title="Cargar ítem manual"
                                onClick={() => hacerManual(f._key)}
                                className="h-9 w-9 sm:h-8 sm:w-8 shrink-0 rounded-md border flex items-center justify-center text-muted-foreground hover:text-primary">
                                <PenLine className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                        {/* borrar — visible en mobile al lado del producto, oculto en desktop (va en su columna) */}
                        {!vacia && (
                          <button type="button" onClick={() => quitarFila(f._key)}
                            className="sm:hidden h-9 w-9 shrink-0 flex items-center justify-center text-destructive">
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>

                      {/* cantidad / precio / subtotal: fila con etiquetas en mobile, columnas en desktop */}
                      <div className="flex items-end gap-2 sm:contents">
                        <label className="flex-1 sm:flex-none">
                          <span className="block text-[10px] text-muted-foreground sm:hidden">Cantidad</span>
                          <Input className="h-9 sm:h-8 text-right" type="number" min="0" step="any"
                            value={vacia ? "" : (f.cantidad || "")}
                            onChange={(e) => setFila(f._key, { cantidad: parseFloat(e.target.value) || 0 })} />
                        </label>
                        {verPrecios && (
                          <label className="flex-1 sm:flex-none">
                            <span className="block text-[10px] text-muted-foreground sm:hidden">Precio</span>
                            <Input className="h-9 sm:h-8 text-right" type="number" min="0" step="any"
                              value={vacia ? "" : (f.precio || "")}
                              onChange={(e) => setFila(f._key, { precio: parseFloat(e.target.value) || 0 })} />
                          </label>
                        )}
                        {verPrecios && (
                          <div className="flex-1 sm:flex-none text-right">
                            <span className="block text-[10px] text-muted-foreground sm:hidden">Subtotal</span>
                            <span className="block text-sm sm:text-xs tabular-nums text-muted-foreground truncate py-2 sm:py-0">
                              {vacia ? "—" : formatCurrency(sub, moneda)}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* borrar — columna en desktop (oculto en mobile, ya está arriba) */}
                      <button type="button" onClick={() => quitarFila(f._key)}
                        className={`hidden sm:flex h-7 w-6 items-center justify-center text-destructive ${vacia ? "sm:invisible" : ""}`}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1">
              <Package className="h-3 w-3" /> Elegí un producto o usá el lápiz para cargar uno manual. La fila de abajo aparece sola.
            </p>
          </div>

          {/* Totales */}
          {verPrecios && (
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
            <Button type="submit" disabled={crear.isPending}>
              {crear.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Crear OC
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
