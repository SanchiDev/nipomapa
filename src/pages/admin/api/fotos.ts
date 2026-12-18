import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import { LICENSES, MAX_IMAGE_BYTES, imageKey, sniffImage } from '../../../lib/upload';
import { purgePlaces } from '../../../lib/edge-cache';

export const prerender = false;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Fotos de un lugar. Acciones (campo `action`):
 * - (por defecto) subir: guarda en R2 (binding IMAGES) y registra en `media`.
 * - `cover`: la marca como portada (`places.cover_media_id`).
 * - `delete`: la quita del lugar; si ningún otro lugar la usa, borra la fila de
 *   `media` y el objeto de R2. Si era la portada, pasa a serlo la siguiente foto.
 * Sólo editores/admin: el middleware de /admin ya exige sesión y rol, y la
 * escritura en `media`/`place_media`/`places` pasa por RLS con su sesión.
 */
export const POST: APIRoute = async ({ request, locals, redirect, cache }) => {
  const db = locals.db!;
  const user = locals.user!;
  const f = await request.formData();
  const placeId = String(f.get('place_id') ?? '');
  if (!UUID.test(placeId)) return new Response('Lugar no válido', { status: 400 });
  // Cualquier cambio de fotos cambia la ficha pública: se purga al volver (también si falló, por si llegó a medias).
  const back = async (estado: string) => {
    await purgePlaces(cache, [placeId]);
    return redirect(`/admin/lugares/${placeId}?foto=${estado}#fotos`, 303);
  };

  const bucket = env.IMAGES;
  if (!bucket) return back('sin-r2');

  const action = f.get('action');
  if (action === 'cover' || action === 'delete') {
    const mediaId = String(f.get('media_id') ?? '');
    if (!UUID.test(mediaId)) return back('error');
    // Sólo se actúa sobre fotos que pertenecen a este lugar.
    const { data: link } = await db.from('place_media').select('media_id').eq('place_id', placeId).eq('media_id', mediaId).maybeSingle();
    if (!link) return back('error');

    if (action === 'cover') {
      const { error } = await db.from('places').update({ cover_media_id: mediaId }).eq('id', placeId);
      return back(error ? 'error' : 'portada');
    }

    const { data: place } = await db.from('places').select('cover_media_id').eq('id', placeId).single<{ cover_media_id: string | null }>();
    const { error: unlinkError } = await db.from('place_media').delete().eq('place_id', placeId).eq('media_id', mediaId);
    if (unlinkError) return back('error');
    if (place?.cover_media_id === mediaId) {
      const { data: next } = await db.from('place_media').select('media_id').eq('place_id', placeId).order('sort_order').limit(1).maybeSingle<{ media_id: string }>();
      await db.from('places').update({ cover_media_id: next?.media_id ?? null }).eq('id', placeId);
    }
    // ¿La usa otro lugar? Entonces sólo se desvincula.
    const { count } = await db.from('place_media').select('media_id', { count: 'exact', head: true }).eq('media_id', mediaId);
    if ((count ?? 0) === 0) {
      const { data: media } = await db.from('media').delete().eq('id', mediaId).select('r2_key').maybeSingle<{ r2_key: string }>();
      // El objeto se borra después de la fila: nunca queda una fila apuntando a nada.
      if (media) await bucket.delete(media.r2_key);
    }
    return back('eliminada');
  }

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
