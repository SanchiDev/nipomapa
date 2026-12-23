/**
 * Geocodificación para los scripts (Node, NUNCA el Worker), solo con fuentes abiertas:
 *  - Nominatim: el buscador oficial de OpenStreetMap (ODbL). Su política pide como mucho una
 *    petición por segundo, un User-Agent propio y guardar las respuestas para no repetirlas.
 *  - CartoCiudad: portales oficiales del Instituto Geográfico Nacional (CC BY 4.0).
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { normName, type OsmElement } from './osm.ts';

const NOMINATIM = 'https://nominatim.openstreetmap.org';
const CARTOCIUDAD = 'https://www.cartociudad.es/geocoder/api/geocoder/candidates';
const HEADERS = { 'User-Agent': 'NipoMapa-importer/0.1', 'Accept-Language': 'es' };
const CACHE_DIR = '.cache-osm';
const CACHE_MS = 24 * 60 * 60_000;

export const IGN_ATTRIBUTION = '© Instituto Geográfico Nacional (CartoCiudad), CC BY 4.0';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface NominatimHit {
  osm_type: 'node' | 'way' | 'relation';
  osm_id: number;
  lat: string;
  lon: string;
  category: string;
  type: string;
  name?: string;
  display_name?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
}

export function nominatimUrl(path: 'search' | 'lookup', params: Record<string, string>): string {
  const url = new URL(`${NOMINATIM}/${path}`);
  url.search = new URLSearchParams({ format: 'jsonv2', addressdetails: '1', extratags: '1', ...params }).toString();
  return url.toString();
}

export async function nominatim(path: 'search' | 'lookup', params: Record<string, string>): Promise<NominatimHit[]> {
  const res = await fetch(nominatimUrl(path, params), { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
  await sleep(1100); // política de Nominatim: como mucho 1 petición por segundo
  if (!res.ok) throw new Error(`Nominatim: HTTP ${res.status}`);
  return (await res.json()) as NominatimHit[];
}

export const toElement = (h: NominatimHit): OsmElement => ({
  type: h.osm_type,
  id: h.osm_id,
  lat: Number(h.lat),
  lon: Number(h.lon),
  tags: {
    ...(h.extratags ?? {}),
    [h.category]: h.type,
    ...(h.name ? { name: h.name } : {}),
    ...(h.address?.['road'] ? { 'addr:street': h.address['road'] } : {}),
  },
});

export interface Portal {
  type: string;
  address: string;
  muni: string;
  postalCode: string | null;
  portalNumber: number | null;
  lat: number;
  lng: number;
}

/** Archivo de caché de una URL (un día): repetir una simulación no repite las peticiones. */
export const cacheFile = (url: string): string =>
  join(CACHE_DIR, `geo-${createHash('sha256').update(url).digest('hex').slice(0, 16)}.json`);

async function cached<T>(url: string, load: () => Promise<T>): Promise<T> {
  const file = cacheFile(url);
  try {
    if (Date.now() - (await stat(file)).mtimeMs < CACHE_MS) return JSON.parse(await readFile(file, 'utf8')) as T;
  } catch {
    /* Sin caché: se pide. */
  }
  const data = await load();
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(file, JSON.stringify(data));
  return data;
}

export const searchOsm = (q: string): Promise<NominatimHit[]> => {
  const params = { q, countrycodes: 'es', limit: '10' };
  return cached(nominatimUrl('search', params), () => nominatim('search', params));
};

export const lookupOsm = (osm: string): Promise<NominatimHit[]> => {
  const [type = '', id = ''] = osm.split('/');
  const params = { osm_ids: `${type.charAt(0).toUpperCase()}${id}` };
  return cached(nominatimUrl('lookup', params), () => nominatim('lookup', params));
};

export const cartociudadUrl = (q: string): string => `${CARTOCIUDAD}?${new URLSearchParams({ q, limit: '20' }).toString()}`;

export const searchPortals = (q: string): Promise<Portal[]> =>
  cached(cartociudadUrl(q), async () => {
    const res = await fetch(cartociudadUrl(q), { headers: HEADERS, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`CartoCiudad: HTTP ${res.status}`);
    return (await res.json()) as Portal[];
  });

/** Tipo de vía en su forma canónica, para no confundir «Calle Mayor» con «Plaza Mayor». */
const VIAS: Record<string, string> = {
  calle: 'calle', c: 'calle', cl: 'calle', carrer: 'calle', rua: 'calle', kalea: 'calle',
  avenida: 'avenida', avinguda: 'avenida', avda: 'avenida', av: 'avenida', etorbidea: 'avenida',
  plaza: 'plaza', placa: 'plaza', praza: 'plaza', pza: 'plaza', pl: 'plaza',
  paseo: 'paseo', passeig: 'paseo', po: 'paseo', carretera: 'carretera', ctra: 'carretera',
  ronda: 'ronda', camino: 'camino', cami: 'camino', travesia: 'travesia', glorieta: 'glorieta', pasaje: 'pasaje', passatge: 'pasaje',
};
const LINKS = new Set(['de', 'del', 'la', 'el', 'los', 'las', 'les', 'els', 'l', 'd', 'i', 'y']);

/** «Mercado X, C. de Santa Isabel, 5, puesto 42» → { street: 'C. de Santa Isabel', number: 5 }. */
export function parseAddress(address: string): { street: string; number: number } | null {
  const m = /^(.*?\p{L}.*?)[\s,]+(?:n[.ºo°]*\s*)?(\d{1,4})(?!\d)/u.exec(address.trim());
  const street = m?.[1]?.replace(/[\s,]+$/, '').split(',').at(-1)?.trim();
  return street && m?.[2] ? { street, number: Number(m[2]) } : null;
}

function splitStreet(street: string): { via: string | null; core: string } {
  const words = normName(street).split(' ').filter(Boolean);
  const via = words.length > 1 ? (VIAS[words[0]!] ?? null) : null;
  return { via, core: (via ? words.slice(1) : words).filter((w) => !LINKS.has(w)).join(' ') };
}

/** Consulta para CartoCiudad: con «de» o el código postal a veces no encuentra el portal exacto. */
export function portalQuery(address: string, town: string): string | null {
  const a = parseAddress(address);
  if (!a) return null;
  const { via, core } = splitStreet(a.street);
  return `${via ? `${via} ` : ''}${core} ${a.number}, ${town}`;
}

/** «Vitoria-Gasteiz» = «Vitoria»; «Las Rozas de Madrid» ≠ «Madrid». */
export function sameTown(a: string, b: string): boolean {
  const parts = (s: string) => [s, ...s.split(/[/-]/)].map(normName).filter(Boolean);
  return parts(a).some((x) => parts(b).includes(x));
}

/** El portal exacto (misma vía, número, municipio y, si se sabe, código postal); nunca el vecino. */
export function pickPortal(portals: Portal[], address: string, town: string, postcode: string | null): Portal | null {
  const want = parseAddress(address);
  if (!want) return null;
  const street = splitStreet(want.street);
  const hits = portals.filter((p) => {
    const other = splitStreet(p.address.split(',')[0]!.replace(/\s\d+\S*$/, ''));
    return (
      p.type === 'portal' &&
      p.portalNumber === want.number &&
      sameTown(p.muni, town) &&
      (!postcode || !p.postalCode || p.postalCode === postcode) &&
      other.core === street.core &&
      (!other.via || !street.via || other.via === street.via)
    );
  });
  return hits[0] ?? null;
}
