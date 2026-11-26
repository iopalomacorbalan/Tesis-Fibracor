-- =========================================================================
-- 075_presupuestos.sql
-- Módulo de Cotizaciones / Presupuestos (Etapa 1)
--
-- Crea:
--   - tabla presupuestos (cabecera: cliente, moneda, margen global, estado)
--   - tabla presupuesto_items (renglones: stock o manual, costo, margen, cant)
--   - trigger de código legible PRES-XXX
--   - RLS por módulo '/crm/presupuestos' usando el sistema nuevo (tiene_modulo)
--
-- Idempotente. Sigue los mismos patrones que el equipo ya usa
-- (set_reporte_id para el código, tiene_modulo/nivel_modulo para permisos).
-- =========================================================================

-- ===== TABLA CABECERA =====
CREATE TABLE IF NOT EXISTS public.presupuestos (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  presupuesto_id text UNIQUE,                     -- código legible PRES-001
  cliente_id uuid REFERENCES public.clientes(id) ON DELETE SET NULL,
  fecha date DEFAULT CURRENT_DATE NOT NULL,
  validez_dias integer DEFAULT 15,
  moneda text DEFAULT 'ARS' NOT NULL CHECK (moneda IN ('ARS', 'USD')),
  margen_global numeric DEFAULT 0 NOT NULL,       -- % de ganancia por defecto para los ítems
  estado text DEFAULT 'Pendiente' NOT NULL
    CHECK (estado IN ('Pendiente', 'Confirmado', 'Rechazado')),
  mostrar_stock_pdf boolean DEFAULT false NOT NULL,
  observaciones text,
  -- vínculos de la Etapa 2 (obra / nada por ahora); se llenan al confirmar
  obra_id uuid REFERENCES public.obras(id) ON DELETE SET NULL,
  created_by uuid REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

COMMENT ON TABLE public.presupuestos IS 'Cotizaciones a clientes. margen_global es % por defecto; cada ítem puede sobreescribirlo.';
COMMENT ON COLUMN public.presupuestos.mostrar_stock_pdf IS 'Si true, el PDF incluye la columna de stock disponible de cada ítem.';

CREATE INDEX IF NOT EXISTS idx_presupuestos_cliente ON public.presupuestos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_presupuestos_estado ON public.presupuestos(estado);
CREATE INDEX IF NOT EXISTS idx_presupuestos_fecha ON public.presupuestos(fecha DESC);

-- ===== TABLA ÍTEMS =====
CREATE TABLE IF NOT EXISTS public.presupuesto_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL PRIMARY KEY,
  presupuesto_id uuid NOT NULL REFERENCES public.presupuestos(id) ON DELETE CASCADE,
  item_id uuid REFERENCES public.inventario(id) ON DELETE SET NULL,  -- NULL = ítem manual
  descripcion text NOT NULL,                      -- descripción (de stock o manual)
  unidad text DEFAULT 'ud.',
  cantidad numeric(12,2) DEFAULT 1 NOT NULL CHECK (cantidad > 0),
  costo_unitario numeric(14,2) DEFAULT 0 NOT NULL, -- costo en la moneda del presupuesto
  margen numeric,                                  -- % de ganancia del ítem; NULL = usa margen_global
  orden integer DEFAULT 0,                         -- para ordenar los renglones
  -- Etapa 2: marca de compra al confirmar
  comprar boolean DEFAULT false NOT NULL,          -- lo tilda el usuario al confirmar
  cantidad_comprar numeric(12,2),                  -- cuánto comprar (puede ser < cantidad)
  created_at timestamptz DEFAULT now()
);

COMMENT ON COLUMN public.presupuesto_items.item_id IS 'FK a inventario. NULL = ítem cargado manualmente.';
COMMENT ON COLUMN public.presupuesto_items.margen IS '% de ganancia del ítem. NULL = usa el margen_global del presupuesto.';
COMMENT ON COLUMN public.presupuesto_items.comprar IS 'Etapa 2: marcado al confirmar para generar pedido de compra.';

CREATE INDEX IF NOT EXISTS idx_presupuesto_items_presupuesto ON public.presupuesto_items(presupuesto_id);
CREATE INDEX IF NOT EXISTS idx_presupuesto_items_item ON public.presupuesto_items(item_id);

-- ===== CÓDIGO LEGIBLE PRES-XXX (mismo patrón que set_reporte_id) =====
CREATE OR REPLACE FUNCTION public.set_presupuesto_id() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
DECLARE
  v_next_n int;
  v_attempt int := 0;
BEGIN
  IF NEW.presupuesto_id IS NULL OR NEW.presupuesto_id = '' THEN
    LOOP
      v_attempt := v_attempt + 1;
      SELECT COALESCE(MAX(NULLIF(REGEXP_REPLACE(presupuesto_id, '[^0-9]', '', 'g'), '')::int), 0) + 1
      INTO v_next_n
      FROM public.presupuestos;
      NEW.presupuesto_id := 'PRES-' || LPAD(v_next_n::text, 3, '0');
      EXIT WHEN NOT EXISTS (
        SELECT 1 FROM public.presupuestos WHERE presupuesto_id = NEW.presupuesto_id
      );
      IF v_attempt >= 10 THEN
        RAISE EXCEPTION 'No se pudo generar un presupuesto_id único';
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_set_presupuesto_id ON public.presupuestos;
CREATE TRIGGER trg_set_presupuesto_id
  BEFORE INSERT ON public.presupuestos
  FOR EACH ROW EXECUTE FUNCTION public.set_presupuesto_id();

-- updated_at automático (reusa la función estándar del proyecto)
DROP TRIGGER IF EXISTS trg_presupuestos_updated ON public.presupuestos;
CREATE TRIGGER trg_presupuestos_updated
  BEFORE UPDATE ON public.presupuestos
  FOR EACH ROW EXECUTE FUNCTION public.trigger_set_updated_at();

-- ===== RLS POR MÓDULO (mismo patrón de 2 capas que el 074) =====
-- Ruta de permiso: '/crm/presupuestos'. Acceso base por ÁREA:
--   editan: Direccion, Comercial          ven: Operaciones, Contabilidad
-- Capa 1 (PERMISSIVE): dan acceso por ÁREA o por permiso a medida (modulos_custom).
-- Capa 2 (RESTRICTIVE): el permiso a medida puede RECORTAR (ninguno = nada,
--   ver = solo lectura). Con custom NULL no restringen y manda el área.
ALTER TABLE public.presupuestos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presupuesto_items ENABLE ROW LEVEL SECURITY;

-- Helpers de área para esta ruta (inline en cada política):
--   VER  = area IN ('Direccion','Comercial','Operaciones','Contabilidad')
--   EDIT = area IN ('Direccion','Comercial')

-- ======================= presupuestos =======================
-- Capa 1: acceso por área O por permiso a medida
DROP POLICY IF EXISTS "presupuestos_ver" ON public.presupuestos;
CREATE POLICY "presupuestos_ver" ON public.presupuestos
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'ver'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial','Operaciones','Contabilidad'))
  );

DROP POLICY IF EXISTS "presupuestos_ins" ON public.presupuestos;
CREATE POLICY "presupuestos_ins" ON public.presupuestos
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  );

DROP POLICY IF EXISTS "presupuestos_upd" ON public.presupuestos;
CREATE POLICY "presupuestos_upd" ON public.presupuestos
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  )
  WITH CHECK (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  );

DROP POLICY IF EXISTS "presupuestos_del" ON public.presupuestos;
CREATE POLICY "presupuestos_del" ON public.presupuestos
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  );

-- Capa 2: el permiso a medida recorta (ninguno = nada; ver = solo lectura)
DROP POLICY IF EXISTS "presupuestos_restrict_sin_acceso" ON public.presupuestos;
CREATE POLICY "presupuestos_restrict_sin_acceso" ON public.presupuestos
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT public.nivel_modulo('/crm/presupuestos')) IS DISTINCT FROM 'ninguno');

DROP POLICY IF EXISTS "presupuestos_restrict_ins" ON public.presupuestos;
CREATE POLICY "presupuestos_restrict_ins" ON public.presupuestos
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
              OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'));

DROP POLICY IF EXISTS "presupuestos_restrict_upd" ON public.presupuestos;
CREATE POLICY "presupuestos_restrict_upd" ON public.presupuestos
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
         OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'))
  WITH CHECK (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
              OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'));

DROP POLICY IF EXISTS "presupuestos_restrict_del" ON public.presupuestos;
CREATE POLICY "presupuestos_restrict_del" ON public.presupuestos
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
         OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'));

-- ======================= presupuesto_items =======================
-- Capa 1
DROP POLICY IF EXISTS "presupuesto_items_ver" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_ver" ON public.presupuesto_items
  AS PERMISSIVE FOR SELECT TO authenticated
  USING (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'ver'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial','Operaciones','Contabilidad'))
  );

DROP POLICY IF EXISTS "presupuesto_items_ins" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_ins" ON public.presupuesto_items
  AS PERMISSIVE FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  );

DROP POLICY IF EXISTS "presupuesto_items_upd" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_upd" ON public.presupuesto_items
  AS PERMISSIVE FOR UPDATE TO authenticated
  USING (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  )
  WITH CHECK (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  );

DROP POLICY IF EXISTS "presupuesto_items_del" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_del" ON public.presupuesto_items
  AS PERMISSIVE FOR DELETE TO authenticated
  USING (
    (SELECT public.tiene_modulo('/crm/presupuestos', 'editar'))
    OR EXISTS (SELECT 1 FROM public.usuarios u WHERE u.id = auth.uid() AND u.activo = true
               AND u.area IN ('Direccion','Comercial'))
  );

-- Capa 2
DROP POLICY IF EXISTS "presupuesto_items_restrict_sin_acceso" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_restrict_sin_acceso" ON public.presupuesto_items
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING ((SELECT public.nivel_modulo('/crm/presupuestos')) IS DISTINCT FROM 'ninguno');

DROP POLICY IF EXISTS "presupuesto_items_restrict_ins" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_restrict_ins" ON public.presupuesto_items
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
              OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'));

DROP POLICY IF EXISTS "presupuesto_items_restrict_upd" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_restrict_upd" ON public.presupuesto_items
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
         OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'))
  WITH CHECK (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
              OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'));

DROP POLICY IF EXISTS "presupuesto_items_restrict_del" ON public.presupuesto_items;
CREATE POLICY "presupuesto_items_restrict_del" ON public.presupuesto_items
  AS RESTRICTIVE FOR DELETE TO authenticated
  USING (((SELECT public.nivel_modulo('/crm/presupuestos')) IS NULL
         OR (SELECT public.nivel_modulo('/crm/presupuestos')) = 'editar'));

NOTIFY pgrst, 'reload schema';
SELECT 'Modulo presupuestos (075) instalado — tablas, trigger y RLS' AS estado;
