-- =========================================================================
-- 074_permisos_niveles.sql
-- PERMISOS A MEDIDA POR USUARIO, CON NIVELES, TAMBIEN EN LA BASE DE DATOS (todo en un solo archivo).
--
-- Cada persona tiene lo que le corresponde por su area y, ademas, Direccion puede ajustarle una
-- seccion puntual (usuarios.modulos_custom):  { "/caja-chica": false | "ver" | "editar" }
--   false = sin acceso     "ver" = solo lectura     "editar" = lectura y escritura
--   (true, de la primera version, se lee como "ver")
--
-- QUE HACE
--   1. Funciones de ayuda: nivel_modulo() y tiene_modulo().
--   2. Cierra un hueco de seguridad: nadie puede cambiarse a si mismo area, permisos, estado,
--      email ni valor hora (solo nombre y telefono propios).
--   3. Reglas por seccion: Caja Chica, Remitos, CRM, Obras, Reportes, Solicitudes, Compras, Stock,
--      Movimientos, Items en revision, Herramientas, Asignaciones y Auditoria.
--   4. Funciones que tambien miran el area (liquidacion de horas, resetear firma, rubros de
--      proveedores, reactivar o dar de baja herramientas): se reemplazan por su version vigente sumando el permiso a medida.
--
-- COMO FUNCIONA (no se cambia ninguna regla existente; se SUMAN reglas):
--   - Reglas permisivas: dan acceso extra a quien tenga "ver" / "editar" en esa seccion.
--   - Reglas restrictivas (solo en tablas exclusivas: Caja Chica, Remitos, Compras, Auditoria):
--     quitan acceso a quien tenga "sin acceso" y escritura a quien tenga "solo ver".
--     En tablas compartidas entre secciones (obras, inventario, movimientos, clientes...) no se
--     agregan, para no romper otras pantallas: ahi se aplican en la pantalla pero no en la base.
--   Quien no tiene nada personalizado sigue exactamente igual que hoy.
--
-- Se puede correr mas de una vez (incluso si ya se corrio una version anterior de este archivo).
-- =========================================================================

-- 1. Nivel que la persona logueada tiene en una seccion segun su permiso a medida:
--    'ninguno' | 'ver' | 'editar', o NULL si no hay nada personalizado (manda el area).
CREATE OR REPLACE FUNCTION public.nivel_modulo(p_ruta TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE jsonb_typeof(u.modulos_custom -> p_ruta)
           WHEN 'boolean' THEN CASE WHEN (u.modulos_custom ->> p_ruta)::boolean THEN 'ver' ELSE 'ninguno' END
           WHEN 'string'  THEN CASE WHEN (u.modulos_custom ->> p_ruta) IN ('ver','editar') THEN u.modulos_custom ->> p_ruta END
           ELSE NULL
         END
  FROM public.usuarios u
  WHERE u.id = auth.uid() AND u.activo = true;
$$;

-- 2. ¿Tiene el permiso a medida este nivel?  p_nivel = 'ver' (ver o editar) | 'editar'
CREATE OR REPLACE FUNCTION public.tiene_modulo(p_ruta TEXT, p_nivel TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    CASE p_nivel
      WHEN 'editar' THEN public.nivel_modulo(p_ruta) = 'editar'
      ELSE public.nivel_modulo(p_ruta) IN ('ver','editar')
    END, false);
$$;

GRANT EXECUTE ON FUNCTION public.nivel_modulo(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.tiene_modulo(TEXT, TEXT) TO authenticated;

-- 3. Nadie puede cambiarse a si mismo area, permisos, estado, email, valor hora ni ningun otro dato sensible.
--    Solo se permite cambiar nombre y telefono propios.
--    (Hasta ahora la regla "Yo puedo actualizar mi perfil" dejaba editar cualquier columna propia.)
--    No afecta a Direccion, ni a la funcion gestionar-usuarios (corre sin sesion de usuario), ni al SQL Editor.
CREATE OR REPLACE FUNCTION public.proteger_campos_usuario()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF EXISTS (SELECT 1 FROM public.usuarios WHERE id = auth.uid() AND area = 'Direccion' AND activo = true) THEN
    RETURN NEW;
  END IF;
  -- Lista blanca: solo se pueden cambiar estos datos; cualquier otro cambio se rechaza
  IF (to_jsonb(NEW) - 'nombre' - 'telefono' - 'ultimo_acceso' - 'updated_at')
     IS DISTINCT FROM (to_jsonb(OLD) - 'nombre' - 'telefono' - 'ultimo_acceso' - 'updated_at') THEN
    RAISE EXCEPTION 'No tenes permiso para modificar ese dato del usuario';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_proteger_campos_usuario ON public.usuarios;
CREATE TRIGGER trg_proteger_campos_usuario
  BEFORE UPDATE ON public.usuarios
  FOR EACH ROW EXECUTE FUNCTION public.proteger_campos_usuario();

-- 4. Caja Chica: gastos e ingresos/ajustes de saldo (editar tambien puede borrar)
-- caja_chica (/caja-chica)
DROP POLICY IF EXISTS "caja_chica_modulo_ver" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_ver" ON public.caja_chica AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/caja-chica', 'ver')));
DROP POLICY IF EXISTS "caja_chica_modulo_insert" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_insert" ON public.caja_chica AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/caja-chica', 'editar')));
DROP POLICY IF EXISTS "caja_chica_modulo_update" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_update" ON public.caja_chica AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/caja-chica', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/caja-chica', 'editar')));
DROP POLICY IF EXISTS "caja_chica_modulo_delete" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_delete" ON public.caja_chica AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/caja-chica', 'editar')));
DROP POLICY IF EXISTS "caja_chica_modulo_sin_acceso" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_sin_acceso" ON public.caja_chica AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.nivel_modulo('/caja-chica')) IS DISTINCT FROM 'ninguno');
DROP POLICY IF EXISTS "caja_chica_modulo_solo_lectura_ins" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_solo_lectura_ins" ON public.caja_chica AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar'));
DROP POLICY IF EXISTS "caja_chica_modulo_solo_lectura_upd" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_solo_lectura_upd" ON public.caja_chica AS RESTRICTIVE FOR UPDATE TO authenticated USING (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar')) WITH CHECK (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar'));
DROP POLICY IF EXISTS "caja_chica_modulo_solo_lectura_del" ON public.caja_chica;
CREATE POLICY "caja_chica_modulo_solo_lectura_del" ON public.caja_chica AS RESTRICTIVE FOR DELETE TO authenticated USING (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar'));

-- caja_chica_movimientos (/caja-chica)
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_ver" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_ver" ON public.caja_chica_movimientos AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/caja-chica', 'ver')));
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_insert" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_insert" ON public.caja_chica_movimientos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/caja-chica', 'editar')));
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_update" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_update" ON public.caja_chica_movimientos AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/caja-chica', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/caja-chica', 'editar')));
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_delete" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_delete" ON public.caja_chica_movimientos AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/caja-chica', 'editar')));
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_sin_acceso" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_sin_acceso" ON public.caja_chica_movimientos AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.nivel_modulo('/caja-chica')) IS DISTINCT FROM 'ninguno');
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_solo_lectura_ins" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_solo_lectura_ins" ON public.caja_chica_movimientos AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar'));
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_solo_lectura_upd" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_solo_lectura_upd" ON public.caja_chica_movimientos AS RESTRICTIVE FOR UPDATE TO authenticated USING (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar')) WITH CHECK (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar'));
DROP POLICY IF EXISTS "caja_chica_movimientos_modulo_solo_lectura_del" ON public.caja_chica_movimientos;
CREATE POLICY "caja_chica_movimientos_modulo_solo_lectura_del" ON public.caja_chica_movimientos AS RESTRICTIVE FOR DELETE TO authenticated USING (((SELECT public.nivel_modulo('/caja-chica')) IS NULL OR (SELECT public.nivel_modulo('/caja-chica')) = 'editar'));

-- Los gastos de obra tambien se anotan en costos_extras_obra: "editar" en Caja Chica puede insertarlos.
DROP POLICY IF EXISTS "costos_extras_obra_modulo_caja_insert" ON public.costos_extras_obra;
CREATE POLICY "costos_extras_obra_modulo_caja_insert" ON public.costos_extras_obra AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/caja-chica', 'editar')));

-- 5. Remitos: "editar" crea y modifica remitos y sus items (borrar sigue solo Direccion y Operaciones)
-- remitos (/remitos)
DROP POLICY IF EXISTS "remitos_modulo_ver" ON public.remitos;
CREATE POLICY "remitos_modulo_ver" ON public.remitos AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/remitos', 'ver')));
DROP POLICY IF EXISTS "remitos_modulo_insert" ON public.remitos;
CREATE POLICY "remitos_modulo_insert" ON public.remitos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/remitos', 'editar')));
DROP POLICY IF EXISTS "remitos_modulo_update" ON public.remitos;
CREATE POLICY "remitos_modulo_update" ON public.remitos AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/remitos', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/remitos', 'editar')));
DROP POLICY IF EXISTS "remitos_modulo_sin_acceso" ON public.remitos;
CREATE POLICY "remitos_modulo_sin_acceso" ON public.remitos AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.nivel_modulo('/remitos')) IS DISTINCT FROM 'ninguno');
DROP POLICY IF EXISTS "remitos_modulo_solo_lectura_ins" ON public.remitos;
CREATE POLICY "remitos_modulo_solo_lectura_ins" ON public.remitos AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar'));
DROP POLICY IF EXISTS "remitos_modulo_solo_lectura_upd" ON public.remitos;
CREATE POLICY "remitos_modulo_solo_lectura_upd" ON public.remitos AS RESTRICTIVE FOR UPDATE TO authenticated USING (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar')) WITH CHECK (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar'));
DROP POLICY IF EXISTS "remitos_modulo_solo_lectura_del" ON public.remitos;
CREATE POLICY "remitos_modulo_solo_lectura_del" ON public.remitos AS RESTRICTIVE FOR DELETE TO authenticated USING (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar'));

-- remito_items (/remitos)
DROP POLICY IF EXISTS "remito_items_modulo_ver" ON public.remito_items;
CREATE POLICY "remito_items_modulo_ver" ON public.remito_items AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/remitos', 'ver')));
DROP POLICY IF EXISTS "remito_items_modulo_insert" ON public.remito_items;
CREATE POLICY "remito_items_modulo_insert" ON public.remito_items AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/remitos', 'editar')));
DROP POLICY IF EXISTS "remito_items_modulo_update" ON public.remito_items;
CREATE POLICY "remito_items_modulo_update" ON public.remito_items AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/remitos', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/remitos', 'editar')));
DROP POLICY IF EXISTS "remito_items_modulo_sin_acceso" ON public.remito_items;
CREATE POLICY "remito_items_modulo_sin_acceso" ON public.remito_items AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.nivel_modulo('/remitos')) IS DISTINCT FROM 'ninguno');
DROP POLICY IF EXISTS "remito_items_modulo_solo_lectura_ins" ON public.remito_items;
CREATE POLICY "remito_items_modulo_solo_lectura_ins" ON public.remito_items AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar'));
DROP POLICY IF EXISTS "remito_items_modulo_solo_lectura_upd" ON public.remito_items;
CREATE POLICY "remito_items_modulo_solo_lectura_upd" ON public.remito_items AS RESTRICTIVE FOR UPDATE TO authenticated USING (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar')) WITH CHECK (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar'));
DROP POLICY IF EXISTS "remito_items_modulo_solo_lectura_del" ON public.remito_items;
CREATE POLICY "remito_items_modulo_solo_lectura_del" ON public.remito_items AS RESTRICTIVE FOR DELETE TO authenticated USING (((SELECT public.nivel_modulo('/remitos')) IS NULL OR (SELECT public.nivel_modulo('/remitos')) = 'editar'));

-- 6. CRM (/crm)
DROP POLICY IF EXISTS "clientes_crm_ins" ON public.clientes;
CREATE POLICY "clientes_crm_ins" ON public.clientes AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/crm', 'editar')));
DROP POLICY IF EXISTS "clientes_crm_upd" ON public.clientes;
CREATE POLICY "clientes_crm_upd" ON public.clientes AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/crm', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/crm', 'editar')));
DROP POLICY IF EXISTS "clientes_crm_del" ON public.clientes;
CREATE POLICY "clientes_crm_del" ON public.clientes AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/crm', 'editar')));
DROP POLICY IF EXISTS "proveedores_crm_ins" ON public.proveedores;
CREATE POLICY "proveedores_crm_ins" ON public.proveedores AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/crm', 'editar')));
DROP POLICY IF EXISTS "proveedores_crm_upd" ON public.proveedores;
CREATE POLICY "proveedores_crm_upd" ON public.proveedores AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/crm', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/crm', 'editar')));
DROP POLICY IF EXISTS "proveedores_crm_del" ON public.proveedores;
CREATE POLICY "proveedores_crm_del" ON public.proveedores AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/crm', 'editar')));

-- 7. Obras (/obras): "ver" permite ver TODAS las obras; "editar" crea y modifica obras y asigna tecnicos
DROP POLICY IF EXISTS "obras_obras_ver" ON public.obras;
CREATE POLICY "obras_obras_ver" ON public.obras AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/obras', 'ver')));
DROP POLICY IF EXISTS "obras_obras_ins" ON public.obras;
CREATE POLICY "obras_obras_ins" ON public.obras AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/obras', 'editar')));
DROP POLICY IF EXISTS "obras_obras_upd" ON public.obras;
CREATE POLICY "obras_obras_upd" ON public.obras AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/obras', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/obras', 'editar')));
DROP POLICY IF EXISTS "obra_tecnicos_obras_ins" ON public.obra_tecnicos;
CREATE POLICY "obra_tecnicos_obras_ins" ON public.obra_tecnicos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/obras', 'editar')));
DROP POLICY IF EXISTS "obra_tecnicos_obras_upd" ON public.obra_tecnicos;
CREATE POLICY "obra_tecnicos_obras_upd" ON public.obra_tecnicos AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/obras', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/obras', 'editar')));
DROP POLICY IF EXISTS "obra_tecnicos_obras_del" ON public.obra_tecnicos;
CREATE POLICY "obra_tecnicos_obras_del" ON public.obra_tecnicos AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/obras', 'editar')));

-- 8. Reportes (/reportes): "ver" permite ver todos los reportes; "editar" crea y modifica
DROP POLICY IF EXISTS "reportes_reportes_ver" ON public.reportes;
CREATE POLICY "reportes_reportes_ver" ON public.reportes AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/reportes', 'ver')));
DROP POLICY IF EXISTS "reportes_reportes_ins" ON public.reportes;
CREATE POLICY "reportes_reportes_ins" ON public.reportes AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/reportes', 'editar')));
DROP POLICY IF EXISTS "reportes_reportes_upd" ON public.reportes;
CREATE POLICY "reportes_reportes_upd" ON public.reportes AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/reportes', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/reportes', 'editar')));

-- 9. Solicitudes (/solicitudes)
DROP POLICY IF EXISTS "solicitudes_solicitudes_ver" ON public.solicitudes;
CREATE POLICY "solicitudes_solicitudes_ver" ON public.solicitudes AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/solicitudes', 'ver')));
DROP POLICY IF EXISTS "solicitudes_solicitudes_ins" ON public.solicitudes;
CREATE POLICY "solicitudes_solicitudes_ins" ON public.solicitudes AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/solicitudes', 'editar')));
DROP POLICY IF EXISTS "solicitudes_solicitudes_upd" ON public.solicitudes;
CREATE POLICY "solicitudes_solicitudes_upd" ON public.solicitudes AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/solicitudes', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/solicitudes', 'editar')));
DROP POLICY IF EXISTS "solicitud_items_solicitudes_ver" ON public.solicitud_items;
CREATE POLICY "solicitud_items_solicitudes_ver" ON public.solicitud_items AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/solicitudes', 'ver')));
DROP POLICY IF EXISTS "solicitud_items_solicitudes_ins" ON public.solicitud_items;
CREATE POLICY "solicitud_items_solicitudes_ins" ON public.solicitud_items AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/solicitudes', 'editar')));
DROP POLICY IF EXISTS "solicitud_items_solicitudes_upd" ON public.solicitud_items;
CREATE POLICY "solicitud_items_solicitudes_upd" ON public.solicitud_items AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/solicitudes', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/solicitudes', 'editar')));
DROP POLICY IF EXISTS "solicitud_items_solicitudes_del" ON public.solicitud_items;
CREATE POLICY "solicitud_items_solicitudes_del" ON public.solicitud_items AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/solicitudes', 'editar')));
DROP POLICY IF EXISTS "solicitud_item_ocs_solicitudes_ins" ON public.solicitud_item_ocs;
CREATE POLICY "solicitud_item_ocs_solicitudes_ins" ON public.solicitud_item_ocs AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/solicitudes', 'editar')));
DROP POLICY IF EXISTS "solicitud_item_ocs_solicitudes_upd" ON public.solicitud_item_ocs;
CREATE POLICY "solicitud_item_ocs_solicitudes_upd" ON public.solicitud_item_ocs AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/solicitudes', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/solicitudes', 'editar')));
DROP POLICY IF EXISTS "solicitud_item_ocs_solicitudes_del" ON public.solicitud_item_ocs;
CREATE POLICY "solicitud_item_ocs_solicitudes_del" ON public.solicitud_item_ocs AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/solicitudes', 'editar')));

-- 10. Compras (/compras)
DROP POLICY IF EXISTS "compras_compras_ver" ON public.compras;
CREATE POLICY "compras_compras_ver" ON public.compras AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/compras', 'ver')));
DROP POLICY IF EXISTS "compras_compras_ins" ON public.compras;
CREATE POLICY "compras_compras_ins" ON public.compras AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/compras', 'editar')));
DROP POLICY IF EXISTS "compras_compras_upd" ON public.compras;
CREATE POLICY "compras_compras_upd" ON public.compras AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/compras', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/compras', 'editar')));
DROP POLICY IF EXISTS "compras_compras_del" ON public.compras;
CREATE POLICY "compras_compras_del" ON public.compras AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/compras', 'editar')));
DROP POLICY IF EXISTS "compra_items_compras_ins" ON public.compra_items;
CREATE POLICY "compra_items_compras_ins" ON public.compra_items AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/compras', 'editar')));
DROP POLICY IF EXISTS "compra_items_compras_upd" ON public.compra_items;
CREATE POLICY "compra_items_compras_upd" ON public.compra_items AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/compras', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/compras', 'editar')));
DROP POLICY IF EXISTS "compra_items_compras_del" ON public.compra_items;
CREATE POLICY "compra_items_compras_del" ON public.compra_items AS PERMISSIVE FOR DELETE TO authenticated USING ((SELECT public.tiene_modulo('/compras', 'editar')));

-- 11. Stock (/stock)
DROP POLICY IF EXISTS "inventario_stock_ins" ON public.inventario;
CREATE POLICY "inventario_stock_ins" ON public.inventario AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/stock', 'editar')));
DROP POLICY IF EXISTS "inventario_stock_upd" ON public.inventario;
CREATE POLICY "inventario_stock_upd" ON public.inventario AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/stock', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/stock', 'editar')));
DROP POLICY IF EXISTS "movimientos_stock_ins" ON public.movimientos;
CREATE POLICY "movimientos_stock_ins" ON public.movimientos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/stock', 'editar')));

-- 12. Movimientos (/movimientos)
DROP POLICY IF EXISTS "movimientos_movimientos_ver" ON public.movimientos;
CREATE POLICY "movimientos_movimientos_ver" ON public.movimientos AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/movimientos', 'ver')));
DROP POLICY IF EXISTS "movimientos_movimientos_ins" ON public.movimientos;
CREATE POLICY "movimientos_movimientos_ins" ON public.movimientos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/movimientos', 'editar')));
DROP POLICY IF EXISTS "movimientos_movimientos_upd" ON public.movimientos;
CREATE POLICY "movimientos_movimientos_upd" ON public.movimientos AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/movimientos', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/movimientos', 'editar')));

-- 13. Items en revision (/items-revision)
DROP POLICY IF EXISTS "inventario_items_revision_upd" ON public.inventario;
CREATE POLICY "inventario_items_revision_upd" ON public.inventario AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/items-revision', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/items-revision', 'editar')));
DROP POLICY IF EXISTS "movimientos_items_revision_ver" ON public.movimientos;
CREATE POLICY "movimientos_items_revision_ver" ON public.movimientos AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/items-revision', 'ver')));
DROP POLICY IF EXISTS "movimientos_items_revision_ins" ON public.movimientos;
CREATE POLICY "movimientos_items_revision_ins" ON public.movimientos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/items-revision', 'editar')));
DROP POLICY IF EXISTS "movimientos_items_revision_upd" ON public.movimientos;
CREATE POLICY "movimientos_items_revision_upd" ON public.movimientos AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/items-revision', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/items-revision', 'editar')));

-- 14. Herramientas (/mis-herramientas)
DROP POLICY IF EXISTS "movimientos_mis_herramientas_ver" ON public.movimientos;
CREATE POLICY "movimientos_mis_herramientas_ver" ON public.movimientos AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/mis-herramientas', 'ver')));
DROP POLICY IF EXISTS "movimientos_mis_herramientas_ins" ON public.movimientos;
CREATE POLICY "movimientos_mis_herramientas_ins" ON public.movimientos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/mis-herramientas', 'editar')));
DROP POLICY IF EXISTS "movimientos_mis_herramientas_upd" ON public.movimientos;
CREATE POLICY "movimientos_mis_herramientas_upd" ON public.movimientos AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/mis-herramientas', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/mis-herramientas', 'editar')));

-- 15. Asignaciones diarias (/asignaciones-personales)
DROP POLICY IF EXISTS "movimientos_asignaciones_personales_ver" ON public.movimientos;
CREATE POLICY "movimientos_asignaciones_personales_ver" ON public.movimientos AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/asignaciones-personales', 'ver')));
DROP POLICY IF EXISTS "movimientos_asignaciones_personales_ins" ON public.movimientos;
CREATE POLICY "movimientos_asignaciones_personales_ins" ON public.movimientos AS PERMISSIVE FOR INSERT TO authenticated WITH CHECK ((SELECT public.tiene_modulo('/asignaciones-personales', 'editar')));
DROP POLICY IF EXISTS "movimientos_asignaciones_personales_upd" ON public.movimientos;
CREATE POLICY "movimientos_asignaciones_personales_upd" ON public.movimientos AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/asignaciones-personales', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/asignaciones-personales', 'editar')));
DROP POLICY IF EXISTS "inventario_asignaciones_personales_upd" ON public.inventario;
CREATE POLICY "inventario_asignaciones_personales_upd" ON public.inventario AS PERMISSIVE FOR UPDATE TO authenticated USING ((SELECT public.tiene_modulo('/asignaciones-personales', 'editar'))) WITH CHECK ((SELECT public.tiene_modulo('/asignaciones-personales', 'editar')));

-- 16. Auditoria (/auditoria): solo lectura
DROP POLICY IF EXISTS "auditoria_auditoria_ver" ON public.auditoria;
CREATE POLICY "auditoria_auditoria_ver" ON public.auditoria AS PERMISSIVE FOR SELECT TO authenticated USING ((SELECT public.tiene_modulo('/auditoria', 'ver')));

-- 17. Restricciones en tablas exclusivas de una seccion (Compras y Auditoria)
DROP POLICY IF EXISTS "compras_modulo_sin_acceso" ON public.compras;
CREATE POLICY "compras_modulo_sin_acceso" ON public.compras AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.nivel_modulo('/compras')) IS DISTINCT FROM 'ninguno');
DROP POLICY IF EXISTS "compras_modulo_solo_lectura_ins" ON public.compras;
CREATE POLICY "compras_modulo_solo_lectura_ins" ON public.compras AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar'));
DROP POLICY IF EXISTS "compras_modulo_solo_lectura_upd" ON public.compras;
CREATE POLICY "compras_modulo_solo_lectura_upd" ON public.compras AS RESTRICTIVE FOR UPDATE TO authenticated USING (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar')) WITH CHECK (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar'));
DROP POLICY IF EXISTS "compras_modulo_solo_lectura_del" ON public.compras;
CREATE POLICY "compras_modulo_solo_lectura_del" ON public.compras AS RESTRICTIVE FOR DELETE TO authenticated USING (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar'));
DROP POLICY IF EXISTS "compra_items_modulo_sin_acceso" ON public.compra_items;
CREATE POLICY "compra_items_modulo_sin_acceso" ON public.compra_items AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.nivel_modulo('/compras')) IS DISTINCT FROM 'ninguno');
DROP POLICY IF EXISTS "compra_items_modulo_solo_lectura_ins" ON public.compra_items;
CREATE POLICY "compra_items_modulo_solo_lectura_ins" ON public.compra_items AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar'));
DROP POLICY IF EXISTS "compra_items_modulo_solo_lectura_upd" ON public.compra_items;
CREATE POLICY "compra_items_modulo_solo_lectura_upd" ON public.compra_items AS RESTRICTIVE FOR UPDATE TO authenticated USING (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar')) WITH CHECK (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar'));
DROP POLICY IF EXISTS "compra_items_modulo_solo_lectura_del" ON public.compra_items;
CREATE POLICY "compra_items_modulo_solo_lectura_del" ON public.compra_items AS RESTRICTIVE FOR DELETE TO authenticated USING (((SELECT public.nivel_modulo('/compras')) IS NULL OR (SELECT public.nivel_modulo('/compras')) = 'editar'));
DROP POLICY IF EXISTS "auditoria_modulo_sin_acceso" ON public.auditoria;
CREATE POLICY "auditoria_modulo_sin_acceso" ON public.auditoria AS RESTRICTIVE FOR SELECT TO authenticated USING ((SELECT public.nivel_modulo('/auditoria')) IS DISTINCT FROM 'ninguno');

-- 18. Funciones que tambien miran el area
-- Liquidacion de horas: "ver" alcanza para consultarla
DROP FUNCTION IF EXISTS public.get_liquidacion_horas(DATE, DATE);
CREATE FUNCTION public.get_liquidacion_horas(p_desde DATE, p_hasta DATE)
RETURNS TABLE (
  tecnico_id UUID,
  tecnico_nombre TEXT,
  fecha DATE,
  horas_dia NUMERIC,
  horas_normales NUMERIC,
  horas_extras NUMERIC,
  obras TEXT,
  valor_hora NUMERIC,
  valor_hora_extra NUMERIC
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_global_hora NUMERIC := 0;
  v_global_extra NUMERIC := 0;
  v_raw_hora TEXT;
  v_raw_extra TEXT;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.usuarios u
    WHERE u.id = auth.uid()
      AND u.activo = true
      AND ((u.area IN ('Direccion', 'Operaciones', 'Contabilidad')
            AND COALESCE(public.nivel_modulo('/liquidacion'), 'ver') <> 'ninguno')
           OR public.tiene_modulo('/liquidacion', 'ver'))
  ) THEN
    RAISE EXCEPTION 'Sin permiso para ver liquidación de horas';
  END IF;

  -- Leer valores globales (columna valor es JSONB). Lo pasamos a texto y casteamos.
  SELECT valor #>> '{}' INTO v_raw_hora FROM public.configuracion_global WHERE clave = 'valor_hora_liquidacion';
  SELECT valor #>> '{}' INTO v_raw_extra FROM public.configuracion_global WHERE clave = 'valor_hora_extra_liquidacion';

  BEGIN
    v_global_hora := COALESCE(NULLIF(REPLACE(TRIM(v_raw_hora), ',', '.'), ''), '0')::NUMERIC;
  EXCEPTION WHEN OTHERS THEN v_global_hora := 0;
  END;
  BEGIN
    v_global_extra := COALESCE(NULLIF(REPLACE(TRIM(v_raw_extra), ',', '.'), ''), '0')::NUMERIC;
  EXCEPTION WHEN OTHERS THEN v_global_extra := 0;
  END;

  RETURN QUERY
  WITH horas_por_dia AS (
    SELECT
      r.tecnico_id AS t_id,
      r.fecha AS f,
      SUM(EXTRACT(EPOCH FROM (r.hora_salida - r.hora_entrada)) / 3600.0)::NUMERIC AS hs,
      STRING_AGG(DISTINCT o.obra_id, ', ') AS obras_dia
    FROM public.reportes r
    LEFT JOIN public.obras o ON o.id = r.obra_id
    WHERE r.fecha BETWEEN p_desde AND p_hasta
      AND r.hora_entrada IS NOT NULL
      AND r.hora_salida IS NOT NULL
      AND r.tecnico_id IS NOT NULL
    GROUP BY r.tecnico_id, r.fecha
  )
  SELECT
    h.t_id,
    u.nombre,
    h.f,
    ROUND(h.hs, 2),
    ROUND(LEAST(h.hs, 8), 2) AS normales,
    ROUND(GREATEST(h.hs - 8, 0), 2) AS extras,
    h.obras_dia,
    COALESCE(u.valor_hora, v_global_hora),
    COALESCE(u.valor_hora_extra, v_global_extra)
  FROM horas_por_dia h
  JOIN public.usuarios u ON u.id = h.t_id
  ORDER BY u.nombre, h.f;
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_liquidacion_horas(DATE, DATE) TO authenticated;

-- Remitos: resetear firma (necesita "editar")
CREATE OR REPLACE FUNCTION public.resetear_firma_remito(p_remito_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.usuarios
    WHERE id = auth.uid()
      AND activo = true
      AND ((area IN ('Direccion', 'Operaciones', 'Comercial', 'Paniol', 'Contabilidad')
            AND COALESCE(public.nivel_modulo('/remitos'), 'editar') = 'editar')
           OR public.tiene_modulo('/remitos', 'editar'))
  ) THEN
    RAISE EXCEPTION 'No tenés permiso para resetear firmas';
  END IF;

  UPDATE public.remitos
  SET firma_estado = 'pendiente',
      firma_nombre = NULL,
      firma_dni = NULL,
      firma_imagen = NULL,
      firma_items_recibidos = NULL,
      firma_observaciones = NULL,
      firma_fecha = NULL,
      recibido_por = NULL,
      dni_receptor = NULL,
      fecha_recepcion = NULL
  WHERE id = p_remito_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.resetear_firma_remito(UUID) TO authenticated;

-- CRM: rubros de proveedores (necesita "editar")
CREATE OR REPLACE FUNCTION public.set_rubros_proveedor(p_proveedor_id UUID, p_rubros TEXT[])
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_nombre TEXT;
  v_rubro_id UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.usuarios
    WHERE id = auth.uid() AND activo = true
      AND ((area IN ('Direccion', 'Operaciones', 'Comercial', 'Contabilidad')
            AND COALESCE(public.nivel_modulo('/crm'), 'editar') = 'editar')
           OR public.tiene_modulo('/crm', 'editar'))
  ) THEN
    RAISE EXCEPTION 'No tenés permiso para editar rubros de proveedores';
  END IF;

  DELETE FROM public.proveedor_rubros WHERE proveedor_id = p_proveedor_id;

  FOREACH v_nombre IN ARRAY COALESCE(p_rubros, ARRAY[]::TEXT[]) LOOP
    v_nombre := TRIM(v_nombre);
    CONTINUE WHEN v_nombre = '';

    SELECT id INTO v_rubro_id FROM public.rubros WHERE LOWER(TRIM(nombre)) = LOWER(v_nombre);
    IF v_rubro_id IS NULL THEN
      INSERT INTO public.rubros (nombre) VALUES (v_nombre) RETURNING id INTO v_rubro_id;
    END IF;

    INSERT INTO public.proveedor_rubros (proveedor_id, rubro_id)
    VALUES (p_proveedor_id, v_rubro_id)
    ON CONFLICT DO NOTHING;
  END LOOP;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_rubros_proveedor(UUID, TEXT[]) TO authenticated;

-- Herramientas fuera de servicio: reactivar o dar de baja ("editar" en Items en revision o en Stock tambien puede)
CREATE OR REPLACE FUNCTION public.reactivar_o_dar_baja_herramienta(p_item_id uuid, p_cantidad numeric, p_accion text, p_observaciones text DEFAULT ''::text)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
declare
  v_stock_fs numeric;
  v_mov_id text;
  v_user_id uuid := auth.uid();
  v_tipo tipo_movimiento;
begin
  if not (is_panol_or_higher()
          or public.tiene_modulo('/items-revision', 'editar')
          or public.tiene_modulo('/stock', 'editar')) then
    raise exception 'Sin permiso';
  end if;

  if p_accion not in ('reactivar', 'dar_de_baja') then
    raise exception 'Acción inválida';
  end if;

  select stock_fuera_servicio into v_stock_fs
  from inventario where id = p_item_id;

  if not found then raise exception 'Ítem no encontrado'; end if;
  if p_cantidad > v_stock_fs then
    raise exception 'No hay % unidades fuera de servicio (hay %)', p_cantidad, v_stock_fs;
  end if;

  v_tipo := case when p_accion = 'reactivar' then 'Reactivacion'::tipo_movimiento
                 else 'Baja'::tipo_movimiento end;

  v_mov_id := generar_id('MOV', 'movimientos', 'mov_id');

  insert into movimientos (mov_id, tipo, item_id, cantidad, ejecutado_por,
    estado_herramienta, observaciones)
  values (v_mov_id, v_tipo, p_item_id, p_cantidad, v_user_id,
    case when p_accion = 'reactivar' then 'Operativa' else 'Baja' end,
    p_observaciones);

  return json_build_object('status', 'ok', 'mov_id', v_mov_id);
end;
$function$;

NOTIFY pgrst, 'reload schema';
SELECT 'Migracion 074 completada - permisos con niveles en todas las secciones' AS estado;
