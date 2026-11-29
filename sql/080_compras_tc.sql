-- =========================================================================
-- 080_compras_tc.sql
-- Tipo de cambio de la orden de compra.
--
-- Cuando la OC está en USD, se carga un TC (billete) para mostrar el total
-- equivalente en pesos como referencia. La OC sigue siendo de una sola
-- moneda; el TC es informativo/conversión.
--
-- Agrega SOLO una columna. Idempotente. No toca RLS.
-- =========================================================================

ALTER TABLE public.compras
  ADD COLUMN IF NOT EXISTS tc_billete numeric;

COMMENT ON COLUMN public.compras.tc_billete IS
  'Tipo de cambio (billete) cargado manualmente cuando la OC es en USD, para ver el equivalente en pesos. NULL si no aplica.';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='compras' AND column_name='tc_billete';
-- =========================================================================
