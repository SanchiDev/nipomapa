/**
 * Utilidades compartidas por los scripts de importación desde OpenStreetMap.
 * Se ejecutan en Node (local o GitHub Actions), NUNCA en el Worker.
 */
import type { SupabaseClient } from '@supabase/supabase-js';

export const ATTRIBUTION = '© OpenStreetMap contributors';

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/** Servidores Overpass, en orden de preferencia. OVERPASS_URL (si existe) va primero. */
const OVERPASS_MIRRORS = [
  process.env['OVERPASS_URL'],
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
].filter((u, i, all): u is string => Boolean(u) && all.indexOf(u) === i);
const ATTEMPTS_PER_MIRROR = 3;
const REQUEST_TIMEOUT_MS = 6 * 60_000; // la consulta de toda España tarda varios minutos

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Errores transitorios en los que tiene sentido reintentar o cambiar de servidor. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/**
 * Descarga de Overpass con reintentos (backoff exponencial con jitter) y
 * conmutación a servidores espejo. Respeta Retry-After en los 429.
 */
export async function fetchOverpass(query: string): Promise<OsmElement[]> {
  const errors: string[] = [];
  for (const mirror of OVERPASS_MIRRORS) {
    for (let attempt = 1; attempt <= ATTEMPTS_PER_MIRROR; attempt++) {
      const host = new URL(mirror).host;
      console.log(`Consultando Overpass en ${host} (intento ${attempt}/${ATTEMPTS_PER_MIRROR})…`);
      try {
        const res = await fetch(mirror, {
          method: 'POST',
          body: new URLSearchParams({ data: query }),
          headers: { 'User-Agent': 'NipoMapa-importer/0.2 (+https://nipomapa.es)' },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (res.ok) {
          const text = await res.text();
          let body: { elements?: OsmElement[]; remark?: string };
          try {
            body = JSON.parse(text) as typeof body;
          } catch {
            // Overpass devuelve sus errores como página XML/HTML aunque se pida JSON.
            const detail = overpassError(text);
            if (/static error|parse error/i.test(detail)) throw new QueryError(`consulta no válida: ${detail}`);
            throw new Error(`respuesta no JSON: ${detail}`);
          }
          // Overpass puede responder 200 con un "remark" de timeout y datos incompletos.
          if (body.remark && /timed out|out of memory/i.test(body.remark)) throw new Error(`respuesta incompleta: ${body.remark}`);
          if (!Array.isArray(body.elements)) throw new Error('respuesta sin "elements"');
          return body.elements;
        }
        const msg = `${host}: HTTP ${res.status}`;
        errors.push(msg);
        if (!RETRYABLE_STATUS.has(res.status)) {
          console.warn(`${msg} (no reintentable, paso al siguiente servidor)`);
          break;
        }
        const retryAfter = Number(res.headers.get('Retry-After'));
        const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoff(attempt);
        console.warn(`${msg}; reintento en ${Math.round(wait / 1000)} s`);
        if (attempt < ATTEMPTS_PER_MIRROR) await sleep(wait);
      } catch (err) {
        if (err instanceof QueryError) throw err; // reintentar no arregla una consulta mal escrita
        const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : '';
        const msg = `${host}: ${err instanceof Error ? err.message : String(err)}${cause}`;
        errors.push(msg);
        console.warn(`${msg}; reintento en ${Math.round(backoff(attempt) / 1000)} s`);
        if (attempt < ATTEMPTS_PER_MIRROR) await sleep(backoff(attempt));
      }
    }
  }
  throw new Error(`Overpass falló en todos los servidores:\n  ${errors.join('\n  ')}`);
}

class QueryError extends Error {}

/** Texto del error de una página de error de Overpass (sin etiquetas, recortado). */
function overpassError(page: string): string {
  const text = page.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const at = text.search(/error|remark/i);
  return (at >= 0 ? text.slice(at) : text).slice(0, 300);
}

/** 10 s, 20 s, 40 s… (máx. 2 min) con ±20 % de jitter. */
function backoff(attempt: number): number {
  const base = Math.min(10_000 * 2 ** (attempt - 1), 120_000);
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

/** Nombre comparable: sin tildes, minúsculas, sin signos. */
export const normName = (s: string): string => slugify(s).replace(/-/g, ' ');

/** Lugar publicado cercano con el mismo nombre (o uno contenido en el otro). */
export async function findDuplicate(db: SupabaseClient, name: string, lon: number, lat: number): Promise<string | null> {
  const { data } = await db.rpc('places_nearby', { p_lng: lon, p_lat: lat, p_radius_m: 60, p_limit: 5 });
  const target = normName(name);
  if (!target) return null;
  for (const row of (data ?? []) as { id: string; name: string }[]) {
    const other = normName(row.name);
    if (other && (other === target || other.includes(target) || target.includes(other))) return row.id;
  }
  return null;
}

export function slugify(input: string): string {
  return input.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 100);
}

export function fieldsFrom(tags: Record<string, string>, lon: number, lat: number) {
  const postcode = tags['addr:postcode'];
  const qid = tags['wikidata'];
  const website = tags['website'] ?? tags['contact:website'];
  return {
    name: tags['name'] ?? null,
    name_ja: tags['name:ja'] ?? null,
    location: `SRID=4326;POINT(${lon} ${lat})`,
    address_street: [tags['addr:street'], tags['addr:housenumber']].filter(Boolean).join(' ') || null,
    address_postcode: postcode && /^[0-5][0-9]{4}$/.test(postcode) ? postcode : null,
    phone: tags['phone'] ?? tags['contact:phone'] ?? null,
    website: website && /^https?:\/\//i.test(website) ? website : null,
    opening_hours: tags['opening_hours'] ?? null,
    wikidata_qid: qid && /^Q[0-9]+$/.test(qid) ? qid : null,
  };
}
