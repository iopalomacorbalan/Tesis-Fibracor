-- =========================================================================
-- 087_inventario_moneda_costo.sql
-- Moneda del costo por producto de stock (ARS / USD).
--
-- Hasta ahora precio_costo y precio_lista eran números "pelados" que la app
-- asumía en pesos. Con esto cada producto declara en qué moneda están sus
-- precios. Al agregar el producto a un presupuesto, el ítem hereda esta
-- moneda (moneda_costo del presupuesto_item) y se convierte con el TC a la
-- moneda del presupuesto (motor de conversión ya existente, SQL 083).
--
-- Default 'ARS': todo lo ya cargado queda en pesos, no se altera nada.
-- Idempotente. No toca RLS.
-- =========================================================================

ALTER TABLE public.inventario
  ADD COLUMN IF NOT EXISTS moneda_costo text
    NOT NULL DEFAULT 'ARS'
    CHECK (moneda_costo IN ('ARS','USD'));

COMMENT ON COLUMN public.inventario.moneda_costo IS
  'Moneda en que está cargado el precio_costo/precio_lista del producto (ARS/USD). El presupuesto hereda esta moneda por ítem y convierte con el TC.';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT moneda_costo, count(*) FROM public.inventario GROUP BY moneda_costo;
-- =========================================================================
