import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Plus, Trash2, Search, Loader2, Package, PenLine } from "lucide-react";
import { toast } from "sonner";
import { useClientes } from "@/modules/crm/clientes/useClientes";
import { useAuth } from "@/lib/auth";
import {
  usePresupuesto, useGuardarPresupuesto, useBuscarInventario, type ItemInput,
} from "./usePresupuestos";
import { precioUnitario, subtotalItem, calcularTotales } from "./calculos";
import { formatCurrency } from "@/lib/utils";
import type { PresupuestoConRelaciones } from "@/types/database";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presupuestoId?: string | null;    // si viene, edita
  clienteIdInicial?: string | null; // precargar cliente (desde ficha de cliente)
}

/** Fila de ítem en edición (local). */
interface FilaItem extends ItemInput {
  _key: string;
  _stock?: number | null;          // para mostrar
  _esManual: boolean;
}

export function PresupuestoDialog({ open, onOpenChange, presupuestoId, clienteIdInicial }: Props) {
  const { profile } = useAuth();
  const { data: clientes = [] } = useClientes();
  const { data: existente } = usePresupuesto(open ? presupuestoId ?? null : null);
  const guardar = useGuardarPresupuesto();

  // margen/costo solo para Direccion y Comercial
  const verMargen = profile && ["Direccion", "Comercial"].includes(profile.area);

  // ---- estado cabecera ----
  const [clienteId, setClienteId] = useState<string>("");
  const [moneda, setMoneda] = useState<"ARS" | "USD">("ARS");
  const [margenGlobal, setMargenGlobal] = useState<number>(30);
  const [validez, setValidez] = useState<number>(15);
  const [mostrarStockPdf, setMostrarStockPdf] = useState(false);
  const [observaciones, setObservaciones] = useState("");
  const [items, setItems] = useState<FilaItem[]>([]);

  // ---- buscador de inventario ----
  const [busqueda, setBusqueda] = useState("");
  const { data: resultados = [], isFetching } = useBuscarInventario(busqueda);

  // Precargar al abrir / editar
  useEffect(() => {
    if (!open) return;
    if (existente) {
      setClienteId(existente.cliente_id ?? "");
      setMoneda(existente.moneda);
      setMargenGlobal(existente.margen_global);
      setValidez(existente.validez_dias);
      setMostrarStockPdf(existente.mostrar_stock_pdf);
      setObservaciones(existente.observaciones ?? "");
      setItems((existente.items ?? []).map((it, i) => ({
        _key: it.id, _esManual: !it.item_id, _stock: it.item?.stock_disponible ?? null,
        item_id: it.item_id, descripcion: it.descripcion, unidad: it.unidad,
        cantidad: it.cantidad, costo_unitario: it.costo_unitario, margen: it.margen,
        orden: it.orden, comprar: it.comprar, cantidad_comprar: it.cantidad_comprar,
      })));
    } else if (!presupuestoId) {
      // nuevo
      setClienteId(clienteIdInicial ?? "");
      setMoneda("ARS"); setMargenGlobal(30); setValidez(15);
      setMostrarStockPdf(false); setObservaciones(""); setItems([]);
    }
  }, [open, existente, presupuestoId, clienteIdInicial]);

  const totales = useMemo(
    () => calcularTotales({ margen_global: margenGlobal }, items),
    [items, margenGlobal],
  );

  // ---- acciones de ítems ----
  const agregarDeStock = (inv: any) => {
    setItems((prev) => [...prev, {
      _key: crypto.randomUUID(), _esManual: false, _stock: inv.stock_disponible,
      item_id: inv.id, descripcion: inv.descripcion, unidad: inv.unidad ?? "ud.",
      cantidad: 1, costo_unitario: inv.precio_costo ?? 0, margen: null,
      orden: prev.length, comprar: false, cantidad_comprar: null,
    }]);
    setBusqueda("");
  };

  const agregarManual = () => {
    setItems((prev) => [...prev, {
      _key: crypto.randomUUID(), _esManual: true, _stock: null,
      item_id: null, descripcion: "", unidad: "ud.",
      cantidad: 1, costo_unitario: 0, margen: null,
      orden: prev.length, comprar: false, cantidad_comprar: null,
    }]);
  };

  const actualizar = (key: string, campo: keyof FilaItem, valor: any) => {
    setItems((prev) => prev.map((it) => it._key === key ? { ...it, [campo]: valor } : it));
  };

  const quitar = (key: string) => setItems((prev) => prev.filter((it) => it._key !== key));

  const handleGuardar = async () => {
    if (!clienteId) { toast.error("Elegí un cliente"); return; }
    if (items.length === 0) { toast.error("Agregá al menos un ítem"); return; }
    if (items.some((it) => !it.descripcion.trim())) { toast.error("Hay ítems sin descripción"); return; }

    try {
      await guardar.mutateAsync({
        id: presupuestoId ?? undefined,
        datos: {
          cliente_id: clienteId, moneda, margen_global: margenGlobal,
          validez_dias: validez, mostrar_stock_pdf: mostrarStockPdf,
          observaciones: observaciones || null,
        },
        items: items.map(({ _key, _stock, _esManual, ...rest }) => rest),
      });
      toast.success(presupuestoId ? "Presupuesto actualizado" : "Presupuesto creado");
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
        <h2 className="text-xl font-bold mb-3">
          {presupuestoId ? `Editar ${existente?.presupuesto_id ?? "presupuesto"}` : "Nuevo presupuesto"}
        </h2>

        {/* ---- Cabecera ---- */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <div className="sm:col-span-2">
            <Label>Cliente *</Label>
            <Select value={clienteId} onValueChange={setClienteId}>
              <SelectTrigger><SelectValue placeholder="Elegí un cliente" /></SelectTrigger>
              <SelectContent>
                {clientes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>{c.nombre}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label>Moneda</Label>
            <Select value={moneda} onValueChange={(v) => setMoneda(v as "ARS" | "USD")}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ARS">Pesos (ARS)</SelectItem>
                <SelectItem value="USD">Dólares (USD)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {verMargen && (
            <div>
              <Label>Margen global (%)</Label>
              <Input type="number" value={margenGlobal}
                onChange={(e) => setMargenGlobal(Number(e.target.value) || 0)} />
            </div>
          )}
          <div>
            <Label>Validez (días)</Label>
            <Input type="number" value={validez}
              onChange={(e) => setValidez(Number(e.target.value) || 15)} />
          </div>
          <label className="flex items-center gap-2 text-sm mt-6">
            <input type="checkbox" checked={mostrarStockPdf}
              onChange={(e) => setMostrarStockPdf(e.target.checked)} />
            Mostrar stock en el PDF
          </label>
        </div>

        {/* ---- Buscador de ítems ---- */}
        <div className="border rounded-lg p-3 mb-3">
          <div className="flex gap-2 mb-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar ítem del stock (mín. 2 letras)…"
                value={busqueda} onChange={(e) => setBusqueda(e.target.value)} />
            </div>
            <Button variant="outline" onClick={agregarManual}>
              <PenLine className="h-4 w-4 mr-1" /> Ítem manual
            </Button>
          </div>
          {busqueda.trim().length >= 2 && (
            <div className="max-h-40 overflow-y-auto border rounded">
              {isFetching ? (
                <div className="p-3 text-center text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin inline" /></div>
              ) : resultados.length === 0 ? (
                <div className="p-3 text-center text-sm text-muted-foreground">Sin resultados</div>
              ) : resultados.map((inv: any) => (
                <button key={inv.id} onClick={() => agregarDeStock(inv)}
                  className="w-full text-left px-3 py-2 hover:bg-muted border-b last:border-0 flex items-center justify-between gap-2">
                  <span className="text-sm">
                    <span className="font-medium">{inv.descripcion}</span>
                    <span className="text-muted-foreground"> · {inv.item_id}</span>
                  </span>
                  <span className="text-xs text-muted-foreground shrink-0">
                    stock {inv.stock_disponible} {inv.unidad}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* ---- Lista de ítems ---- */}
        {items.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground py-6">
            Agregá ítems del stock o manuales.
          </p>
        ) : (
          <div className="space-y-2 mb-4">
            {items.map((it) => {
              const pu = precioUnitario(it, margenGlobal);
              const sub = subtotalItem(it, margenGlobal);
              return (
                <div key={it._key} className="border rounded-lg p-3 space-y-2">
                  <div className="flex items-start gap-2">
                    {it._esManual
                      ? <PenLine className="h-4 w-4 text-muted-foreground shrink-0 mt-2" />
                      : <Package className="h-4 w-4 text-primary shrink-0 mt-2" />}
                    <Input value={it.descripcion} placeholder="Descripción"
                      onChange={(e) => actualizar(it._key, "descripcion", e.target.value)}
                      className="flex-1" disabled={!it._esManual} />
                    <Button variant="ghost" size="icon" className="text-destructive shrink-0"
                      onClick={() => quitar(it._key)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pl-6">
                    <div>
                      <Label className="text-xs">Cantidad</Label>
                      <Input type="number" value={it.cantidad}
                        onChange={(e) => actualizar(it._key, "cantidad", Number(e.target.value) || 0)} />
                    </div>
                    <div>
                      <Label className="text-xs">Unidad</Label>
                      <Input value={it.unidad}
                        onChange={(e) => actualizar(it._key, "unidad", e.target.value)} />
                    </div>
                    {verMargen && (
                      <div>
                        <Label className="text-xs">Costo ({moneda})</Label>
                        <Input type="number" value={it.costo_unitario}
                          onChange={(e) => actualizar(it._key, "costo_unitario", Number(e.target.value) || 0)} />
                      </div>
                    )}
                    {verMargen && (
                      <div>
                        <Label className="text-xs">Margen %</Label>
                        <Input type="number" value={it.margen ?? ""} placeholder={`${margenGlobal} (global)`}
                          onChange={(e) => actualizar(it._key, "margen", e.target.value === "" ? null : Number(e.target.value))} />
                      </div>
                    )}
                    <div className="flex flex-col justify-end">
                      <Label className="text-xs">Subtotal</Label>
                      <div className="h-9 flex items-center font-semibold text-sm">
                        {formatCurrency(sub, moneda)}
                      </div>
                    </div>
                  </div>
                  <div className="pl-6 text-xs text-muted-foreground flex gap-4">
                    <span>P. unit.: {formatCurrency(pu, moneda)}</span>
                    {it._stock != null && <span>Stock: {it._stock}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* ---- Observaciones ---- */}
        <div className="mb-4">
          <Label>Observaciones</Label>
          <Textarea value={observaciones} onChange={(e) => setObservaciones(e.target.value)}
            placeholder="Condiciones, plazos, aclaraciones…" rows={2} />
        </div>

        {/* ---- Total + guardar ---- */}
        <div className="flex items-center justify-between gap-3 border-t pt-3">
          <div className="text-sm">
            <span className="text-muted-foreground">Total: </span>
            <span className="text-lg font-bold">{formatCurrency(totales.ventaTotal, moneda)}</span>
            {verMargen && (
              <span className="text-xs text-muted-foreground ml-3">
                Ganancia: {formatCurrency(totales.gananciaTotal, moneda)} ({totales.margenPromedio.toFixed(0)}%)
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
            <Button onClick={handleGuardar} disabled={guardar.isPending}>
              {guardar.isPending && <Loader2 className="h-4 w-4 animate-spin mr-1" />}
              {presupuestoId ? "Guardar cambios" : "Crear presupuesto"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
