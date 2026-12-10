import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createServerClient, parseCookieHeader } from '@supabase/ssr';
import type { AstroCookies } from 'astro';
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from 'astro:env/client';
import { SUPABASE_SERVICE_ROLE_KEY } from 'astro:env/server';

const noSession = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } } as const;

/** Cliente público (rol anon): todo pasa por RLS. Úsalo para páginas públicas. */
export function publicClient(): SupabaseClient {
  return createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, noSession);
}

/**
 * Cliente service_role: SALTA RLS. Sólo en endpoints de servidor concretos
 * (sugerencias públicas tras Turnstile). Nunca importarlo desde código cliente.
 */
export function serviceClient(): SupabaseClient {
  return createClient(PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, noSession);
}

/** Cliente con la sesión del usuario (cookies) para /admin: RLS evalúa su rol. */
export function sessionClient(request: Request, cookies: AstroCookies): SupabaseClient {
  return createServerClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return parseCookieHeader(request.headers.get('Cookie') ?? '').map(({ name, value }) => ({
          name,
          value: value ?? '',
        }));
      },
      setAll(toSet) {
        for (const { name, value, options } of toSet) {
          cookies.set(name, value, { ...options, path: '/', sameSite: 'lax', secure: true, httpOnly: true });
        }
      },
    },
  });
}
