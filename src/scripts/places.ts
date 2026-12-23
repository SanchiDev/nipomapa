/**
 * Datos de los lugares del mapa (/api/map.geojson): descarga, índice de búsqueda
 * y recuentos por categoría. NO depende de MapLibre: así los filtros y Carto-chan
 * funcionan aunque el mapa base (WebGL, worker, estilo) falle. SÓLO cliente.
 */
import type { FeatureCollection, Point } from 'geojson';
import type { MapPointProps } from '../lib/types';
import { PROVINCES, provinceNamesOf } from '../lib/provinces';

export type PlacesCollection = FeatureCollection<Point, MapPointProps>;

/** Datos de búsqueda de cada lugar, ya normalizados. */
export interface SearchEntry {
  /** Nombre, ciudad, dirección, provincia, subcategoría y rama. */
  text: string;
  /** Sólo el nombre del sitio (los que lo llevan en el nombre salen antes). */
  name: string;
  city: string;
  provinces: string[];
}

/**
 * Municipio o provincia con sitios publicados, derivado de los propios lugares
 * (sin lista fija): sirve al autocompletado del buscador y al encuadre con Enter.
 */
export interface SearchArea {
  kind: 'ciudad' | 'provincia';
  /** Nombre para mostrar (la grafía más repetida, con tildes). */
  name: string;
  /** Nombres normalizados con los que se encuentra (incluye cooficiales). */
  keys: string[];
  /** Ciudad: su provincia más habitual, para distinguir homónimos. */
  province?: string;
  count: number;
  /** Media de las coordenadas de sus sitios [lng, lat]. */
  center: [number, number];
  /** Caja [[oeste, sur], [este, norte]] de sus sitios. */
  bbox: [[number, number], [number, number]];
}

export interface PlacesData {
  all: PlacesCollection;
  searchIndex: Map<string, SearchEntry>;
  /** Municipios y provincias con sitios, de más a menos sitios. */
  areas: SearchArea[];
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

const COUNTRY_SUFFIX = /\s*[,(-]\s*(españa|spain|espanya|espainia|espanha)\)?\s*$/i;
const LEADING_POSTCODE = /^\s*\d{5}\s*[,-]?\s*/;
const TRAILING_POSTCODE = /\s*[,-]?\s*\d{5}\s*$/;
const MINOR_WORDS = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'i', 'e', 'da', 'do', 'das', 'dos']);
const PROVINCE_KEYS = new Set(Object.values(PROVINCES).flat().map((n) => normalize(n)));

/**
 * Limpia el municipio que llega de OSM (addr:city, escrito a mano): quita el país,
 * el código postal y la provincia entre paréntesis o tras coma («Mérida, Badajoz»),
 * y pone mayúsculas si viene todo en minúsculas o en mayúsculas.
 */
export function cleanCityName(raw: string | undefined): string {
  if (!raw) return '';
  let name = raw.replace(/\s+/g, ' ').trim();
  name = name.replace(COUNTRY_SUFFIX, '').replace(LEADING_POSTCODE, '').replace(TRAILING_POSTCODE, '');
  // «Alcalá de Henares (Madrid)» o «Mérida, Badajoz»: fuera la provincia.
  const tail = /^(.+?)\s*(?:\(([^)]+)\)|,\s*([^,]+))$/.exec(name);
  const prov = tail?.[2] ?? tail?.[3];
  if (tail?.[1] && prov && PROVINCE_KEYS.has(normalize(prov))) name = tail[1];
  name = name.trim();
  if (name === name.toLowerCase() || name === name.toUpperCase()) {
    name = name
      .toLowerCase()
      .split(' ')
      .map((w, i) => (i > 0 && MINOR_WORDS.has(w) ? w : w.replace(/(^|[-'’])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase())))
      .join(' ');
  }
  return name;
}

interface AreaAcc {
  kind: SearchArea['kind'];
  names: Map<string, number>;
  keys: Set<string>;
  provinces: Map<string, number>;
  count: number;
  sumLng: number;
  sumLat: number;
  bbox: [[number, number], [number, number]];
}

/** La grafía más repetida; a igualdad, la que lleva tildes. */
function mostCommon(counts: Map<string, number>): string {
  let best = '';
  let bestN = -1;
  for (const [name, n] of counts) {
    if (n > bestN || (n === bestN && /[^\x00-\x7f]/.test(name) && !/[^\x00-\x7f]/.test(best))) {
      best = name;
      bestN = n;
    }
  }
  return best;
}

function addTo(
  accs: Map<string, AreaAcc>,
  kind: SearchArea['kind'],
  name: string,
  aliases: readonly string[],
  province: string | undefined,
  [lng, lat]: [number, number],
): void {
  const key = normalize(name);
  if (!key) return;
  let acc = accs.get(key);
  if (!acc) {
    acc = { kind, names: new Map(), keys: new Set([key]), provinces: new Map(), count: 0, sumLng: 0, sumLat: 0, bbox: [[lng, lat], [lng, lat]] };
    accs.set(key, acc);
  }
  acc.names.set(name, (acc.names.get(name) ?? 0) + 1);
  for (const a of aliases) acc.keys.add(normalize(a));
  if (province) acc.provinces.set(province, (acc.provinces.get(province) ?? 0) + 1);
  acc.count++;
  acc.sumLng += lng;
  acc.sumLat += lat;
  acc.bbox = [[Math.min(acc.bbox[0][0], lng), Math.min(acc.bbox[0][1], lat)], [Math.max(acc.bbox[1][0], lng), Math.max(acc.bbox[1][1], lat)]];
}

function finish(acc: AreaAcc): SearchArea {
  const province = acc.kind === 'ciudad' ? mostCommon(acc.provinces) : '';
  return {
    kind: acc.kind,
    name: mostCommon(acc.names),
    keys: [...acc.keys],
    ...(province ? { province } : {}),
    count: acc.count,
    center: [acc.sumLng / acc.count, acc.sumLat / acc.count],
    bbox: acc.bbox,
  };
}

/**
 * Municipios y provincias que encajan con lo escrito (ya normalizado), por relevancia
 * (nombre exacto > empieza por > alguna palabra empieza por > lo contiene) y después
 * por nº de sitios. `contains = false` descarta «lo contiene» a mitad de palabra («ramen» →
 * Santa Coloma de GRAMENet): el buscador sólo lo usa si ningún sitio encaja mejor. Una provincia que se llama igual que un municipio ya listado
 * (las capitales) no se repite.
 */
export function matchAreas(areas: SearchArea[], query: string, limit = 4, contains = true): SearchArea[] {
  if (!query) return [];
  const scoreOf = (area: SearchArea): number => {
    let best = 9;
    for (const k of area.keys) {
      if (k === query) return 0;
      if (query.length < 2) continue;
      if (k.startsWith(query)) best = Math.min(best, 1);
      else if ([' ', '-', "'", '’'].some((sep) => k.includes(sep + query))) best = Math.min(best, 2);
      else if (contains && query.length >= 3 && k.includes(query)) best = Math.min(best, 3);
    }
    return best;
  };
  const scored = areas
    .map((area) => ({ area, score: scoreOf(area) }))
    .filter((x) => x.score < 9)
    .sort((a, b) => a.score - b.score || b.area.count - a.area.count || (a.area.kind === 'ciudad' ? -1 : 1));
  const cityKeys = new Set(scored.flatMap(({ area }) => (area.kind === 'ciudad' ? area.keys : [])));
  return scored
    .filter(({ area }) => area.kind === 'ciudad' || !area.keys.some((k) => cityKeys.has(k)))
    .slice(0, limit)
    .map(({ area }) => area);
}

/** Separadores tras los que empieza una palabra en el texto normalizado de búsqueda. */
const WORD_BREAK = /[\s\-·(),.'’/"«»:;&+]/;

/** ¿`word` aparece en `text` al principio de alguna palabra? («ramen» sí en «sapporo ramen», no en «gramenet»). */
export function startsWord(text: string, word: string): boolean {
  for (let i = text.indexOf(word); i !== -1; i = text.indexOf(word, i + 1)) {
    if (i === 0 || WORD_BREAK.test(text[i - 1] ?? '')) return true;
  }
  return false;
}

/** Descarga los lugares publicados y prepara índice y recuentos. */
export async function loadPlaces(categories: PlaceCategory[]): Promise<PlacesData> {
  // 'no-cache': pregunta siempre a Cloudflare si hay sitios nuevos (304 si no). Salta también las
  // copias que los navegadores guardaron cuando la respuesta permitía un día de stale-while-revalidate.
  const res = await fetch('/api/map.geojson', { cache: 'no-cache' });
  if (!res.ok) throw new Error(`/api/map.geojson: HTTP ${res.status}`);
  const all = (await res.json()) as PlacesCollection;

  const rootOf = new Map(categories.map((c) => [c.slug, c.root]));
  const nameOf = new Map(categories.map((c) => [c.slug, c.name]));
  const searchIndex = new Map<string, SearchEntry>();
  const counts = new Map<string, number>();
  const cities = new Map<string, AreaAcc>();
  const provinceAreas = new Map<string, AreaAcc>();

  for (const ft of all.features) {
    const p = ft.properties;
    // Garantiza 'r' en todos los puntos (API antigua sin 'r': se deduce de la jerarquía).
    const r = (p.r ??= rootOf.get(p.c) ?? p.c);
    const provinces = [...new Set([p.p, ...provinceNamesOf(p.z)].filter((x): x is string => !!x))];
    const city = cleanCityName(p.m);
    const lngLat = ft.geometry.coordinates as [number, number];
    if (city) addTo(cities, 'ciudad', city, [], provinces[0], lngLat);
    if (provinces[0]) addTo(provinceAreas, 'provincia', provinces[0], provinces, undefined, lngLat);
    searchIndex.set(p.s, {
      text: normalize([p.n, city, p.m, p.a, ...provinces, nameOf.get(p.c), nameOf.get(r)].filter(Boolean).join(' · ')),
      name: normalize(p.n),
      city: normalize(city),
      provinces: provinces.map(normalize),
    });
    counts.set(r, (counts.get(r) ?? 0) + 1);
    // También por subcategoría, para la segunda fila de filtros.
    if (p.c !== r) counts.set(p.c, (counts.get(p.c) ?? 0) + 1);
  }
  const areas = [...cities.values(), ...provinceAreas.values()].map(finish).sort((a, b) => b.count - a.count);
  return { all, searchIndex, counts, areas };
}
