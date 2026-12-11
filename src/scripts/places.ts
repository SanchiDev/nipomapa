/**
 * Datos de los lugares del mapa (/api/map.geojson): descarga, índice de búsqueda
 * y recuentos por categoría. NO depende de MapLibre: así los filtros y Carto-chan
 * funcionan aunque el mapa base (WebGL, worker, estilo) falle. SÓLO cliente.
 */
import type { FeatureCollection, Point } from 'geojson';
import type { MapPointProps } from '../lib/types';
import { provinceNamesOf } from '../lib/provinces';

export type PlacesCollection = FeatureCollection<Point, MapPointProps>;

/** Datos de búsqueda de cada lugar, ya normalizados. */
export interface SearchEntry {
  /** Nombre, ciudad, dirección, provincia, subcategoría y rama. */
  text: string;
  city: string;
  provinces: string[];
}

export interface PlacesData {
  all: PlacesCollection;
  searchIndex: Map<string, SearchEntry>;
  /** Nº de lugares por rama principal y por subcategoría. */
  counts: Map<string, number>;
}

/** Lo mínimo de cada categoría que necesita el índice. */
export interface PlaceCategory {
  slug: string;
  name: string;
  root: string;
}

/** Minúsculas y sin tildes, para comparar texto. */
export function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Descarga los lugares publicados y prepara índice y recuentos. */
export async function loadPlaces(categories: PlaceCategory[]): Promise<PlacesData> {
  const res = await fetch('/api/map.geojson');
  if (!res.ok) throw new Error(`/api/map.geojson: HTTP ${res.status}`);
  const all = (await res.json()) as PlacesCollection;

  const rootOf = new Map(categories.map((c) => [c.slug, c.root]));
  const nameOf = new Map(categories.map((c) => [c.slug, c.name]));
  const searchIndex = new Map<string, SearchEntry>();
  const counts = new Map<string, number>();

  for (const ft of all.features) {
    const p = ft.properties;
    // Garantiza 'r' en todos los puntos (API antigua sin 'r': se deduce de la jerarquía).
    const r = (p.r ??= rootOf.get(p.c) ?? p.c);
    const provinces = [...new Set([p.p, ...provinceNamesOf(p.z)].filter((x): x is string => !!x))];
    searchIndex.set(p.s, {
      text: normalize([p.n, p.m, p.a, ...provinces, nameOf.get(p.c), nameOf.get(r)].filter(Boolean).join(' · ')),
      city: normalize(p.m ?? ''),
      provinces: provinces.map(normalize),
    });
    counts.set(r, (counts.get(r) ?? 0) + 1);
    // También por subcategoría, para la segunda fila de filtros.
    if (p.c !== r) counts.set(p.c, (counts.get(p.c) ?? 0) + 1);
  }
  return { all, searchIndex, counts };
}
