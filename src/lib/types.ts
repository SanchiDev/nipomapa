/**
 * Tipos de dominio usados por la app.
 * Fase 0: sustituir por los generados con `supabase gen types typescript`
 * y derivar estos alias de `Database['public']['Tables'][...]['Row']`.
 */
export type PublishStatus = 'draft' | 'pending' | 'published' | 'archived';
export type PlaceOperational = 'open' | 'temporarily_closed' | 'permanently_closed';
export type FeaturedType = 'editorial' | 'sponsored';
export type SuggestionKind = 'new_place' | 'edit_place' | 'report_closed' | 'new_event' | 'edit_event' | 'other';
export type SuggestionStatus = 'pending' | 'in_review' | 'accepted' | 'rejected' | 'spam';
export type DataSource = 'osm' | 'overture' | 'wikidata' | 'manual' | 'user_suggestion';

export interface Category {
  id: number;
  parent_id: number | null;
  slug: string;
  name_es: string;
  name_ja: string | null;
  color: string | null;
  icon: string | null;
  sort_order: number;
}

export interface Region {
  id: number;
  name: string;
  slug: string;
  parent_id: number | null;
}

export interface Place {
  id: string;
  slug: string;
  name: string;
  name_ja: string | null;
  summary_es: string | null;
  description_es: string | null;
  primary_category_id: number;
  status: PublishStatus;
  operational_status: PlaceOperational;
  /** GeoJSON devuelto por PostgREST para columnas geography. */
  location: { type: 'Point'; coordinates: [number, number] } | string;
  municipality_id: number | null;
  address_street: string | null;
  address_postcode: string | null;
  phone: string | null;
  website: string | null;
  email: string | null;
  social: Record<string, string>;
  opening_hours: string | null;
  price_level: number | null;
  wikidata_qid: string | null;
  cover_media_id: string | null;
  is_verified: boolean;
  verified_at: string | null;
  featured_type: FeaturedType | null;
  rating_avg: number | null;
  rating_count: number;
  locked_fields: string[];
  updated_at: string;
  published_at: string | null;
}

export interface PlaceAttribution {
  source: DataSource;
  license: string;
  attribution: string;
  source_url: string | null;
}

export interface Suggestion {
  id: string;
  kind: SuggestionKind;
  status: SuggestionStatus;
  place_id: string | null;
  payload: Record<string, unknown>;
  message: string | null;
  contact_email: string | null;
  created_at: string;
  review_note: string | null;
}

/** Propiedades compactas de cada punto del GeoJSON del mapa (ver map_places_geojson). */
export interface MapPointProps {
  /** slug */ s: string;
  /** nombre */ n: string;
  /** slug de categoría */ c: string;
  /** slug de la rama principal (calculado en la base) */ r?: string;
  /** municipio (o addr:city de OSM) */ m?: string;
  /** dirección (calle y número) */ a?: string;
  /** provincia (del municipio o de OSM) */ p?: string;
  /** código postal (sus 2 primeras cifras dan la provincia) */ z?: string;
  /** destacado: 'e' editorial · 's' patrocinado */ f?: 'e' | 's';
  /** verificado */ v?: 1;
  /** no abierto (cerrado temporalmente) */ x?: 1;
}

/** Forma pública de la ficha rápida del mapa. */
export interface QuickPlace {
  slug: string;
  name: string;
  name_ja: string | null;
  summary: string | null;
  address: string | null;
  /** Municipio (si se conoce); sirve para buscar el local en Google Maps. */
  city: string | null;
  website: string | null;
  /** Teléfono tal cual (botón «Llamar» en móvil). */
  phone: string | null;
  instagram: string | null;
  /** Horario en sintaxis OSM (Carto-chan avisa, prudente, si suele cerrar pronto). */
  opening_hours: string | null;
  lng: number | null;
  lat: number | null;
  image_url: string | null;
  image_alt: string | null;
  category: { slug: string; name: string; name_ja: string | null; color: string; root: string; root_name_ja: string | null };
  operational_status: 'open' | 'temporarily_closed' | 'permanently_closed';
  is_verified: boolean;
  featured_type: 'editorial' | 'sponsored' | null;
}
