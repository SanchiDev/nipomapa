/**
 * Deduplicación de la importación OSM, en memoria (sin RPC por elemento).
 *
 * Un elemento OSM es el mismo sitio que un lugar ya guardado si:
 *  1. ese lugar ya tiene su osm_id en place_sources (lo resuelve el importador), o
 *  2. está a MENOS DE 50 m y los nombres son «el mismo» según sameName().
 *
 * Se compara con lugares en cualquier estado (publicados, pendientes, borradores y
 * archivados): un candidato que Álvaro ya descartó (archivado) no debe volver a entrar
 * con otro osm_id, ni un pendiente duplicarse en la siguiente pasada.
 */
import { normName } from './osm.ts';

export const DUPLICATE_RADIUS_M = 50;
/** Umbral de similitud por trigramas (0–1), como pg_trgm.similarity(). */
export const NAME_SIMILARITY = 0.5;

/** Palabras que no distinguen un sitio de otro («Restaurante Sakura» = «Sakura»). */
const GENERIC = new Set([
  'restaurante', 'restaurant', 'rest', 'bar', 'cafe', 'cafeteria', 'tienda', 'shop', 'store', 'club', 'asociacion',
  'associacio', 'centro', 'centre', 'center', 'de', 'del', 'la', 'el', 'los', 'las', 'l', 'y', 'i', 'and', 'the',
  'japones', 'japonesa', 'japanese', 'japo', 's', 'sl', 'sa', 'slu',
]);

/** Nombre normalizado sin palabras genéricas (si no queda nada, el nombre entero). */
export function coreName(name: string): string {
  const full = normName(name);
  const core = full.split(' ').filter((w) => w && !GENERIC.has(w)).join(' ');
  return core || full;
}

/** Trigramas por palabra, con el mismo relleno que pg_trgm («  pal », « pa»…). */
function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (const w of s.split(' ').filter(Boolean)) {
    const padded = `  ${w} `;
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  }
  return out;
}

/** Similitud de trigramas (Jaccard), equivalente a pg_trgm.similarity(). */
export function similarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/**
 * ¿Dos nombres designan el mismo sitio? (solo tiene sentido junto a la distancia < 50 m)
 *  - iguales tras normalizar y quitar palabras genéricas, o
 *  - uno contiene al otro como palabras completas, con al menos 4 letras
 *    («Sakura» ⊂ «Sakura Sushi Bar»), o
 *  - similitud de trigramas ≥ 0,5 (erratas y variantes: «Ramen Kagura» / «Ramen-Kagura Madrid»).
 */
export function sameName(a: string, b: string): boolean {
  const ca = coreName(a);
  const cb = coreName(b);
  if (!ca || !cb) return false;
  if (ca === cb) return true;
  const [short, long] = ca.length <= cb.length ? [ca, cb] : [cb, ca];
  if (short.replace(/ /g, '').length >= 4 && ` ${long} `.includes(` ${short} `)) return true;
  return similarity(ca, cb) >= NAME_SIMILARITY;
}

/** Distancia en metros (haversine). */
export function distanceM(lon1: number, lat1: number, lon2: number, lat2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

export interface IndexedPlace {
  id: string;
  name: string;
  status: string;
  lon: number;
  lat: number;
}

/** Rejilla de ~0,001° (≈ 110 m) para buscar vecinos sin recorrer toda la lista. */
export class PlaceIndex {
  private cells = new Map<string, IndexedPlace[]>();
  private static key = (lon: number, lat: number) => `${Math.floor(lon * 1000)}:${Math.floor(lat * 1000)}`;

  add(place: IndexedPlace): void {
    const k = PlaceIndex.key(place.lon, place.lat);
    const list = this.cells.get(k);
    if (list) list.push(place);
    else this.cells.set(k, [place]);
  }

  /** Lugar a menos de 50 m con un nombre equivalente (el más cercano), o null. */
  findDuplicate(name: string, lon: number, lat: number): (IndexedPlace & { distance: number }) | null {
    const cx = Math.floor(lon * 1000);
    const cy = Math.floor(lat * 1000);
    let best: (IndexedPlace & { distance: number }) | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const p of this.cells.get(`${cx + dx}:${cy + dy}`) ?? []) {
          const d = distanceM(lon, lat, p.lon, p.lat);
          if (d < DUPLICATE_RADIUS_M && (!best || d < best.distance) && sameName(name, p.name)) best = { ...p, distance: d };
        }
      }
    }
    return best;
  }
}
