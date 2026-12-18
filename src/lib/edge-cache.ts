/**
 * Caché de Cloudflare delante del Worker (Workers Cache, activada por el proveedor
 * cacheCloudflare() de astro.config.mjs). Las duraciones por ruta están en `routeRules`;
 * aquí, las etiquetas y la purga al editar en /admin (sin tokens: la caché es del Worker).
 *
 * Sólo funciona desplegado: en `astro dev` y `wrangler dev` set/invalidate no hacen nada.
 */
import type { APIContext } from 'astro';

type CacheLike = APIContext['cache'];

/** Etiqueta de todo lo cacheado que depende de un sitio (ficha y su JSON de la ficha rápida). */
export const placeTag = (id: string): string => `sitio:${id}`;

/** Respuestas «no existe»: poco rato, por si el sitio se publica enseguida. */
export const NOT_FOUND_CACHE = { maxAge: 300, swr: 0 } as const;

/**
 * Tras guardar, cerrar, archivar o verificar sitios en /admin: la ficha pública y su
 * ficha rápida se regeneran en la siguiente visita. /explorar, la portada y el mapa
 * se ponen al día solos en unas horas (routeRules). Un fallo de la purga no rompe el guardado.
 */
export async function purgePlaces(cache: CacheLike, ids: (string | null | undefined)[]): Promise<void> {
  const tags = ids.filter((id): id is string => typeof id === 'string' && id.length > 0).map(placeTag);
  if (!tags.length) return;
  try {
    await cache.invalidate({ tags });
  } catch (err) {
    console.error('[caché] No se pudo purgar', tags.length, 'sitios:', err);
  }
}
