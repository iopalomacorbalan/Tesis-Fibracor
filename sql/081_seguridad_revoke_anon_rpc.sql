-- =========================================================================
-- 081_seguridad_revoke_anon_rpc.sql
-- SEGURIDAD: quitar al rol anónimo (anon) el permiso de ejecutar las
-- funciones RPC del esquema public.
--
-- PROBLEMA: muchas funciones son SECURITY DEFINER (corren salteando RLS) y
-- hoy el rol `anon` (cualquiera con la URL + anon key, SIN login) puede
-- llamarlas por /rest/v1/rpc/<fn>. Eso expone datos (caja chica,
-- liquidación de horas) y permite acciones sin estar logueado.
--
-- SOLUCIÓN: revocar EXECUTE a `anon` en TODAS las funciones de public, y
-- devolver el permiso SOLO a las dos que DEBEN ser públicas: la firma de
-- remito por el cliente (que entra sin cuenta, por token).
--
-- NO afecta a los usuarios logueados: ellos usan el rol `authenticated`,
-- que conserva el permiso. NO toca datos. NO toca el código ni el deploy.
-- Es REVERSIBLE: para deshacer, GRANT EXECUTE ... TO anon.
--
-- Importante: este script opera sobre funciones; si el equipo agrega
-- funciones nuevas después, volvé a correr la parte del REVOKE (o este
-- script entero) para cubrirlas.
-- =========================================================================

-- NOTA: Supabase concede EXECUTE a través de PUBLIC (no directo a anon), y
-- anon lo HEREDA de PUBLIC. Por eso hay que revocar de PUBLIC, no de anon;
-- revocar solo de anon no tiene efecto. Luego se reafirma el permiso a
-- authenticated (logueados) y se devuelve a anon solo lo público.

-- 1) Revocar EXECUTE de PUBLIC en TODAS las funciones del esquema public
--    (de ahí lo heredaba anon).
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;

-- 2) (A prueba de futuro) que las funciones nuevas tampoco den EXECUTE a
--    PUBLIC por defecto.
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;

-- 3) Asegurar que los usuarios logueados conservan el acceso.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;

-- 4) Devolver EXECUTE a anon SOLO en las funciones de firma pública de
--    remitos (el cliente firma desde el link /firmar/:token, sin login).
GRANT EXECUTE ON FUNCTION public.get_remito_para_firma(text) TO anon;
GRANT EXECUTE ON FUNCTION public.firmar_remito(text, text, text, text, jsonb, text) TO anon;

-- =========================================================================
-- Verificación (solo lectura) — debería dar anon_puede=false en todo
-- MENOS get_remito_para_firma y firmar_remito:
--
-- SELECT p.proname,
--        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_puede
-- FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
-- WHERE n.nspname='public'
-- ORDER BY anon_puede DESC, p.proname;
-- =========================================================================
