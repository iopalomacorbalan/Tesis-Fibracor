import { useState, useEffect, useMemo } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { BuscadorProductos } from "@/components/ui/buscador-productos";
import { Trash2, Search, Loader2, Package, PenLine } from "lucide-react";
import { toast } from "sonner";
import { useClientes } from "@/modules/crm/clientes/useClientes";
import { useServicios } from "@/modules/servicios/useServicios";
import { useAuth } from "@/lib/auth";
import {
  usePresupuesto, useGuardarPresupuesto, useBuscarInventario, type ItemInput,
} from "./usePresupuestos";
import { precioUnitario, subtotalItem, calcularTotales, type CtxMoneda } from "./calculos";
import { formatCurrency } from "@/lib/utils";
import type { CondicionIva, IvaAlicuota } from "@/types/database";
import { IVA_ALICUOTAS } from "@/types/database";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  presupuestoId?: string | null;    // si viene, edita
  clienteIdInicial?: string | null; // precargar cliente (desde ficha de cliente)
}

const CONDICIONES_IVA: CondicionIva[] = [
  "Responsable Inscripto", "Consumidor Final", "Exento",
];

/** Fila de ítem en edición (local). */
interface FilaItem extends ItemInput {
  _key: string;
  _stock?: number | null;          // para mostrar
  _esManual: boolean;
}

export function PresupuestoDialog({ open, onOpenChange, presupuestoId, clienteIdInicial }: Props) {
  const { profile } = useAuth();
  const { data: clientes = [] } = useClientes();
  const { data: servicios = [] } = useServicios();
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
  const [condicionIva, setCondicionIva] = useState<CondicionIva>("Responsable Inscripto");
  const [tcBillete, setTcBillete] = useState<string>(""); // string para permitir vacío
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
      setCondicionIva(existente.condicion_iva ?? "Responsable Inscripto");
      setTcBillete(existente.tc_billete != null ? String(existente.tc_billete) : "");
      setItems((existente.items ?? []).map((it) => ({
        _key: it.id, _esManual: !it.item_id, _stock: it.item?.stock_disponible ?? null,
        item_id: it.item_id, descripcion: it.descripcion, unidad: it.unidad,
        cantidad: it.cantidad, costo_unitario: it.costo_unitario, margen: it.margen,
        moneda_costo: it.moneda_costo ?? null,
        iva_alicuota: it.iva_alicuota ?? 21,
        orden: it.orden, comprar: it.comprar, cantidad_comprar: it.cantidad_comprar,
        remitido: it.remitido ?? false, es_mano_obra: it.es_mano_obra ?? false,
      })));
    } else if (!presupuestoId) {
      // nuevo
      setClienteId(clienteIdInicial ?? "");
      setMoneda("ARS"); setMargenGlobal(30); setValidez(15);
      setMostrarStockPdf(false); setObservaciones("");
      setCondicionIva("Responsable Inscripto"); setTcBillete("");
      setItems([]);
    }
  }, [open, existente, presupuestoId, clienteIdInicial]);

  // Al elegir cliente en un presupuesto nuevo, autocompletar su condición de IVA
  useEffect(() => {
    if (existente) return; // en edición no pisamos lo guardado
    if (!clienteId) return;
    const c = clientes.find((x) => x.id === clienteId);
    if (c?.condicion_iva) setCondicionIva(c.condicion_iva);
  }, [clienteId, clientes, existente]);

  // TC numérico (o null) para convertir ítems en otra moneda.
  const tcNum = useMemo(
    () => (tcBillete.trim() === "" ? null : Number(tcBillete) || null),
    [tcBillete],
  );
  const ctxMoneda = useMemo<CtxMoneda>(
    () => ({ monedaPres: moneda, tc: tcNum }),
    [moneda, tcNum],
  );

  const totales = useMemo(
    () => calcularTotales({ margen_global: margenGlobal, moneda, tc_billete: tcNum }, items),
    [items, margenGlobal, moneda, tcNum],
  );

  const esRI = condicionIva === "Responsable Inscripto";

  // ---- acciones de ítems ----
  const agregarDeStock = (inv: any) => {
    setItems((prev) => [...prev, {
      _key: crypto.randomUUID(), _esManual: false, _stock: inv.stock_disponible,
      item_id: inv.id, descripcion: inv.descripcion, unidad: inv.unidad ?? "ud.",
      cantidad: 1, costo_unitario: inv.precio_costo ?? 0, margen: null,
      moneda_costo: inv.moneda_costo ?? moneda, // hereda la moneda del producto
      iva_alicuota: 21,
      orden: prev.length, comprar: false, cantidad_comprar: null,
      remitido: false, es_mano_obra: false,
    }]);
    setBusqueda("");
  };

  const agregarManual = () => {
    setItems((prev) => [...prev, {
      _key: crypto.randomUUID(), _esManual: true, _stock: null,
      item_id: null, descripcion: "", unidad: "ud.",
      cantidad: 1, costo_unitario: 0, margen: null,
      moneda_costo: moneda,
      iva_alicuota: 21,
      orden: prev.length, comprar: false, cantidad_comprar: null,
      remitido: false, es_mano_obra: false,
    }]);
  };

  // Agregar un servicio del catálogo como ítem de mano de obra.
  const agregarServicio = (servicioId: string) => {
    const s = servicios.find((x) => x.id === servicioId);
    if (!s) return;
    setItems((prev) => [...prev, {
      _key: crypto.randomUUID(), _esManual: true, _stock: null,
      item_id: null, descripcion: s.nombre, unidad: s.unidad ?? "ud.",
      cantidad: 1, costo_unitario: s.precio_sugerido ?? 0, margen: null,
      moneda_costo: moneda,
      iva_alicuota: 21,
      orden: prev.length, comprar: false, cantidad_comprar: null,
      remitido: false, es_mano_obra: true,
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
    const tcNum = tcBillete.trim() === "" ? null : Number(tcBillete);
    if (moneda === "USD" && (tcNum == null || tcNum <= 0)) {
      toast.error("Cargá el tipo de cambio (TC BNA Billete) para un presupuesto en USD");
      return;
    }

    try {
      await guardar.mutateAsync({
        id: presupuestoId ?? undefined,
        datos: {
          cliente_id: clienteId, moneda, margen_global: margenGlobal,
          validez_dias: validez, mostrar_stock_pdf: mostrarStockPdf,
          observaciones: observaciones || null,
          condicion_iva: condicionIva,
          tc_billete: tcNum,
        },
        items: items.map(({ _key, _stock, _esManual, ...rest }) => rest),
      });
      toast.success(presupuestoId ? "Presupuesto actualizado" : "Presupuesto creado");
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Error: " + e.message);
    }
  };

  const clienteOptions = useMemo(
    () => clientes.map((c) => ({
      value: c.id,
      label: c.nombre,
      searchText: c.cuit ?? undefined,
      hint: c.condicion_iva === "Responsable Inscripto" ? "RI"
        : c.condicion_iva === "Consumidor Final" ? "CF"
        : c.condicion_iva === "Exento" ? "Exento" : undefined,
    })),
    [clientes],
  );

  const servicioOptions = useMemo(
    () => servicios.map((s) => ({
      value: s.id,
      label: s.nombre,
      searchText: s.descripcion ?? undefined,
      hint: s.precio_sugerido ? formatCurrency(s.precio_sugerido, "ARS") : undefined,
    })),
    [servicios],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-4xl max-h-[90vh] overflow-y-auto overflow-x-hidden">
        <h2 className="text-xl font-bold mb-3">
          {presupuestoId ? `Editar ${existente?.presupuesto_id ?? "presupuesto"}` : "Nuevo presupuesto"}
        </h2>

        {/* ---- Cabecera ---- */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-4">
          <div className="sm:col-span-2">
            <Label>Cliente *</Label>
            <SearchableSelect
              options={clienteOptions}
              value={clienteId || null}
              onChange={(v) => setClienteId(v ?? "")}
              placeholder="Buscá el cliente por nombre o CUIT…"
              emptyText="No hay clientes que coincidan"
            />
          </div>
          <div>
            <Label>Condición de IVA</Label>
            <Select value={condicionIva} onValueChange={(v) => setCondicionIva(v as CondicionIva)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {CONDICIONES_IVA.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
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
          <div>
            <Label>TC BNA Billete Venta {moneda === "USD" ? "*" : "(opcional)"}</Label>
            <Input type="number" value={tcBillete} placeholder="Ej: 1050"
              onChange={(e) => setTcBillete(e.target.value)} />
            <p className="text-[11px] text-muted-foreground mt-0.5">
              {moneda === "USD"
                ? "Obligatorio: convierte el total a pesos."
                : "Opcional: muestra el equivalente en dólares."}
            </p>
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

          {/* Servicios / mano de obra — buscador (escala mejor con muchos ítems) */}
          {servicios.length > 0 && (
            <div className="mb-2">
              <span className="text-xs text-muted-foreground">Mano de obra / servicios:</span>
              <BuscadorProductos
                options={servicioOptions}
                onSelect={agregarServicio}
                placeholder="Buscar servicio (fusión, certificación…)…"
              />
            </div>
          )}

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
                    {inv.marca && <span className="text-muted-foreground"> · {inv.marca}</span>}
                    <span className="text-muted-foreground"> · {inv.item_id}</span>
                    {inv.sku && <span className="text-muted-foreground"> · SKU {inv.sku}</span>}
                  </span>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {inv.moneda_costo === "USD" && <span className="text-primary font-medium">USD · </span>}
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
              const pu = precioUnitario(it, margenGlobal, ctxMoneda);
              const sub = subtotalItem(it, margenGlobal, ctxMoneda);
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
                  <div className="grid grid-cols-2 sm:grid-cols-7 gap-2 pl-6">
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
                        <Label className="text-xs">Costo neto</Label>
                        <Input type="number" value={it.costo_unitario}
                          onChange={(e) => actualizar(it._key, "costo_unitario", Number(e.target.value) || 0)} />
                      </div>
                    )}
                    {verMargen && (
                      <div>
                        <Label className="text-xs">Moneda costo</Label>
                        <Select
                          value={it.moneda_costo ?? moneda}
                          onValueChange={(v) => actualizar(it._key, "moneda_costo", v as "ARS" | "USD")}
                        >
                          <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ARS">ARS</SelectItem>
                            <SelectItem value="USD">USD</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    )}
                    {verMargen && (
                      <div>
                        <Label className="text-xs">Margen %</Label>
                        <Input type="number" value={it.margen ?? ""} placeholder={`${margenGlobal} (global)`}
                          onChange={(e) => actualizar(it._key, "margen", e.target.value === "" ? null : Number(e.target.value))} />
                      </div>
                    )}
                    <div>
                      <Label className="text-xs">IVA %</Label>
                      <Select
                        value={String(it.iva_alicuota)}
                        onValueChange={(v) => actualizar(it._key, "iva_alicuota", Number(v) as IvaAlicuota)}
                      >
                        <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {IVA_ALICUOTAS.map((a) => (
                            <SelectItem key={a} value={String(a)}>
                              {a === 0 ? "Exento" : `${a}%`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="flex flex-col justify-end">
                      <Label className="text-xs">Subtotal</Label>
                      <div className="h-9 flex items-center font-semibold text-sm">
                        {formatCurrency(sub, moneda)}
                      </div>
                    </div>
                  </div>
                  <div className="pl-6 flex items-center justify-between gap-3 flex-wrap">
                    <div className="text-xs text-muted-foreground flex gap-4 flex-wrap">
                      <span>P. unit.: {formatCurrency(pu, moneda)}</span>
                      {verMargen && (it.moneda_costo ?? moneda) !== moneda && (
                        <span className="text-amber-600 dark:text-amber-500">
                          Costo en {it.moneda_costo}
                          {tcNum ? ` · convertido al TC ${tcNum}` : " · falta TC para convertir"}
                        </span>
                      )}
                      {it._stock != null && <span>Stock: {it._stock}</span>}
                    </div>
                    <label className="flex items-center gap-1.5 text-xs">
                      <input type="checkbox" checked={it.es_mano_obra}
                        onChange={(e) => actualizar(it._key, "es_mano_obra", e.target.checked)} />
                      Mano de obra (no se remite)
                    </label>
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
            {esRI ? (
              <>
                <span className="text-muted-foreground">Neto: </span>
                <span className="font-semibold">{formatCurrency(totales.ventaTotal, moneda)}</span>
                <span className="text-muted-foreground ml-2">+ IVA {formatCurrency(totales.ivaTotal, moneda)}</span>
                <span className="text-muted-foreground"> = </span>
                <span className="text-lg font-bold">{formatCurrency(totales.totalConIva, moneda)}</span>
              </>
            ) : (
              <>
                <span className="text-muted-foreground">Total (IVA incl.): </span>
                <span className="text-lg font-bold">{formatCurrency(totales.totalConIva, moneda)}</span>
              </>
            )}
            {verMargen && (
              <span className="text-xs text-muted-foreground ml-3">
                Ganancia: {formatCurrency(totales.gananciaTotal, moneda)} ({totales.margenPromedio.toFixed(0)}%)
              </span>
            )}
            {/* Equivalencia en vivo con el TC */}
            {(() => {
              const tcN = tcBillete.trim() === "" ? null : Number(tcBillete);
              if (!tcN || tcN <= 0) return null;
              const otra = moneda === "USD" ? "ARS" : "USD";
              const equiv = moneda === "USD" ? totales.totalConIva * tcN : totales.totalConIva / tcN;
              return (
                <div className="text-xs text-primary mt-1">
                  ≈ {formatCurrency(equiv, otra as "ARS" | "USD")} <span className="text-muted-foreground">(al TC {tcN})</span>
                </div>
              );
            })()}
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
