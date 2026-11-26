-- =========================================================================
-- 078_compras_presupuesto.sql
-- Vincula una orden de compra con el presupuesto que la originó.
--
-- Un presupuesto puede generar varias OC (una por proveedor), por eso el
-- vínculo va en compras (cada compra apunta a un presupuesto), no en
-- presupuestos. Sirve para rastrear que el material comprado era de ese
-- presupuesto y, cuando ingresa, ofrecer generar el remito.
--
-- Agrega SOLO una columna. Idempotente. No toca RLS.
-- =========================================================================

ALTER TABLE public.compras
  ADD COLUMN IF NOT EXISTS presupuesto_id uuid
    REFERENCES public.presupuestos(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.compras.presupuesto_id IS
  'Presupuesto que originó esta OC (faltantes al confirmar). NULL si la OC no viene de un presupuesto.';

CREATE INDEX IF NOT EXISTS idx_compras_presupuesto ON public.compras(presupuesto_id);

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='compras'
--     AND column_name='presupuesto_id';
-- =========================================================================
