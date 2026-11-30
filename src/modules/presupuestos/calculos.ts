import type { Presupuesto, PresupuestoItem } from "@/types/database";

/** Contexto de moneda del presupuesto para convertir ítems. */
export interface CtxMoneda {
  monedaPres: "ARS" | "USD";
  tc: number | null;   // pesos por dólar
}

/**
 * Convierte el costo de un ítem a la moneda del presupuesto usando el TC.
 * Si el ítem no tiene moneda propia (null) o coincide con la del presupuesto,
 * no convierte. Si falta el TC, devuelve el costo tal cual (no puede convertir).
 */
export function costoConvertido(
  item: Pick<PresupuestoItem, "costo_unitario" | "moneda_costo">,
  ctx: CtxMoneda,
): number {
  const monedaItem = item.moneda_costo ?? ctx.monedaPres;
  if (monedaItem === ctx.monedaPres) return item.costo_unitario;
  if (!ctx.tc || ctx.tc <= 0) return item.costo_unitario; // sin TC no se puede convertir
  // item en USD, presupuesto en ARS  -> * TC
  if (monedaItem === "USD" && ctx.monedaPres === "ARS") return item.costo_unitario * ctx.tc;
  // item en ARS, presupuesto en USD  -> / TC
  if (monedaItem === "ARS" && ctx.monedaPres === "USD") return item.costo_unitario / ctx.tc;
  return item.costo_unitario;
}

/** Margen efectivo de un ítem: el suyo, o el global del presupuesto. */
export function margenItem(item: Pick<PresupuestoItem, "margen">, margenGlobal: number): number {
  return item.margen ?? margenGlobal ?? 0;
}

/** Precio de venta unitario NETO (sin IVA), ya convertido a la moneda del presupuesto. */
export function precioUnitario(
  item: Pick<PresupuestoItem, "costo_unitario" | "margen" | "moneda_costo">,
  margenGlobal: number,
  ctx: CtxMoneda,
): number {
  const m = margenItem(item, margenGlobal);
  return costoConvertido(item, ctx) * (1 + m / 100);
}

/** Subtotal de venta NETO de un renglón (precio unitario neto * cantidad). */
export function subtotalItem(
  item: Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad" | "moneda_costo">,
  margenGlobal: number,
  ctx: CtxMoneda,
): number {
  return precioUnitario(item, margenGlobal, ctx) * item.cantidad;
}

/** Costo total de un renglón (sin margen), convertido. */
export function subtotalCosto(
  item: Pick<PresupuestoItem, "costo_unitario" | "cantidad" | "moneda_costo">,
  ctx: CtxMoneda,
): number {
  return costoConvertido(item, ctx) * item.cantidad;
}

/** Alícuota de IVA efectiva del ítem (por defecto 21 si no está cargada). */
export function alicuotaItem(item: Pick<PresupuestoItem, "iva_alicuota">): number {
  return item.iva_alicuota ?? 21;
}

/** Importe de IVA de un renglón = subtotal neto * alícuota%. */
export function ivaItem(
  item: Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad" | "iva_alicuota" | "moneda_costo">,
  margenGlobal: number,
  ctx: CtxMoneda,
): number {
  return subtotalItem(item, margenGlobal, ctx) * (alicuotaItem(item) / 100);
}

export interface TotalesPresupuesto {
  costoTotal: number;
  ventaTotal: number;
  gananciaTotal: number;
  margenPromedio: number;
  ivaTotal: number;
  totalConIva: number;
  ivaPorAlicuota: Record<string, number>;
}

type ItemCalc = Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad" | "iva_alicuota" | "moneda_costo">;

/** Totales del presupuesto completo, con desglose de IVA, todo en la moneda del presupuesto. */
export function calcularTotales(
  presupuesto: Pick<Presupuesto, "margen_global" | "moneda" | "tc_billete">,
  items: Array<ItemCalc>,
): TotalesPresupuesto {
  const margenGlobal = presupuesto.margen_global ?? 0;
  const ctx: CtxMoneda = {
    monedaPres: (presupuesto.moneda ?? "ARS") as "ARS" | "USD",
    tc: presupuesto.tc_billete ?? null,
  };
  let costoTotal = 0;
  let ventaTotal = 0;
  let ivaTotal = 0;
  const ivaPorAlicuota: Record<string, number> = {};

  for (const it of items) {
    costoTotal += subtotalCosto(it, ctx);
    const neto = subtotalItem(it, margenGlobal, ctx);
    ventaTotal += neto;
    const ali = alicuotaItem(it);
    if (ali > 0) {
      const iva = neto * (ali / 100);
      ivaTotal += iva;
      const key = String(ali);
      ivaPorAlicuota[key] = (ivaPorAlicuota[key] ?? 0) + iva;
    }
  }

  const gananciaTotal = ventaTotal - costoTotal;
  const margenPromedio = costoTotal > 0 ? (gananciaTotal / costoTotal) * 100 : 0;
  const totalConIva = ventaTotal + ivaTotal;

  return {
    costoTotal, ventaTotal, gananciaTotal, margenPromedio,
    ivaTotal, totalConIva, ivaPorAlicuota,
  };
}

/** Convierte un monto en USD a ARS con el TC. */
export function usdAArs(montoUsd: number, tcBillete: number | null | undefined): number {
  if (!tcBillete || tcBillete <= 0) return montoUsd;
  return montoUsd * tcBillete;
}
