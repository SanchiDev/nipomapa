import type { APIRoute } from 'astro';
import { publicClient } from '../../lib/supabase';
import { cache } from '../../lib/http';

export const prerender = false;

/** GeoJSON compacto de todos los lugares publicados. Cacheado en el edge; se purga al publicar o editar en /admin. */
export const GET: APIRoute = async () => {
  const { data, error } = await publicClient().rpc('map_places_geojson');
  if (error) {
    console.error('map_places_geojson', error);
    return new Response('{"type":"FeatureCollection","features":[]}', {
      status: 503,
      headers: { 'Content-Type': 'application/geo+json', 'Cache-Control': 'no-store' },
    });
  }
  const body = JSON.stringify(data);
  // Con ETag, el navegador que ya tiene esta versión sólo recibe un 304 de Cloudflare.
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body)));
  const etag = `W/"${[...hash.slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('')}"`;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/geo+json; charset=utf-8',
      'Cache-Control': cache.revalidate,
      ETag: etag,
    },
  });
};
