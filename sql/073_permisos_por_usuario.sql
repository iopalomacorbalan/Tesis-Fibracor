-- 073: permisos por usuario. Dirección puede habilitar o quitar secciones a una persona puntual.
-- Formato: { "/crm": true, "/compras": false }  (true = habilita aunque su área no lo tenga, false = oculta).
-- NULL = solo lo que corresponde a su área. Se edita desde Usuarios (Edge Function gestionar-usuarios).
ALTER TABLE public.usuarios ADD COLUMN IF NOT EXISTS modulos_custom jsonb;
