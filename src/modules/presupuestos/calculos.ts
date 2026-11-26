import type { Presupuesto, PresupuestoItem } from "@/types/database";

/** Margen efectivo de un ítem: el suyo, o el global del presupuesto. */
export function margenItem(item: Pick<PresupuestoItem, "margen">, margenGlobal: number): number {
  return item.margen ?? margenGlobal ?? 0;
}

/** Precio de venta unitario NETO (sin IVA) = costo + margen%. */
export function precioUnitario(item: Pick<PresupuestoItem, "costo_unitario" | "margen">, margenGlobal: number): number {
  const m = margenItem(item, margenGlobal);
  return item.costo_unitario * (1 + m / 100);
}

/** Subtotal de venta NETO de un renglón (precio unitario neto * cantidad). */
export function subtotalItem(item: Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad">, margenGlobal: number): number {
  return precioUnitario(item, margenGlobal) * item.cantidad;
}

/** Costo total de un renglón (sin margen). */
export function subtotalCosto(item: Pick<PresupuestoItem, "costo_unitario" | "cantidad">): number {
  return item.costo_unitario * item.cantidad;
}

/** Alícuota de IVA efectiva del ítem (por defecto 21 si no está cargada). */
export function alicuotaItem(item: Pick<PresupuestoItem, "iva_alicuota">): number {
  return item.iva_alicuota ?? 21;
}

/** Importe de IVA de un renglón = subtotal neto * alícuota%. */
export function ivaItem(
  item: Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad" | "iva_alicuota">,
  margenGlobal: number,
): number {
  return subtotalItem(item, margenGlobal) * (alicuotaItem(item) / 100);
}

export interface TotalesPresupuesto {
  costoTotal: number;        // suma de costos (sin margen)
  ventaTotal: number;        // suma de precios de venta NETOS (sin IVA) = subtotal/base imponible
  gananciaTotal: number;     // venta neta - costo
  margenPromedio: number;    // % promedio ponderado
  ivaTotal: number;          // suma de IVA de todos los renglones
  totalConIva: number;       // ventaTotal + ivaTotal
  ivaPorAlicuota: Record<string, number>; // { "21": monto, "10.5": monto, ... } (solo alícuotas > 0 presentes)
}

type ItemCalc = Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad" | "iva_alicuota">;

/** Totales del presupuesto completo, con desglose de IVA. */
export function calcularTotales(
  presupuesto: Pick<Presupuesto, "margen_global">,
  items: Array<ItemCalc>,
): TotalesPresupuesto {
  const margenGlobal = presupuesto.margen_global ?? 0;
  let costoTotal = 0;
  let ventaTotal = 0;
  let ivaTotal = 0;
  const ivaPorAlicuota: Record<string, number> = {};

  for (const it of items) {
    costoTotal += subtotalCosto(it);
    const neto = subtotalItem(it, margenGlobal);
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

/**
 * Convierte un monto en USD a ARS con el TC Billete.
 * Devuelve el mismo monto si falta el TC (o es <= 0).
 */
export function usdAArs(montoUsd: number, tcBillete: number | null | undefined): number {
  if (!tcBillete || tcBillete <= 0) return montoUsd;
  return montoUsd * tcBillete;
}
