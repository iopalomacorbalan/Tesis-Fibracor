-- =========================================================================
-- 090_usuario_email_calendar.sql
-- Email real / Gmail para invitaciones de Google Calendar.
--
-- El campo `email` del usuario suele ser el de login del sistema (a veces
-- ficticio, p. ej. tecnico1@fibracor.com). Para invitar a la gente a los
-- eventos de Calendar (desde los pendientes) hace falta su correo real.
-- Se agrega `email_calendar`: si está cargado, se usa para invitar; si no,
-- se cae al `email` de login. No afecta el acceso al sistema.
--
-- Solo lo edita Dirección (control en el front).
-- Idempotente. No toca RLS.
-- =========================================================================

ALTER TABLE public.usuarios
  ADD COLUMN IF NOT EXISTS email_calendar text;

COMMENT ON COLUMN public.usuarios.email_calendar IS
  'Email real / Gmail para invitaciones de Google Calendar. Si está vacío se usa el email de login. No afecta el acceso al sistema.';

-- =========================================================================
-- Verificación (solo lectura):
--   SELECT nombre, email, email_calendar FROM public.usuarios WHERE activo;
-- =========================================================================
