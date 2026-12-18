import { defineMiddleware } from 'astro:middleware';
import { sessionClient } from './lib/supabase';

const PUBLIC_ADMIN_PATHS = new Set(['/admin/login']);

/** Protege /admin: exige sesión de Supabase y rol editor/admin. Fuera de /admin, no deja cachear errores. */
export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if (!pathname.startsWith('/admin')) {
    const response = await next();
    // Un error (Supabase caído, un fallo puntual…) nunca se queda horas en la caché de
    // Cloudflare: sin cache.set(false), las routeRules de astro.config.mjs lo cachearían igual.
    if (response.status >= 500) context.cache.set(false);
    return response;
  }

  const db = sessionClient(context.request, context.cookies);
  context.locals.db = db;

  if (!PUBLIC_ADMIN_PATHS.has(pathname)) {
    const { data: auth } = await db.auth.getUser();
    if (!auth.user) return context.redirect(`/admin/login?next=${encodeURIComponent(pathname)}`, 303);
    const { data: role } = await db.rpc('current_user_role');
    if (role !== 'editor' && role !== 'admin') return new Response('Acceso restringido', { status: 403 });
    context.locals.user = { id: auth.user.id, email: auth.user.email ?? null, role };
  }

  const response = await next();
  response.headers.set('Cache-Control', 'private, no-store');
  response.headers.set('X-Robots-Tag', 'noindex, nofollow');
  return response;
});
