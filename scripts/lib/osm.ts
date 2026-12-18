/**
 * Utilidades compartidas por los scripts de importación desde OpenStreetMap.
 * Se ejecutan en Node (local o GitHub Actions), NUNCA en el Worker.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { Agent, fetch } from 'undici';

export const ATTRIBUTION = '© OpenStreetMap contributors';

export interface OsmElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

/**
 * Servidores Overpass. OVERPASS_URL (si existe) va primero. Fuera kumi.systems y
 * private.coffee: del 12 al 14/12/2026 respondían «open64: 2 No such file or directory
 * /opt/osm/db//osm3s_osm_base» (BD rota). Para volver a probar uno, OVERPASS_URL=<url>.
 * Una respuesta con un «remark» de error nunca se da por buena ni se guarda en caché.
 */
const OVERPASS_MIRRORS = [
  process.env['OVERPASS_URL'],
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
].filter((u, i, all): u is string => Boolean(u) && all.indexOf(u) === i);
/** Vueltas completas por todos los servidores antes de rendirse. */
const ROUNDS = 3;
/** Plazo máximo de las conexiones del agente; cada petición lleva el suyo (requestTimeoutMs). */
const REQUEST_TIMEOUT_MS = 6 * 60_000;
/**
 * Plazo de una petición: el [timeout:N] de la propia consulta más un margen para la cola
 * y la descarga. Un bloque con [timeout:60] se abandona a los 2 min, no a los 6.
 */
export function requestTimeoutMs(query: string): number {
  const seconds = Number(/\[timeout:(\d+)\]/.exec(query)?.[1] ?? 0);
  return seconds > 0 ? Math.min((seconds + 60) * 1000, REQUEST_TIMEOUT_MS) : REQUEST_TIMEOUT_MS;
}
/** Pausa de cortesía entre consultas seguidas (evita el HTTP 429 de Overpass). */
export const COURTESY_PAUSE_MS = 4_000;
/**
 * fetch de undici con plazos propios: el de Node corta la conexión a los 10 s y espera
 * las cabeceras 300 s como mucho, y Overpass, saturado, puede tardar más en ambas cosas.
 * Sólo IPv4: en Windows, overpass-api.de fallaba al instante («fetch failed ()») al
 * intentar primero la dirección IPv6.
 */
const overpassAgent = new Agent({
  connect: { family: 4, timeout: 10_000 },
  headersTimeout: REQUEST_TIMEOUT_MS,
  bodyTimeout: REQUEST_TIMEOUT_MS,
});

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Errores transitorios en los que tiene sentido reintentar o cambiar de servidor. */
const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);

/** Servidor que respondió la última vez: el siguiente bloque empieza por él. */
let preferred = 0;
/** Servidores descartados en esta ejecución (respuesta no reintentable). */
const dead = new Set<string>();

/**
 * Descarga de Overpass. Si un servidor falla se pasa al siguiente en el acto (sin
 * esperar); tras una vuelta completa sin éxito, espera (backoff exponencial con jitter,
 * o lo que diga Retry-After en un 429) y da otra vuelta, hasta ROUNDS vueltas.
 */
export async function fetchOverpass(query: string, opts: { rounds?: number } = {}): Promise<OsmElement[]> {
  const rounds = Math.max(1, opts.rounds ?? ROUNDS);
  const errors: string[] = [];
  const timeoutMs = requestTimeoutMs(query);
  for (let round = 1; round <= rounds; round++) {
    let retryAfterMs = 0;
    for (let k = 0; k < OVERPASS_MIRRORS.length; k++) {
      const index = (preferred + k) % OVERPASS_MIRRORS.length;
      const mirror = OVERPASS_MIRRORS[index] as string;
      if (dead.has(mirror)) continue;
      const host = new URL(mirror).host;
      console.log(`Consultando Overpass en ${host} (vuelta ${round}/${rounds})…`);
      try {
        const res = await fetch(mirror, {
          method: 'POST',
          body: new URLSearchParams({ data: query }),
          headers: { 'User-Agent': 'NipoMapa-importer/0.2 (+https://nipomapa.es)' },
          signal: AbortSignal.timeout(timeoutMs),
          dispatcher: overpassAgent,
        });
        const text = await res.text();
        if (res.ok) {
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
          if (body.remark && /error|timed out|out of memory/i.test(body.remark)) throw new Error(`respuesta incompleta: ${body.remark}`);
          if (!Array.isArray(body.elements)) throw new Error('respuesta sin "elements"');
          preferred = index;
          return body.elements;
        }
        if (res.status === 400) throw new QueryError(`consulta no válida: ${overpassError(text)}`);
        const msg = `${host}: HTTP ${res.status}`;
        errors.push(msg);
        if (!RETRYABLE_STATUS.has(res.status)) {
          dead.add(mirror);
          console.warn(`${msg} (no reintentable; descarto este servidor)`);
          continue;
        }
        const retryAfter = Number(res.headers.get('Retry-After'));
        if (Number.isFinite(retryAfter) && retryAfter > 0) retryAfterMs = Math.max(retryAfterMs, retryAfter * 1000);
        console.warn(`${msg}; pruebo el siguiente servidor`);
      } catch (err) {
        if (err instanceof QueryError) throw err; // reintentar no arregla una consulta mal escrita
        const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : '';
        const msg = `${host}: ${err instanceof Error ? err.message : String(err)}${cause}`;
        errors.push(msg);
        console.warn(`${msg}; pruebo el siguiente servidor`);
      }
    }
    if (round < rounds) {
      const wait = Math.max(retryAfterMs, backoff(round));
      console.warn(`Ningún servidor respondió; nueva vuelta en ${Math.round(wait / 1000)} s`);
      await sleep(wait);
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

/** 20 s, 40 s, 80 s… (máx. 2 min) con ±20 % de jitter. */
function backoff(attempt: number): number {
  const base = Math.min(20_000 * 2 ** (attempt - 1), 120_000);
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
