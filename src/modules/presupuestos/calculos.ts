import type { Presupuesto, PresupuestoItem } from "@/types/database";

/** Margen efectivo de un ítem: el suyo, o el global del presupuesto. */
export function margenItem(item: Pick<PresupuestoItem, "margen">, margenGlobal: number): number {
  return item.margen ?? margenGlobal ?? 0;
}

/** Precio de venta unitario = costo + margen%. */
export function precioUnitario(item: Pick<PresupuestoItem, "costo_unitario" | "margen">, margenGlobal: number): number {
  const m = margenItem(item, margenGlobal);
  return item.costo_unitario * (1 + m / 100);
}

/** Subtotal de venta de un renglón (precio unitario * cantidad). */
export function subtotalItem(item: Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad">, margenGlobal: number): number {
  return precioUnitario(item, margenGlobal) * item.cantidad;
}

/** Costo total de un renglón (sin margen). */
export function subtotalCosto(item: Pick<PresupuestoItem, "costo_unitario" | "cantidad">): number {
  return item.costo_unitario * item.cantidad;
}

export interface TotalesPresupuesto {
  costoTotal: number;   // suma de costos (sin margen)
  ventaTotal: number;   // suma de precios de venta
  gananciaTotal: number; // venta - costo
  margenPromedio: number; // % promedio ponderado
}

/** Totales del presupuesto completo. */
export function calcularTotales(
  presupuesto: Pick<Presupuesto, "margen_global">,
  items: Array<Pick<PresupuestoItem, "costo_unitario" | "margen" | "cantidad">>,
): TotalesPresupuesto {
  const margenGlobal = presupuesto.margen_global ?? 0;
  let costoTotal = 0;
  let ventaTotal = 0;
  for (const it of items) {
    costoTotal += subtotalCosto(it);
    ventaTotal += subtotalItem(it, margenGlobal);
  }
  const gananciaTotal = ventaTotal - costoTotal;
  const margenPromedio = costoTotal > 0 ? (gananciaTotal / costoTotal) * 100 : 0;
  return { costoTotal, ventaTotal, gananciaTotal, margenPromedio };
}
