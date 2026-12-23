/**
 * Caché de Cloudflare delante del Worker (Workers Cache, activada por el proveedor
 * cacheCloudflare() de astro.config.mjs). Las duraciones por ruta están en `routeRules`;
 * aquí, las etiquetas y la purga al editar en /admin (sin tokens: la caché es del Worker).
 * Desde fuera del Worker (scripts, SQL a mano) no se puede purgar: esos cambios llegan
 * cuando caduca cada ruta.
 *
 * Sólo funciona desplegado: `astro dev` no guarda nada y `wrangler dev` no tiene cache.purge()
 * (allí purgePlaces devuelve `false`).
 */
/** Etiqueta de todo lo cacheado que depende de un sitio (ficha y su JSON de la ficha rápida). */
export const placeTag = (id: string): string => `sitio:${id}`;

/**
 * Etiqueta de todo lo que lista sitios: mapa, portada, /explorar y sitemap. Se pone en las
 * `routeRules` de astro.config.mjs (allí escrita a mano: ese archivo no importa de src/).
 */
export const LISTINGS_TAG = 'listados';

/**
 * Respuestas «no existe»: poco rato, y con la etiqueta de los listados para que se borren
 * en cuanto se publique algo (la ficha recién publicada o la provincia que llega a 3 sitios).
 */
export const NOT_FOUND_CACHE = { maxAge: 300, swr: 0, tags: [LISTINGS_TAG] };

/** Etiquetas por llamada a purge() (máximo de Cloudflare). Publicar 100 pendientes de golpe lo supera. */
const PURGE_BATCH = 100;

/** Aviso para /admin cuando purgePlaces devuelve `false`. */
export const PURGE_FAILED = ' No se pudo refrescar la caché: el mapa tardará hasta 20 minutos en mostrar el cambio; la ficha y los listados, varias horas.';

/**
 * Tras publicar, guardar, cerrar, archivar o verificar sitios en /admin: se borran la ficha
 * pública, su ficha rápida y todos los listados, y se regeneran en la siguiente visita.
 * Un fallo de la purga no rompe el guardado: devuelve `false` (el mapa se pone al día solo
 * en unos minutos, ver routeRules).
 *
 * Llama a cache.purge() directamente y no a Astro.cache.invalidate(), que descarta el
 * resultado: un rechazo de Cloudflare (p. ej. por límite de purgas) pasaría inadvertido.
 */
export async function purgePlaces(ids: (string | null | undefined)[]): Promise<boolean> {
  const tags = ids.filter((id): id is string => typeof id === 'string' && id.length > 0).map(placeTag);
  if (!tags.length) return true;
  // En desarrollo no hay caché que purgar.
  if (import.meta.env.DEV) return true;
  try {
    const { cache } = await import('cloudflare:workers');
    // Los listados van en la primera tanda: son lo que más se nota si se agota el límite de purgas.
    const all = [LISTINGS_TAG, ...tags];
    let ok = true;
    for (let i = 0; i < all.length; i += PURGE_BATCH) {
      const result = await cache.purge({ tags: all.slice(i, i + PURGE_BATCH) });
      if (result.success) continue;
      ok = false;
      console.error('[caché] Purga rechazada', tags.length, 'sitios:', JSON.stringify(result.errors));
    }
    return ok;
  } catch (err) {
    console.error('[caché] No se pudo purgar', tags.length, 'sitios:', err);
  }
  return false;
}
