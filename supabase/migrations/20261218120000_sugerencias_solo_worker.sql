-- =============================================================================
-- NipoMapa · Sugerencias: sólo entran por el Worker
-- -----------------------------------------------------------------------------
-- La migración inicial dejaba a cualquier usuario con sesión insertar en
-- `suggestions` (política suggestions_insert_own), pensando en abrir cuentas
-- públicas algún día. Con el registro abierto en Supabase Auth, eso permitía
-- crear una cuenta con la clave pública e insertar sugerencias directamente,
-- sin Turnstile ni límite por IP.
--
-- Ahora las sugerencias sólo entran por /api/sugerencias (Turnstile + límites,
-- con service_role, que no pasa por RLS). Staff sigue leyendo, moderando y
-- borrando como antes. Si algún día se abren cuentas públicas, la inserción
-- deberá volver a pasar por el Worker, no directa.
--
-- Se aplica pegándola en Supabase → SQL Editor. Idempotente.
-- =============================================================================
begin;

drop policy if exists suggestions_insert_own on public.suggestions;
revoke insert on public.suggestions from anon, authenticated;

commit;
