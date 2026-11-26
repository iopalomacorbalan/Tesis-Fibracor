-- =========================================================================
-- 076_presupuestos_iva_tc.sql
-- Módulo de Presupuestos — Etapa 2 (parte de datos)
--
-- Agrega SOLO columnas (no crea tablas nuevas). Se apoya en remitos/obras
-- que ya existen; el flujo de confirmación reutiliza useCrearRemito /
-- useCrearObra desde el front.
--
-- Cambios:
--   clientes
--     + condicion_iva         default de la condición de IVA del cliente
--   presupuestos
--     + condicion_iva         condición IVA tomada al cotizar (RI/CF/Exento)
--     + tc_billete            tipo de cambio BNA Billete Venta (manual)
--     + remito_id             enlace al remito generado al confirmar
--   presupuesto_items
--     + iva_alicuota          % de IVA del ítem (21 / 10.5 / 27 / 0)
--     + remitido              true si el ítem ya fue volcado a un remito
--
-- Idempotente (ADD COLUMN IF NOT EXISTS). No toca RLS (las políticas de 075
-- siguen cubriendo estas tablas).
-- =========================================================================

-- ====== CLIENTES: condición de IVA por defecto ======
ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS condicion_iva text
    DEFAULT 'Responsable Inscripto'
    CHECK (condicion_iva IN ('Responsable Inscripto', 'Consumidor Final', 'Exento'));

COMMENT ON COLUMN public.clientes.condicion_iva IS
  'Condición de IVA por defecto del cliente; se autocompleta al crear un presupuesto y puede pisarse ahí.';

-- ====== PRESUPUESTOS: condición de IVA, tipo de cambio y enlace a remito ======
ALTER TABLE public.presupuestos
  ADD COLUMN IF NOT EXISTS condicion_iva text
    DEFAULT 'Responsable Inscripto'
    CHECK (condicion_iva IN ('Responsable Inscripto', 'Consumidor Final', 'Exento'));

ALTER TABLE public.presupuestos
  ADD COLUMN IF NOT EXISTS tc_billete numeric;

ALTER TABLE public.presupuestos
  ADD COLUMN IF NOT EXISTS remito_id uuid REFERENCES public.remitos(id) ON DELETE SET NULL;

COMMENT ON COLUMN public.presupuestos.condicion_iva IS
  'Condición de IVA usada en este presupuesto. RI: se discrimina IVA. CF/Exento: se muestra total final con IVA incluido.';
COMMENT ON COLUMN public.presupuestos.tc_billete IS
  'Tipo de cambio BNA Billete Venta cargado manualmente. Se usa para convertir costos en USD a pesos. NULL si no aplica.';
COMMENT ON COLUMN public.presupuestos.remito_id IS
  'Remito generado desde este presupuesto al confirmarlo (Etapa 2). NULL si todavía no se generó.';

CREATE INDEX IF NOT EXISTS idx_presupuestos_remito ON public.presupuestos(remito_id);

-- ====== PRESUPUESTO_ITEMS: alícuota de IVA y marca de remitido ======
ALTER TABLE public.presupuesto_items
  ADD COLUMN IF NOT EXISTS iva_alicuota numeric NOT NULL DEFAULT 21
    CHECK (iva_alicuota IN (0, 10.5, 21, 27));

ALTER TABLE public.presupuesto_items
  ADD COLUMN IF NOT EXISTS remitido boolean NOT NULL DEFAULT false;

-- Marca de mano de obra: los ítems de inventario (item_id no nulo) son
-- materiales; los manuales pueden ser material o mano de obra. Este flag
-- permite excluir la mano de obra del remito automáticamente.
ALTER TABLE public.presupuesto_items
  ADD COLUMN IF NOT EXISTS es_mano_obra boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.presupuesto_items.iva_alicuota IS
  '% de IVA del ítem: 21 (general), 10.5, 27, o 0 (exento/mano de obra sin IVA si corresponde).';
COMMENT ON COLUMN public.presupuesto_items.remitido IS
  'true si este ítem (material) ya fue incluido en un remito generado desde el presupuesto.';
COMMENT ON COLUMN public.presupuesto_items.es_mano_obra IS
  'true = mano de obra (no remitible). Los ítems de stock nunca son mano de obra; se usa en manuales.';

-- =========================================================================
-- Verificación rápida (solo lectura; no modifica nada):
--   SELECT column_name FROM information_schema.columns
--   WHERE table_schema='public' AND table_name='presupuestos'
--     AND column_name IN ('condicion_iva','tc_billete','remito_id');
-- =========================================================================
