import type { SupabaseClient } from '@supabase/supabase-js';
import type { Place, PlaceAttribution, Region } from './types';

const PLACE_COLUMNS =
  'id,slug,name,name_ja,summary_es,description_es,primary_category_id,status,operational_status,location,municipality_id,address_street,address_postcode,phone,website,email,social,opening_hours,price_level,wikidata_qid,cover_media_id,is_verified,verified_at,featured_type,rating_avg,rating_count,locked_fields,updated_at,published_at';

export async function getPlaceBySlug(db: SupabaseClient, slug: string): Promise<Place | null> {
  const { data, error } = await db.from('places').select(PLACE_COLUMNS).eq('slug', slug).maybeSingle<Place>();
  if (error) throw new Error(error.message);
  return data;
}

export async function getRedirect(db: SupabaseClient, path: string): Promise<string | null> {
  const { data } = await db.from('slug_redirects').select('new_path').eq('old_path', path).maybeSingle<{ new_path: string }>();
  return data?.new_path ?? null;
}

export async function getAttribution(db: SupabaseClient, placeId: string): Promise<PlaceAttribution[]> {
  const { data } = await db.rpc('place_attribution', { p_place_id: placeId });
  return (data as PlaceAttribution[] | null) ?? [];
}

export async function getRegion(db: SupabaseClient, id: number | null): Promise<Region | null> {
  if (id === null) return null;
  const { data } = await db.from('regions').select('id,name,slug,parent_id').eq('id', id).maybeSingle<Region>();
  return data;
}

export async function getCoverKey(db: SupabaseClient, mediaId: string | null): Promise<{ r2_key: string; alt_es: string } | null> {
  if (!mediaId) return null;
  const { data } = await db.from('media').select('r2_key,alt_es').eq('id', mediaId).maybeSingle<{ r2_key: string; alt_es: string }>();
  return data;
}

export { PLACE_COLUMNS };
