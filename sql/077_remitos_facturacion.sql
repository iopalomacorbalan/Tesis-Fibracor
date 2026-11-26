-- =========================================================================
-- 077_remitos_facturacion.sql
-- Estado de facturación del remito (para el tablero "Pendientes" del CRM).
--
-- Un remito firmado (entregado) queda "pendiente de facturar" hasta que
-- alguien lo marca como facturado o indica que no requiere factura (porque
-- ya se había facturado antes y solo faltaba entregarlo).
--
-- Agrega SOLO columnas. Idempotente (ADD COLUMN IF NOT EXISTS). No toca RLS.
-- =========================================================================

ALTER TABLE public.remitos
  ADD COLUMN IF NOT EXISTS facturacion_estado text NOT NULL DEFAULT 'pendiente'
    CHECK (facturacion_estado IN ('pendiente', 'facturado', 'no_requiere'));

ALTER TABLE public.remitos
  ADD COLUMN IF NOT EXISTS facturado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL;

ALTER TABLE public.remitos
  ADD COLUMN IF NOT EXISTS facturado_at timestamptz;

COMMENT ON COLUMN public.remitos.facturacion_estado IS
  'Estado de facturación: pendiente (firmado y aún por facturar), facturado, o no_requiere (ya facturado antes / no corresponde).';
COMMENT ON COLUMN public.remitos.facturado_por IS
  'Usuario que marcó el estado de facturación (facturado / no_requiere).';
COMMENT ON COLUMN public.remitos.facturado_at IS
  'Fecha/hora en que se marcó el estado de facturación.';

-- Índice para el tablero de pendientes (remitos firmados por facturar).
CREATE INDEX IF NOT EXISTS idx_remitos_facturacion
  ON public.remitos(facturacion_estado)
  WHERE facturacion_estado = 'pendiente';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='remitos'
--     AND column_name IN ('facturacion_estado','facturado_por','facturado_at');
-- =========================================================================
