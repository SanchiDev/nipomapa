/**
 * Datos para compartir un sitio: título y descripción de las metaetiquetas y la
 * tarjeta Open Graph (/og/sitio/<slug>.png). Lo usan la portada con ?sitio=<slug>,
 * la ficha /sitio/<slug> y el propio endpoint de la imagen, así los tres coinciden.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Category, Place, Region } from './types';
import type { CategoryTree } from './categories.ts';
import { loadCategories } from './categories.ts';
import { getPlaceBySlug, getRegion } from './places.ts';
import type { OgCardInput } from './og-card';

/** Súbelo al cambiar el diseño de la tarjeta: invalida todas las imágenes guardadas en R2.
 *  (2: desde scripts/generar-og.ts; con la 1 las apps sólo llegaron a ver la tarjeta general.) */
export const OG_CARD_VERSION = 2;

export interface PlaceShare {
  slug: string;
  /** «Monumento a Hasekura Tsunenaga · Patrimonio en Coria del Río» (BaseLayout añade «· NipoMapa»). */
  title: string;
  description: string;
  imageAlt: string;
  card: OgCardInput;
  /** Huella de `card`: cambia con los datos y renueva la caché de WhatsApp, X… (?v=). */
  version: string;
}

interface ShareSource {
  place: Place;
  category: Category;
  root: Category;
  municipality: Region | null;
  province: Region | null;
}

async function fingerprint(card: OgCardInput): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([OG_CARD_VERSION, card]));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...hash.slice(0, 5)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function buildPlaceShare({ place, category, root, municipality, province }: ShareSource): Promise<PlaceShare> {
  const town = municipality?.name ?? province?.name ?? null;
  const where = municipality && province && province.name !== municipality.name ? `${municipality.name} · ${province.name}` : town;
  const card: OgCardInput = {
    name: place.name,
    category: category.name_es,
    root: root.slug,
    sub: category.slug,
    color: category.color ?? root.color ?? '#1c1c1c',
    where,
    verified: place.is_verified,
    closed: place.operational_status === 'permanently_closed',
  };
  return {
    slug: place.slug,
    title: `${place.name} · ${category.name_es} en ${town ?? 'España'}`,
    description:
      place.summary_es ?? `${place.name}: ${category.name_es.toLowerCase()} en ${town ?? 'España'}. Dirección, horario y cómo llegar en NipoMapa.`,
    imageAlt: `${place.name} (${category.name_es}${where ? `, ${where}` : ''}) en NipoMapa, con el sello 図.`,
    card,
    version: await fingerprint(card),
  };
}

/** Carga el sitio y arma sus datos para compartir; null si no existe (o no es público). */
export async function loadPlaceShare(db: SupabaseClient, slug: string, tree?: CategoryTree): Promise<PlaceShare | null> {
  const place = await getPlaceBySlug(db, slug);
  if (!place) return null;
  const [categories, municipality] = await Promise.all([tree ?? loadCategories(db), getRegion(db, place.municipality_id)]);
  const province = municipality ? await getRegion(db, municipality.parent_id) : null;
  const category = categories.byId.get(place.primary_category_id);
  if (!category) return null;
  const root = categories.bySlug.get(categories.rootSlugOf[category.slug] ?? category.slug) ?? category;
  return buildPlaceShare({ place, category, root, municipality, province });
}

/** URL absoluta de la tarjeta (con ?v= para que las apps no sirvan una versión vieja). */
export function placeOgImageUrl(site: URL | string, share: Pick<PlaceShare, 'slug' | 'version'>): string {
  return new URL(`/og/sitio/${encodeURIComponent(share.slug)}.png?v=${share.version}`, site).toString();
}
