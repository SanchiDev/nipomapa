import type { APIRoute } from 'astro';
import { publicClient } from '../../../lib/supabase';
import { getCoverKey, getPlaceBySlug, getRegion } from '../../../lib/places';
import { loadCategories } from '../../../lib/categories';
import { lngLat } from '../../../lib/geo';
import { imageUrl } from '../../../lib/media';
import { cache, json } from '../../../lib/http';
import { NOT_FOUND_CACHE, placeTag } from '../../../lib/edge-cache';
import type { QuickPlace } from '../../../lib/types';

export const prerender = false;

/** Normaliza el campo social.instagram (usuario, @usuario o URL) a una URL. */
function instagramUrl(value: string | undefined): string | null {
  if (!value) return null;
  const v = value.trim();
  if (/^https?:\/\/(www\.)?instagram\.com\//i.test(v)) return v;
  const handle = v.replace(/^@/, '');
  return /^[a-z0-9._]{1,30}$/i.test(handle) ? `https://www.instagram.com/${handle}/` : null;
}

export const GET: APIRoute = async ({ params, cache: edge }) => {
  const slug = params['slug'];
  if (!slug) return json({ error: 'not_found' }, { status: 404 });
  const db = publicClient();
  const place = await getPlaceBySlug(db, slug);
  if (!place) {
    edge.set(NOT_FOUND_CACHE);
    return json({ error: 'not_found' }, { status: 404, cacheControl: cache.public(60, 600) });
  }
  // Ficha rápida del mapa: misma etiqueta que /sitio, se purga al editar el sitio.
  edge.set({ tags: [placeTag(place.id)] });

  const [tree, municipality, cover] = await Promise.all([
    loadCategories(db),
    getRegion(db, place.municipality_id),
    getCoverKey(db, place.cover_media_id),
  ]);
  const province = municipality ? await getRegion(db, municipality.parent_id) : null;
  const category = tree.byId.get(place.primary_category_id);
  const root = category ? tree.bySlug.get(tree.rootSlugOf[category.slug] ?? category.slug) : undefined;
  const coords = lngLat(place.location);
  const street = [place.address_street, [place.address_postcode, municipality?.name].filter(Boolean).join(' ')].filter(Boolean);
  if (province && province.name !== municipality?.name) street.push(province.name);

  const body: QuickPlace = {
    slug: place.slug,
    name: place.name,
    name_ja: place.name_ja,
    summary: place.summary_es,
    address: street.length ? street.join(', ') : null,
    city: municipality?.name ?? null,
    website: place.website,
    phone: place.phone,
    instagram: instagramUrl(place.social['instagram']),
    opening_hours: place.opening_hours,
    lng: coords?.[0] ?? null,
    lat: coords?.[1] ?? null,
    image_url: cover ? imageUrl(cover.r2_key, { width: 640 }) : null,
    image_alt: cover?.alt_es ?? null,
    category: {
      slug: category?.slug ?? 'otros',
      name: category?.name_es ?? 'Sitio',
      name_ja: category?.name_ja ?? null,
      color: category?.color ?? root?.color ?? '#1c1c1c',
      root: root?.slug ?? category?.slug ?? 'otros',
      root_name_ja: root?.name_ja ?? null,
    },
    operational_status: place.operational_status,
    is_verified: place.is_verified,
    featured_type: place.featured_type,
  };
  return json(body, { cacheControl: cache.public(600, 86400) });
};
