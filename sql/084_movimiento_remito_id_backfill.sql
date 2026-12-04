-- =========================================================================
-- 084_movimiento_remito_id_backfill.sql
-- Marcar qué movimientos de Retiro fueron creados por un remito.
--
-- Contexto: al crear un remito en modo "entrega directa" con descuento de
-- stock, se genera un movimiento 'Retiro'. Hasta ahora ese movimiento NO
-- guardaba el remito_id (quedaba en NULL), así que no había forma fiable de
-- saber que el retiro "pertenece" al remito. Lo necesitamos para que, al
-- borrar el remito o un ítem, se pueda borrar también ese retiro y el stock
-- vuelva al inventario (el trigger movimientos_recalc_stock recalcula solo).
--
-- Los retiros que vienen de una OBRA (el técnico ya los había hecho) NO se
-- tocan: tienen obra_id poblado y no deben revertirse al borrar el remito.
--
-- Este backfill vincula los retiros existentes creados por remito usando:
--   1) el remito_item que ya los referencia (ri.movimiento_id), que es la
--      relación real y precisa; y
--   2) como respaldo, el texto "remito REM-XXX" en las observaciones.
-- Idempotente: solo completa remito_id donde está NULL.
-- =========================================================================

-- 1) Vía la relación remito_items.movimiento_id (la más precisa).
--    Solo retiros de entrega directa (obra_id IS NULL): los de obra no se tocan.
UPDATE public.movimientos m
SET remito_id = ri.remito_id
FROM public.remito_items ri
WHERE ri.movimiento_id = m.id
  AND m.tipo = 'Retiro'
  AND m.remito_id IS NULL
  AND m.obra_id IS NULL;

-- 2) Respaldo por observaciones "remito REM-XXX (entrega directa)" para
--    retiros que por alguna razón no quedaron referenciados en remito_items.
UPDATE public.movimientos m
SET remito_id = r.id
FROM public.remitos r
WHERE m.tipo = 'Retiro'
  AND m.remito_id IS NULL
  AND m.obra_id IS NULL
  AND m.observaciones LIKE '%remito ' || r.remito_id || '%';

-- Índice para que borrar por remito sea rápido.
CREATE INDEX IF NOT EXISTS idx_movimientos_remito_id
  ON public.movimientos (remito_id)
  WHERE remito_id IS NOT NULL;

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT count(*) AS retiros_entrega_directa,
--          count(remito_id) AS con_remito_id
--   FROM public.movimientos
--   WHERE tipo='Retiro' AND obra_id IS NULL;
-- =========================================================================
