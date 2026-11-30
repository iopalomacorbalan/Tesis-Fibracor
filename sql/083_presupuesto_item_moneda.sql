-- =========================================================================
-- 083_presupuesto_item_moneda.sql
-- Moneda del costo por ítem en el presupuesto.
--
-- Cada ítem puede cargarse en USD o ARS, sin importar la moneda del
-- presupuesto. Al calcular el total (y en el PDF) se convierte todo a la
-- moneda del presupuesto usando el TC (tc_billete). Un solo total coherente.
--
-- Agrega SOLO una columna. Idempotente. No toca RLS.
-- Por defecto, los ítems existentes quedan en la moneda del presupuesto
-- (se setea ARS como default pero el front usa la moneda del presupuesto
-- cuando la columna está en su valor por defecto para no romper históricos).
-- =========================================================================

ALTER TABLE public.presupuesto_items
  ADD COLUMN IF NOT EXISTS moneda_costo text
    CHECK (moneda_costo IN ('ARS', 'USD'));

COMMENT ON COLUMN public.presupuesto_items.moneda_costo IS
  'Moneda del costo_unitario de este ítem (ARS/USD). NULL = usa la moneda del presupuesto. Se convierte con el TC al totalizar.';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='presupuesto_items'
--     AND column_name='moneda_costo';
-- =========================================================================
