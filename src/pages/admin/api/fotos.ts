import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { LICENSES, MAX_IMAGE_BYTES, imageKey, sniffImage } from '../../../lib/upload';

export const prerender = false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Sube una foto de un lugar a R2 (binding IMAGES) y la registra en `media`.
 * Sólo editores/admin: el middleware de /admin ya exige sesión y rol, y la
 * escritura en `media`/`place_media`/`places` pasa por RLS con su sesión.
 */
export const POST: APIRoute = async ({ request, locals, redirect }) => {
  const db = locals.db!;
  const user = locals.user!;
  const f = await request.formData();
  const placeId = String(f.get('place_id') ?? '');
  if (!UUID.test(placeId)) return new Response('Lugar no válido', { status: 400 });
  const back = (estado: string) => redirect(`/admin/lugares/${placeId}?foto=${estado}#fotos`, 303);

  const bucket = env.IMAGES;
  if (!bucket) return back('sin-r2');

  const file = f.get('file');
  const alt = String(f.get('alt_es') ?? '').trim().slice(0, 300);
  const license = LICENSES.find((l) => l.value === f.get('license'))?.value;
  const author = String(f.get('author') ?? '').trim().slice(0, 120) || null;
  const sourceUrl = String(f.get('source_url') ?? '').trim().slice(0, 500) || null;
  const dim = (k: string): number | null => {
    const n = Number(f.get(k));
    return Number.isInteger(n) && n > 0 && n < 20000 ? n : null;
  };
  if (!(file instanceof File) || file.size === 0 || !alt || !license) return back('faltan-datos');
  if (file.size > MAX_IMAGE_BYTES) return back('demasiado-grande');
  if (license.startsWith('CC-BY') && !author) return back('falta-autor');

  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniffImage(bytes);
  if (!kind) return back('formato');

  const key = imageKey(placeId, kind);
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: kind.mime, cacheControl: 'public, max-age=31536000, immutable' },
    customMetadata: { place: placeId, uploadedBy: user.id },
  });

  const { data: media, error } = await db
    .from('media')
    .insert({ r2_key: key, width: dim('width'), height: dim('height'), alt_es: alt, author, license, source_url: sourceUrl, is_public: true, uploaded_by: user.id })
    .select('id')
    .single<{ id: string }>();
  if (error || !media) {
    // Sin fila en la base, el objeto quedaría huérfano: se borra.
    await bucket.delete(key);
    return back(error?.message.includes('google') ? 'google' : 'error');
  }

  const { count } = await db.from('place_media').select('media_id', { count: 'exact', head: true }).eq('place_id', placeId);
  await db.from('place_media').insert({ place_id: placeId, media_id: media.id, sort_order: count ?? 0 });
  if (f.get('cover') === 'on') await db.from('places').update({ cover_media_id: media.id }).eq('id', placeId);

  return back('ok');
};
