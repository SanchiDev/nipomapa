import { defineMiddleware } from 'astro:middleware';
import { sessionClient } from './lib/supabase';

const PUBLIC_ADMIN_PATHS = new Set(['/admin/login']);

/** Protege /admin: exige sesión de Supabase y rol editor/admin. */
export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;
  if (!pathname.startsWith('/admin')) return next();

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
