-- =========================================================================
-- 086_inventario_marca.sql
-- Marca / fabricante del producto de stock.
--
-- - marca: texto libre con autocompletado en el front (sugiere las marcas
--   ya cargadas para evitar duplicados tipo "Fujikura" vs "FUJIKURA").
--   Buscable y visible en catálogo, presupuestos y remitos.
--
-- Agrega solo una columna de texto, nullable. Idempotente. No toca RLS.
-- =========================================================================

ALTER TABLE public.inventario
  ADD COLUMN IF NOT EXISTS marca text;

COMMENT ON COLUMN public.inventario.marca IS
  'Marca / fabricante del producto (p. ej. Fujikura, Panduit). Buscable y visible en presupuestos y remitos.';

-- Índice para búsqueda por marca (case-insensitive).
CREATE INDEX IF NOT EXISTS idx_inventario_marca
  ON public.inventario (lower(marca))
  WHERE marca IS NOT NULL;

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='inventario'
--     AND column_name='marca';
-- =========================================================================
