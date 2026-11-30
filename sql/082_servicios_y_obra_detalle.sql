-- =========================================================================
-- 082_servicios_y_obra_detalle.sql
-- Catálogo de servicios (mano de obra) + detalle de obra separado.
--
-- 1) Tabla `servicios`: catálogo editable de mano de obra / servicios
--    (Fusión, Certificación, Hora técnica, etc.) para elegir al armar un
--    presupuesto. Lo administran Dirección/Comercial/Contabilidad.
--
-- 2) `obras`: dos campos de texto para que, al crear la obra desde un
--    presupuesto, queden separados y editables:
--      - materiales_detalle: lista de materiales a llevar (sin precios)
--      - mano_obra_detalle: tareas de mano de obra / servicios
--    El técnico los ve en la obra; se pueden editar para detallar tareas.
--
-- Idempotente. RLS en servicios con el patrón de dos capas del equipo.
-- =========================================================================

-- ====== 1) CATÁLOGO DE SERVICIOS ======
CREATE TABLE IF NOT EXISTS public.servicios (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre text NOT NULL,
  descripcion text,
  unidad text DEFAULT 'ud.',
  precio_sugerido numeric DEFAULT 0,
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

COMMENT ON TABLE public.servicios IS
  'Catálogo de servicios / mano de obra (Fusión, Certificación, Hora técnica, etc.) para presupuestos.';

-- updated_at automático (reusa el trigger del equipo si existe)
DROP TRIGGER IF EXISTS trg_servicios_updated ON public.servicios;
CREATE TRIGGER trg_servicios_updated
  BEFORE UPDATE ON public.servicios
  FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ---- RLS servicios ----
ALTER TABLE public.servicios ENABLE ROW LEVEL SECURITY;

-- Lectura: cualquier usuario autenticado (los técnicos pueden ver nombres).
DROP POLICY IF EXISTS servicios_ver ON public.servicios;
CREATE POLICY servicios_ver ON public.servicios
  FOR SELECT TO authenticated
  USING (true);

-- Escritura (insert/update/delete): Dirección / Comercial / Contabilidad,
-- o quien tenga permiso de editar la ruta /crm/presupuestos.
DROP POLICY IF EXISTS servicios_ins ON public.servicios;
CREATE POLICY servicios_ins ON public.servicios
  FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM usuarios u
      WHERE u.id = auth.uid() AND u.activo = true
        AND u.area IN ('Direccion','Comercial','Contabilidad'))
  );

DROP POLICY IF EXISTS servicios_upd ON public.servicios;
CREATE POLICY servicios_upd ON public.servicios
  FOR UPDATE TO authenticated
  USING (
    (SELECT tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM usuarios u
      WHERE u.id = auth.uid() AND u.activo = true
        AND u.area IN ('Direccion','Comercial','Contabilidad'))
  );

DROP POLICY IF EXISTS servicios_del ON public.servicios;
CREATE POLICY servicios_del ON public.servicios
  FOR DELETE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM usuarios u
      WHERE u.id = auth.uid() AND u.activo = true
        AND u.area IN ('Direccion','Comercial'))
  );

-- Algunos servicios de ejemplo (solo si la tabla está vacía).
INSERT INTO public.servicios (nombre, unidad)
SELECT * FROM (VALUES
  ('Fusión de fibra óptica', 'fusión'),
  ('Certificación de enlace', 'enlace'),
  ('Instalación / tendido', 'hs'),
  ('Hora técnica', 'hs'),
  ('Mano de obra general', 'global')
) AS v(nombre, unidad)
WHERE NOT EXISTS (SELECT 1 FROM public.servicios);

-- ====== 2) DETALLE SEPARADO EN OBRAS ======
ALTER TABLE public.obras
  ADD COLUMN IF NOT EXISTS materiales_detalle text;
ALTER TABLE public.obras
  ADD COLUMN IF NOT EXISTS mano_obra_detalle text;

COMMENT ON COLUMN public.obras.materiales_detalle IS
  'Materiales a llevar (sin precios), volcados desde el presupuesto al crear la obra. Editable.';
COMMENT ON COLUMN public.obras.mano_obra_detalle IS
  'Tareas de mano de obra / servicios, volcados desde el presupuesto al crear la obra. Editable.';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT count(*) FROM public.servicios;
--   SELECT column_name FROM information_schema.columns
--     WHERE table_schema='public' AND table_name='obras'
--       AND column_name IN ('materiales_detalle','mano_obra_detalle');
-- =========================================================================
