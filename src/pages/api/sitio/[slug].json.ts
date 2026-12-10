import type { APIRoute } from 'astro';
import { publicClient } from '../../../lib/supabase';
import { getPlaceBySlug, getRegion } from '../../../lib/places';
import { cache, json } from '../../../lib/http';

export const prerender = false;

/** Datos mínimos para la ficha rápida del mapa. */
export const GET: APIRoute = async ({ params }) => {
  const slug = params['slug'];
  if (!slug) return json({ error: 'not_found' }, { status: 404 });
  const db = publicClient();
  const place = await getPlaceBySlug(db, slug);
  if (!place) return json({ error: 'not_found' }, { status: 404, cacheControl: cache.public(60, 600) });
  const municipality = await getRegion(db, place.municipality_id);
  return json(
    {
      slug: place.slug,
      name: place.name,
      name_ja: place.name_ja,
      summary: place.summary_es,
      address: [place.address_street, place.address_postcode, municipality?.name].filter(Boolean).join(', '),
      website: place.website,
      operational_status: place.operational_status,
      is_verified: place.is_verified,
      featured_type: place.featured_type,
    },
    { cacheControl: cache.public(600, 86400) },
  );
};
