-- =========================================================================
-- 088_reportes_plantillas.sql
-- Plantillas estructuradas de reporte: Actuación Técnica y Avance de Obra.
--
-- Hasta ahora el reporte era uno genérico (descripción, trabajos, pendientes,
-- horario, asistentes, fotos). Se agrega un campo `tipo` para elegir plantilla
-- al crear, y columnas por cada campo de las dos plantillas que pidió Dirección.
--
-- Todas las columnas nuevas son nullable (o con default) y `tipo` arranca en
-- 'general' → los reportes históricos quedan intactos.
--
-- Mapeo de campos existentes que se reutilizan:
--   trabajos_realizados -> "Trabajo realizado" (actuación) / se mantiene
--   pendientes          -> "Observaciones / Pendientes"
--   descripcion         -> resumen general (ambas)
--   hora_entrada/salida -> "Horario" (ambas)
--   reporte_tecnicos    -> "Técnicos / Cuadrilla" (ambas)
--   reporte_fotos       -> fotos adjuntas (ambas)
-- Idempotente. No toca RLS.
-- =========================================================================

ALTER TABLE public.reportes
  ADD COLUMN IF NOT EXISTS tipo text NOT NULL DEFAULT 'general'
    CHECK (tipo IN ('general','actuacion','avance')),

  -- Comunes nuevas
  ADD COLUMN IF NOT EXISTS contacto_sitio text,
  ADD COLUMN IF NOT EXISTS materiales_usados text,

  -- Actuación técnica
  ADD COLUMN IF NOT EXISTS falla_reportada text,
  ADD COLUMN IF NOT EXISTS causa_encontrada text,
  ADD COLUMN IF NOT EXISTS ubicacion_exacta text,
  ADD COLUMN IF NOT EXISTS pruebas_mediciones text,
  ADD COLUMN IF NOT EXISTS estado_final text
    CHECK (estado_final IS NULL OR estado_final IN ('resuelto','provisorio','pendiente')),
  ADD COLUMN IF NOT EXISTS foto_antes boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS foto_despues boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS foto_etiquetas boolean NOT NULL DEFAULT false,

  -- Avance de obra
  ADD COLUMN IF NOT EXISTS sector text,
  ADD COLUMN IF NOT EXISTS avance_canalizacion text,
  ADD COLUMN IF NOT EXISTS avance_tendido text,
  ADD COLUMN IF NOT EXISTS avance_conectorizacion text,
  ADD COLUMN IF NOT EXISTS pct_avance numeric,
  ADD COLUMN IF NOT EXISTS cambios_plano text,
  ADD COLUMN IF NOT EXISTS demoras_impedimentos text,
  ADD COLUMN IF NOT EXISTS faltantes_urgentes text,
  ADD COLUMN IF NOT EXISTS objetivo_manana text,
  ADD COLUMN IF NOT EXISTS sector_limpio boolean;

COMMENT ON COLUMN public.reportes.tipo IS
  'Plantilla del reporte: general (histórico), actuacion (actuación técnica), avance (avance de obra).';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT tipo, count(*) FROM public.reportes GROUP BY tipo;
-- =========================================================================
