import type { APIRoute } from 'astro';
import { purgePlaces } from '../../../lib/edge-cache';

export const prerender = false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Acciones de la cola de revisión de /admin/lugares sin recargar la página.
 * Cuerpo JSON: { action, id }.
 *  - verify:  existe y está bien → is_verified = true (sale de la cola).
 *  - close:   local real que ha cerrado → operational_status = 'permanently_closed'
 *             (sale del mapa y del sitemap; la ficha queda como «cerrado»).
 *  - archive: error o nunca existió → status = 'archived' (no vuelve con la sincronización OSM).
 *  - undo-verify / undo-close / undo-archive: deshace la anterior (botón «Deshacer»).
 * Sólo sobre publicados sin verificar (o el estado que dejó la acción, al deshacer).
 * Sólo editores/admin: el middleware de /admin exige sesión y rol, y la escritura pasa
 * por RLS con su sesión.
 */
export const POST: APIRoute = async ({ request, locals, url, cache }) => {
  // Mismo origen: evita que otra web dispare acciones con la sesión del editor.
  const origin = request.headers.get('Origin');
  if (origin && origin !== url.origin) return json({ ok: false, error: 'Origen no permitido' }, 403);

  let body: { action?: unknown; id?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return json({ ok: false, error: 'JSON no válido' }, 400);
  }
  const id = String(body.id ?? '');
  if (!UUID.test(id)) return json({ ok: false, error: 'Lugar no válido' }, 400);

  const db = locals.db!;
  const places = () => db.from('places');
  let query;
  switch (body.action) {
    case 'verify':
      query = places().update({ is_verified: true }).eq('id', id).eq('status', 'published').eq('is_verified', false);
      break;
    case 'close':
      query = places().update({ operational_status: 'permanently_closed' }).eq('id', id).eq('status', 'published').eq('is_verified', false).neq('operational_status', 'permanently_closed');
      break;
    case 'archive':
      query = places().update({ status: 'archived' }).eq('id', id).eq('status', 'published').eq('is_verified', false);
      break;
    case 'undo-verify':
      query = places().update({ is_verified: false, verified_at: null }).eq('id', id).eq('is_verified', true);
      break;
    case 'undo-close':
      query = places().update({ operational_status: 'open' }).eq('id', id).eq('operational_status', 'permanently_closed');
      break;
    case 'undo-archive':
      query = places().update({ status: 'published' }).eq('id', id).eq('status', 'archived');
      break;
    default:
      return json({ ok: false, error: 'Acción no válida' }, 400);
  }
  const { data, error } = await query.select('id');
  if (error) return json({ ok: false, error: error.message }, 500);
  if (!data?.length) return json({ ok: false, error: 'No ha cambiado nada (¿ya lo había revisado otra persona?)' }, 409);
  await purgePlaces(cache, [id]);
  return json({ ok: true });
};

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
