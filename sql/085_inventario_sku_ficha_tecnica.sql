-- =========================================================================
-- 085_inventario_sku_ficha_tecnica.sql
-- Código alternativo / SKU y URL de ficha técnica por producto de stock.
--
-- - sku: código alternativo del producto (p. ej. código del fabricante o
--   del proveedor). Buscable y mostrado donde aparece el ítem. Distinto de
--   item_id (código interno) y de codigo_barras.
-- - ficha_tecnica_url: link a la página oficial / ficha técnica del producto.
--   El presupuesto lo hereda por relación (no se copia), así que corregir el
--   link en el producto actualiza todos los presupuestos. En el PDF, la
--   descripción del ítem se vuelve un enlace clickeable a esta URL.
--
-- Agrega solo dos columnas de texto, nullables. Idempotente. No toca RLS.
-- =========================================================================

ALTER TABLE public.inventario
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS ficha_tecnica_url text;

COMMENT ON COLUMN public.inventario.sku IS
  'Código alternativo / SKU del producto (fabricante o proveedor). Buscable y visible en presupuestos.';
COMMENT ON COLUMN public.inventario.ficha_tecnica_url IS
  'URL de la ficha técnica / página oficial del producto. En el PDF del presupuesto, la descripción enlaza acá.';

-- Índice para búsqueda por SKU (prefijo, case-insensitive).
CREATE INDEX IF NOT EXISTS idx_inventario_sku
  ON public.inventario (lower(sku))
  WHERE sku IS NOT NULL;

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='inventario'
--     AND column_name IN ('sku','ficha_tecnica_url');
-- =========================================================================
