-- =========================================================================
-- 089_pendientes_urgentes.sql
-- Pendientes / urgentes con responsable, nacidos desde un reporte.
--
-- Un técnico, al cargar un reporte (sobre todo de avance), puede dejar un
-- pendiente: "falta material", "necesito asistencia remota", "reparación que
-- depende de un tercero", etc., asignándoselo a un responsable y con un
-- vencimiento (ej. 48 hs). Dirección ve todos los pendientes; cada usuario ve
-- los que creó o los que le asignaron. Desde el tablero, Dirección puede
-- agendar el pendiente como evento de Google Calendar (link prellenado).
--
-- Idempotente. RLS con el patrón de dos capas del equipo.
-- =========================================================================

CREATE TABLE IF NOT EXISTS public.pendientes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporte_id uuid REFERENCES public.reportes(id) ON DELETE SET NULL,
  obra_id uuid REFERENCES public.obras(id) ON DELETE SET NULL,
  tipo_pedido text NOT NULL DEFAULT 'otro'
    CHECK (tipo_pedido IN ('material','asistencia','reparacion','otro')),
  descripcion text NOT NULL,
  responsable_id uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  prioridad text NOT NULL DEFAULT 'urgente'
    CHECK (prioridad IN ('normal','urgente')),
  vence_el date,
  estado text NOT NULL DEFAULT 'abierto'
    CHECK (estado IN ('abierto','resuelto','cancelado')),
  resuelto_at timestamptz,
  creado_por uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pendientes_estado ON public.pendientes (estado);
CREATE INDEX IF NOT EXISTS idx_pendientes_responsable ON public.pendientes (responsable_id);
CREATE INDEX IF NOT EXISTS idx_pendientes_obra ON public.pendientes (obra_id);

ALTER TABLE public.pendientes ENABLE ROW LEVEL SECURITY;

-- VER: Dirección/Operaciones ven todos; el resto ve los que creó o le asignaron.
DROP POLICY IF EXISTS pendientes_ver ON public.pendientes;
CREATE POLICY pendientes_ver ON public.pendientes
  FOR SELECT TO authenticated
  USING (
    EXISTS (SELECT 1 FROM usuarios u
      WHERE u.id = auth.uid() AND u.activo = true
        AND u.area IN ('Direccion','Operaciones'))
    OR responsable_id = auth.uid()
    OR creado_por = auth.uid()
  );

-- CREAR: cualquier usuario activo puede dejar un pendiente (lo hace desde su reporte).
DROP POLICY IF EXISTS pendientes_ins ON public.pendientes;
CREATE POLICY pendientes_ins ON public.pendientes
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (SELECT 1 FROM usuarios u WHERE u.id = auth.uid() AND u.activo = true)
  );

-- EDITAR: Dirección/Operaciones, el responsable o el creador (para marcar resuelto, reasignar).
DROP POLICY IF EXISTS pendientes_upd ON public.pendientes;
CREATE POLICY pendientes_upd ON public.pendientes
  FOR UPDATE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM usuarios u
      WHERE u.id = auth.uid() AND u.activo = true
        AND u.area IN ('Direccion','Operaciones'))
    OR responsable_id = auth.uid()
    OR creado_por = auth.uid()
  );

-- BORRAR: solo Dirección.
DROP POLICY IF EXISTS pendientes_del ON public.pendientes;
CREATE POLICY pendientes_del ON public.pendientes
  FOR DELETE TO authenticated
  USING (
    EXISTS (SELECT 1 FROM usuarios u
      WHERE u.id = auth.uid() AND u.activo = true AND u.area = 'Direccion')
  );

COMMENT ON TABLE public.pendientes IS
  'Pendientes/urgentes con responsable, normalmente nacidos de un reporte. Dirección y Operaciones ven todos; el resto ve los propios (asignados o creados).';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT count(*) FROM public.pendientes;
-- =========================================================================
