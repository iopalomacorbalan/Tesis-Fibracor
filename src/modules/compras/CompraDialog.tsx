import { useState, useEffect, useMemo } from "react";
import { Loader2, Plus, Trash2, PenLine, Check, X } from "lucide-react";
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

type ItemLinea = {
  _key: string;
  item_id: string | null;      // null = manual
  descripcion: string;
  cantidad_solicitada: number;
  precio_unitario: number;
};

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
  const [observaciones, setObservaciones] = useState("");
  const [lineas, setLineas] = useState<ItemLinea[]>([]);
  const [editandoKey, setEditandoKey] = useState<string | null>(null);

  // --- carga desde el buscador (pide cantidad antes de agregar) ---
  const [pendiente, setPendiente] = useState<{ item_id: string; descripcion: string; precio: number } | null>(null);
  const [cantPendiente, setCantPendiente] = useState<number>(1);
  const [precioPendiente, setPrecioPendiente] = useState<number>(0);

  // --- ítem manual ---
  const [manualAbierto, setManualAbierto] = useState(false);
  const [manualDesc, setManualDesc] = useState("");
  const [manualCant, setManualCant] = useState<number>(1);
  const [manualPrecio, setManualPrecio] = useState<number>(0);

  useEffect(() => {
    if (open) {
      setProveedorId(null);
      setObraId(null);
      setMoneda("ARS");
      setObservaciones("");
      setLineas([]);
      setEditandoKey(null);
      setPendiente(null);
      setManualAbierto(false);
    }
  }, [open]);

  const obrasActivas = obras.filter(o => ["Pendiente OIO", "En ejecucion"].includes(o.estado));

  // Al elegir un producto en el buscador: preparar la carga (cantidad + precio)
  const onElegirProducto = (value: string | null) => {
    if (!value) return;
    const inv = items.find(i => i.id === value);
    setPendiente({ item_id: value, descripcion: inv?.descripcion ?? "", precio: inv?.precio_costo ?? 0 });
    setCantPendiente(1);
    setPrecioPendiente(inv?.precio_costo ?? 0);
  };

  const confirmarPendiente = () => {
    if (!pendiente || cantPendiente <= 0) return;
    // si ya está en la lista, sumar cantidad
    const existe = lineas.find(l => l.item_id === pendiente.item_id);
    if (existe) {
      setLineas(lineas.map(l => l._key === existe._key
        ? { ...l, cantidad_solicitada: l.cantidad_solicitada + cantPendiente }
        : l));
      toast.success(`Sumado a "${pendiente.descripcion}"`);
    } else {
      setLineas([...lineas, {
        _key: crypto.randomUUID(),
        item_id: pendiente.item_id,
        descripcion: pendiente.descripcion,
        cantidad_solicitada: cantPendiente,
        precio_unitario: precioPendiente,
      }]);
    }
    setPendiente(null);
  };

  const agregarManual = () => {
    if (!manualDesc.trim() || manualCant <= 0) { toast.error("Completá descripción y cantidad"); return; }
    setLineas([...lineas, {
      _key: crypto.randomUUID(),
      item_id: null,
      descripcion: manualDesc.trim(),
      cantidad_solicitada: manualCant,
      precio_unitario: manualPrecio,
    }]);
    setManualDesc(""); setManualCant(1); setManualPrecio(0); setManualAbierto(false);
  };

  const updateLinea = (key: string, patch: Partial<ItemLinea>) =>
    setLineas(lineas.map(l => l._key === key ? { ...l, ...patch } : l));
  const removeLinea = (key: string) => setLineas(lineas.filter(l => l._key !== key));

  const totalCalc = useMemo(
    () => lineas.reduce((s, it) => s + (it.cantidad_solicitada * it.precio_unitario), 0),
    [lineas]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proveedorId) { toast.error("Seleccioná un proveedor"); return; }
    const itemsValid = lineas.filter(it => it.descripcion && it.cantidad_solicitada > 0);
    if (itemsValid.length === 0) { toast.error("Agregá al menos un ítem"); return; }

    try {
      const oc = await crear.mutateAsync({
        proveedor_id: proveedorId,
        obra_id: obraId,
        moneda,
        observaciones: observaciones || null,
        items: itemsValid.map(({ _key, ...rest }) => rest),
      });
      toast.success(`Orden ${oc.compra_id} creada`);
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-3xl max-h-[92vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle>Nueva orden de compra</DialogTitle>
          <DialogDescription>Buscá productos y cargalos; el buscador queda siempre arriba.</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Proveedor *</Label>
              <Select value={proveedorId ?? ""} onValueChange={(v) => setProveedorId(v || null)}>
                <SelectTrigger><SelectValue placeholder="Seleccionar proveedor..." /></SelectTrigger>
                <SelectContent>
                  {proveedores.map(p => (
                    <SelectItem key={p.id} value={p.id}>{p.nombre}</SelectItem>
                  ))}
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

          {/* Moneda */}
          <div className="space-y-2">
            <Label>Moneda de la orden</Label>
            <div className="flex gap-2">
              {([
                { v: "ARS", label: "$ Pesos (ARS)" },
                { v: "USD", label: "US$ Dólares (USD)" },
              ] as const).map(opt => (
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

          {/* ===== Buscador fijo de productos ===== */}
          <div className="rounded-lg border p-3 bg-secondary/20 space-y-2">
            <div className="flex items-center justify-between">
              <Label>Agregar productos *</Label>
              <Button type="button" variant="outline" size="sm"
                onClick={() => { setManualAbierto(v => !v); setPendiente(null); }}>
                <PenLine className="h-3.5 w-3.5 mr-1" /> Ítem manual
              </Button>
            </div>

            {!manualAbierto && !pendiente && (
              <SearchableSelect
                value={null}
                onChange={onElegirProducto}
                placeholder="Buscá un producto del inventario y seleccionalo…"
                options={items.map(it => ({
                  value: it.id,
                  label: it.descripcion,
                  searchText: `${it.item_id}${it.numero_serie ? ` · S/N ${it.numero_serie}` : ""}`,
                  hint: `${it.stock_disponible} disp.`,
                }))}
              />
            )}

            {/* Confirmar cantidad del producto elegido */}
            {pendiente && (
              <div className="rounded-md border bg-background p-2.5 space-y-2">
                <p className="text-sm font-medium">{pendiente.descripcion}</p>
                <div className={`grid gap-2 ${verPrecios ? "grid-cols-2" : "grid-cols-1"}`}>
                  <div>
                    <Label className="text-[10px]">Cantidad</Label>
                    <Input type="number" min="0.01" step="any" autoFocus
                      value={cantPendiente || ""}
                      onChange={(e) => setCantPendiente(parseFloat(e.target.value) || 0)}
                      onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmarPendiente(); } }} />
                  </div>
                  {verPrecios && (
                    <div>
                      <Label className="text-[10px]">Precio unitario</Label>
                      <Input type="number" min="0" step="any"
                        value={precioPendiente || ""}
                        onChange={(e) => setPrecioPendiente(parseFloat(e.target.value) || 0)}
                        onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); confirmarPendiente(); } }} />
                    </div>
                  )}
                </div>
                <div className="flex gap-2 justify-end">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setPendiente(null)}>
                    <X className="h-4 w-4 mr-1" /> Cancelar
                  </Button>
                  <Button type="button" size="sm" onClick={confirmarPendiente}>
                    <Plus className="h-4 w-4 mr-1" /> Agregar
                  </Button>
                </div>
              </div>
            )}

            {/* Alta de ítem manual */}
            {manualAbierto && (
              <div className="rounded-md border bg-background p-2.5 space-y-2">
                <div>
                  <Label className="text-[10px]">Descripción (manual)</Label>
                  <Input autoFocus value={manualDesc} placeholder="Producto que no está en stock…"
                    onChange={(e) => setManualDesc(e.target.value)} />
                </div>
                <div className={`grid gap-2 ${verPrecios ? "grid-cols-2" : "grid-cols-1"}`}>
                  <div>
                    <Label className="text-[10px]">Cantidad</Label>
                    <Input type="number" min="0.01" step="any" value={manualCant || ""}
                      onChange={(e) => setManualCant(parseFloat(e.target.value) || 0)} />
                  </div>
                  {verPrecios && (
                    <div>
                      <Label className="text-[10px]">Precio unitario</Label>
                      <Input type="number" min="0" step="any" value={manualPrecio || ""}
                        onChange={(e) => setManualPrecio(parseFloat(e.target.value) || 0)} />
                    </div>
                  )}
                </div>
                <div className="flex gap-2 justify-end">
                  <Button type="button" variant="ghost" size="sm" onClick={() => setManualAbierto(false)}>
                    <X className="h-4 w-4 mr-1" /> Cancelar
                  </Button>
                  <Button type="button" size="sm" onClick={agregarManual}>
                    <Check className="h-4 w-4 mr-1" /> Agregar
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* ===== Lista de ítems cargados ===== */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label>Ítems cargados ({lineas.length})</Label>
              {verPrecios && lineas.length > 0 && (
                <span className="text-sm">
                  Total: <span className="font-bold">{formatCurrency(totalCalc, moneda)}</span>
                </span>
              )}
            </div>

            {lineas.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4 border rounded-md border-dashed">
                Todavía no cargaste ítems. Buscá un producto arriba.
              </p>
            ) : (
              <div className="border rounded-md divide-y max-h-[38vh] overflow-y-auto">
                {lineas.map((l) => {
                  const subtotal = l.cantidad_solicitada * l.precio_unitario;
                  const abierto = editandoKey === l._key;
                  return (
                    <div key={l._key}>
                      {/* Fila compacta: una línea, click para editar */}
                      <div className="flex items-center gap-2 px-2.5 py-1.5 text-sm">
                        <button type="button"
                          onClick={() => setEditandoKey(abierto ? null : l._key)}
                          className="min-w-0 flex-1 text-left flex items-center gap-2 hover:text-primary">
                          <span className="truncate">
                            {l.descripcion}
                            {l.item_id === null && <span className="text-[10px] text-muted-foreground"> (man.)</span>}
                          </span>
                        </button>
                        <span className="text-muted-foreground shrink-0 tabular-nums">×{l.cantidad_solicitada}</span>
                        {verPrecios && (
                          <span className="font-medium shrink-0 tabular-nums w-24 text-right">
                            {formatCurrency(subtotal, moneda)}
                          </span>
                        )}
                        <Button type="button" variant="ghost" size="icon"
                          onClick={() => removeLinea(l._key)} className="h-6 w-6 text-destructive shrink-0">
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>

                      {/* Edición inline al clickear */}
                      {abierto && (
                        <div className={`px-2.5 pb-2 grid gap-2 ${verPrecios ? "grid-cols-2" : "grid-cols-1"} bg-secondary/20`}>
                          <div>
                            <Label className="text-[10px]">Cantidad</Label>
                            <Input className="h-8" type="number" min="0.01" step="any" autoFocus
                              value={l.cantidad_solicitada || ""}
                              onChange={(e) => updateLinea(l._key, { cantidad_solicitada: parseFloat(e.target.value) || 0 })}
                              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setEditandoKey(null); } }} />
                          </div>
                          {verPrecios && (
                            <div>
                              <Label className="text-[10px]">Precio unitario</Label>
                              <Input className="h-8" type="number" min="0" step="any"
                                value={l.precio_unitario || ""}
                                onChange={(e) => updateLinea(l._key, { precio_unitario: parseFloat(e.target.value) || 0 })}
                                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setEditandoKey(null); } }} />
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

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
