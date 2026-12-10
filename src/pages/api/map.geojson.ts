import type { APIRoute } from 'astro';
import { publicClient } from '../../lib/supabase';
import { cache } from '../../lib/http';

export const prerender = false;

/** GeoJSON compacto de todos los lugares publicados. Cacheado en el edge. */
export const GET: APIRoute = async () => {
  const { data, error } = await publicClient().rpc('map_places_geojson');
  if (error) {
    console.error('map_places_geojson', error);
    return new Response('{"type":"FeatureCollection","features":[]}', {
      status: 503,
      headers: { 'Content-Type': 'application/geo+json', 'Cache-Control': 'no-store' },
    });
  }
  return new Response(JSON.stringify(data), {
    headers: {
      'Content-Type': 'application/geo+json; charset=utf-8',
      'Cache-Control': cache.public(600, 86400),
    },
  });
};
