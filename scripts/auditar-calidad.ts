/**
 * Auditoría de calidad de los lugares publicados sin verificar. Se ejecuta en el PC de
 * Álvaro (Overpass falla desde GitHub Actions), NUNCA en el Worker.
 *
 *   npm run auditar:calidad -- --dry-run      # consulta todo y enseña el reparto; no escribe nada
 *   npm run auditar:calidad                   # completa datos y guarda la clasificación
 *   npm run auditar:calidad -- --solo-osm     # sin comprobar webs (usa las ya guardadas)
 *   npm run auditar:calidad -- --solo-webs    # sólo la comprobación de webs
 *   --limite=N (primeros N, para probar) · --json=<ruta> (informe completo)
 *   --no-cache (ignora .cache-osm/calidad-*.json, las respuestas de Overpass de las últimas 24 h)
 *   --casos="Calonge Còmics,Talarn" (dónde cae cada uno; por defecto los casos conocidos)
 *
 * NUNCA cierra ni archiva nada: sólo completa campos vacíos y clasifica. Decide una
 * persona en /admin (Verificar / Archivar).
 *
 * 1. Webs (publicados sin verificar con website): el dominio no resuelve (ENOTFOUND) o da
 *    404/410 → se repite al final (≥ 60 s después); si vuelve a fallar, «web caída».
 * 2. Cola de revisión = posibles fantasmas (ghostFilter) + webs caídas. Para cada uno se
 *    vuelve a pedir a Overpass su elemento OSM con metadatos (out meta):
 *    - completa campos vacíos con etiquetas alternativas o con la dirección del edificio
 *      o centro comercial que lo contiene; si con eso deja de ser fantasma, sale solo;
 *    - señales: versión y fecha del último cambio, comercios a 75 y 150 m, cadena conocida
 *      (brand=* o Name Suggestion Index), etiqueta específica (shop=comics…);
 *    - si el elemento ya no existe, busca a 60 m otro con nombre equivalente (nodo
 *      sustituido por el edificio, por ejemplo): sólo si no lo hay cuenta como borrado.
 *    Con eso, classify() (scripts/lib/quality.ts) lo pone en «cierre-probable», «revisar»
 *    o «respaldado», con las pruebas que se ven en /admin.
 *
 * Necesita las migraciones 20261217210000_calidad_lugares.sql y
 * 20261217220000_calidad_clasificacion.sql (tabla place_quality) para escribir; en
 * --dry-run no. Credenciales: SUPABASE_URL (o PUBLIC_SUPABASE_URL) y
 * SUPABASE_SERVICE_ROLE_KEY, del entorno o de .env / .dev.vars.
 */
import { lookup } from 'node:dns/promises';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Agent, fetch } from 'undici';
import { COURTESY_PAUSE_MS, fetchOverpass, type OsmElement } from './lib/osm.ts';
import { closureReason } from './lib/osm-rules.ts';
import { distanceM, sameName } from './lib/dedupe.ts';
import {
  COMMERCE,
  chainOf,
  classify,
  describeWeb,
  enrichmentPatch,
  explicitTagOf,
  ignoredPlatform,
  isDeadWeb,
  pickEnclosing,
  rootOf,
  type Classification,
  type PlaceFields,
  type ReviewGroup,
  type WebCheck,
} from './lib/quality.ts';
import { ghostFilter, nameWords, SMALL_MUNICIPALITY_MAX } from '../src/lib/admin-quality.ts';
import { lngLat } from '../src/lib/geo.ts';

const DRY_RUN = process.argv.includes('--dry-run');
const ONLY_OSM = process.argv.includes('--solo-osm');
const ONLY_WEB = process.argv.includes('--solo-webs');
const LIMIT = Number(process.argv.find((a) => a.startsWith('--limite='))?.slice('--limite='.length)) || Infinity;
const JSON_OUT = process.argv.find((a) => a.startsWith('--json='))?.slice('--json='.length);
const CASES = (process.argv.find((a) => a.startsWith('--casos='))?.slice('--casos='.length) ?? 'Calonge Còmics,Talarn,La Guarida del Otaku')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const PAGE = 1000;
/**
 * Elementos por consulta a Overpass. Con 40 por consulta, is_in y around daban 502/504
 * en overpass-api.de y maps.mail.ru (17/12/2026): lotes pequeños y pausas más largas.
 */
const OSM_CHUNK = 100;
const FOREACH_CHUNK = 10;
/** Pausa entre consultas con foreach (más pesadas que las de metadatos). */
const FOREACH_PAUSE_MS = 8_000;
/** Sitios por consulta de «comercios alrededor» (una consulta sobre el conjunto, sin foreach). */
const COMMERCE_CHUNK = 100;
/**
 * Caché de respuestas de Overpass en .cache-osm/calidad-<hash>.json, válida 3 días: si un
 * lote falla, al relanzar sólo se piden los que faltan. --no-cache la ignora. La clave es
 * el texto de la consulta: cambiar una consulta o su lote invalida sólo esa fase.
 */
const USE_CACHE = !process.argv.includes('--no-cache');
const CACHE_DIR = '.cache-osm';
const CACHE_MS = 3 * 24 * 3600 * 1000;
/** Webs comprobadas a la vez, plazo de cada una y espera mínima antes de repetir. */
const WEB_CONCURRENCY = 8;
const WEB_TIMEOUT_MS = 15_000;
const WEB_RECHECK_GAP_MS = 60_000;
/** Radio para buscar el sustituto de un elemento OSM borrado. */
const REPLACED_RADIUS_M = 60;

const GASTRONOMY_ROOT = 'gastronomia';
const CHAINS: ReadonlySet<string> = new Set(
  (JSON.parse(readFileSync(new URL('./data/cadenas-nsi.json', import.meta.url), 'utf8')) as { nombres: string[] }).nombres,
);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Overpass con caché por consulta. Devuelve null si falla (el lote queda sin datos). */
let overpassFailures = 0;
let overpassCalls = 0;
async function overpassCached(query: string, pauseMs: number, rounds?: number): Promise<OsmElement[] | null> {
  overpassCalls++;
  const file = join(CACHE_DIR, `calidad-${createHash('sha1').update(query).digest('hex').slice(0, 16)}.json`);
  if (USE_CACHE) {
    try {
      if (Date.now() - statSync(file).mtimeMs < CACHE_MS) return JSON.parse(readFileSync(file, 'utf8')) as OsmElement[];
    } catch {
      // sin caché
    }
  }
  try {
    const elements = await fetchOverpass(query, rounds ? { rounds } : {});
    mkdirSync(CACHE_DIR, { recursive: true });
    writeFileSync(file, JSON.stringify(elements));
    await sleep(pauseMs);
    return elements;
  } catch (err) {
    overpassFailures++;
    console.warn(`  Lote sin datos (${errMsg(err).split('\n')[0]}); se sigue con el resto`);
    await sleep(pauseMs);
    return null;
  }
}

/** Borra cachés de más de un día. */
function pruneCache(): void {
  try {
    for (const f of readdirSync(CACHE_DIR)) {
      if (f.startsWith('calidad-') && Date.now() - statSync(join(CACHE_DIR, f)).mtimeMs > CACHE_MS) rmSync(join(CACHE_DIR, f), { force: true });
    }
  } catch {
    // no hay carpeta
  }
}
const errMsg = (err: unknown): string => (err instanceof Error ? err.message : String(err));

async function selectAll<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

interface QualityRow {
  place_id: string;
  web_url: string | null;
  web_status: string | null;
  web_detail: string | null;
  web_dead_since: string | null;
  osm_missing_since: string | null;
}

interface Classified {
  id: string;
  name: string;
  osm: string | null;
  municipality: string | null;
  group: ReviewGroup;
  score: number;
  evidence: string[];
}

interface Report {
  dry_run: boolean;
  web: { checked: number; dead: { id: string; name: string; url: string; detail: string }[]; recovered: number; unknown: Record<string, number> };
  queue: {
    ghosts: number;
    web_dead: number;
    without_osm: number;
    enriched: { id: string; name: string; osm: string; fields: string[]; from_enclosing: boolean; still_ghost: boolean }[];
    replaced: { id: string; name: string; osm: string; by: string }[];
    groups: Record<ReviewGroup | 'completado', number>;
    items: Classified[];
    errors: string[];
  };
}

// ---------------------------------------------------------------------------------------
// 1. Webs
// ---------------------------------------------------------------------------------------

const webAgent = new Agent({ connect: { timeout: 10_000, autoSelectFamily: true }, headersTimeout: WEB_TIMEOUT_MS, bodyTimeout: WEB_TIMEOUT_MS });
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; NipoMapa-auditoria/1.0; +https://nipomapa.es)',
  Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'es-ES,es;q=0.9',
};

const errCode = (err: unknown): string => {
  const e = err as { code?: unknown; name?: string; cause?: { code?: unknown; name?: string } };
  // AbortSignal.timeout lanza un DOMException «TimeoutError» con code numérico (23).
  if (e?.name === 'TimeoutError' || e?.cause?.name === 'TimeoutError') return 'TIMEOUT';
  for (const c of [e?.cause?.code, e?.code]) if (typeof c === 'string') return c;
  return e?.cause?.name ?? e?.name ?? 'error';
};

async function get(url: string): Promise<WebCheck> {
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'follow', headers: BROWSER_HEADERS, signal: AbortSignal.timeout(WEB_TIMEOUT_MS), dispatcher: webAgent });
    await res.body?.cancel().catch(() => undefined);
    return res.status < 400 ? { kind: 'ok', status: res.status } : { kind: 'http', status: res.status };
  } catch (err) {
    // Una redirección a un dominio que ya no existe también es «no resuelve».
    const code = errCode(err);
    return code === 'ENOTFOUND' ? { kind: 'dns', code } : { kind: 'network', code };
  }
}

/**
 * GET (muchas webs responden mal a HEAD), siguiendo redirecciones, sin leer el cuerpo.
 * Si una página interior da 404/410, se prueba la raíz del dominio: si responde, la web
 * sigue viva (las cadenas cambian las URLs de sus locales) y no cuenta como caída.
 */
async function checkWeb(url: string): Promise<WebCheck> {
  const ignored = ignoredPlatform(url);
  if (ignored) return { kind: 'ignored', reason: ignored };
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return { kind: 'network', code: 'URL no válida' };
  }
  try {
    await lookup(host);
  } catch (err) {
    return { kind: 'dns', code: errCode(err) };
  }
  const page = await get(url);
  const root = rootOf(url);
  if (page.kind === 'http' && (page.status === 404 || page.status === 410) && root) {
    const r = await get(root);
    if (r.kind === 'ok' || (r.kind === 'http' && r.status !== 404 && r.status !== 410)) return { kind: 'moved', status: page.status };
  }
  return page;
}

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) await fn(items[next++] as T);
    }),
  );
}

/** Comprueba las webs y devuelve las caídas (id → detalle). */
async function auditWebs(db: SupabaseClient, quality: Map<string, QualityRow>, report: Report): Promise<Map<string, string>> {
  type WebRow = { id: string; name: string; website: string };
  const rows = (
    await selectAll<WebRow>((a, b) => db.from('places').select('id,name,website').eq('status', 'published').eq('is_verified', false).not('website', 'is', null).order('id').range(a, b))
  ).slice(0, LIMIT);
  console.log(`\nWebs a comprobar: ${rows.length}`);
  const first = new Map<string, { check: WebCheck; at: number }>();
  let done = 0;
  await pool(rows, WEB_CONCURRENCY, async (r) => {
    first.set(r.id, { check: await checkWeb(r.website), at: Date.now() });
    if (++done % 50 === 0) console.log(`  ${done}/${rows.length}`);
  });

  // Segunda comprobación de las que parecen caídas, separada al menos WEB_RECHECK_GAP_MS.
  const suspects = rows.filter((r) => isDeadWeb((first.get(r.id) as { check: WebCheck }).check));
  if (suspects.length) {
    const wait = Math.max(0, Math.max(...suspects.map((r) => (first.get(r.id) as { at: number }).at)) + WEB_RECHECK_GAP_MS - Date.now());
    console.log(`${suspects.length} parecen caídas; las repito en ${Math.round(wait / 1000)} s`);
    await sleep(wait);
  }
  const second = new Map<string, WebCheck>();
  await pool(suspects, WEB_CONCURRENCY, async (r) => {
    second.set(r.id, await checkWeb(r.website));
  });

  const dead = new Map<string, string>();
  const now = new Date().toISOString();
  report.web.checked = rows.length;
  for (const r of rows) {
    const a = (first.get(r.id) as { check: WebCheck }).check;
    const b = second.get(r.id);
    const isDead = isDeadWeb(a) && b !== undefined && isDeadWeb(b);
    const result = b ?? a;
    const status = isDead ? 'dead' : result.kind === 'ok' || result.kind === 'moved' ? 'ok' : 'unknown';
    if (isDead) {
      dead.set(r.id, describeWeb(result));
      report.web.dead.push({ id: r.id, name: r.name, url: r.website, detail: describeWeb(result) });
    } else if (status === 'unknown') {
      report.web.unknown[describeWeb(result)] = (report.web.unknown[describeWeb(result)] ?? 0) + 1;
    }
    const q = quality.get(r.id);
    if (!isDead && q?.web_status === 'dead' && q.web_url === r.website) report.web.recovered++;
    if (!DRY_RUN) {
      await upsertQuality(db, {
        place_id: r.id,
        web_url: r.website,
        web_status: status,
        web_detail: describeWeb(result),
        web_checked_at: now,
        web_dead_since: isDead ? (q?.web_status === 'dead' && q.web_url === r.website ? q.web_dead_since : now) : null,
      });
    }
  }
  return dead;
}

// ---------------------------------------------------------------------------------------
// 2. Overpass
// ---------------------------------------------------------------------------------------

const idsQl = (type: string, ids: number[]): string => (ids.length ? `${type}(id:${ids.join(',')});` : '');
const splitIds = (externalIds: string[]) => {
  const by = (t: string) => externalIds.filter((x) => x.startsWith(`${t}/`)).map((x) => Number(x.split('/')[1]));
  return `(\n  ${idsQl('node', by('node'))}\n  ${idsQl('way', by('way'))}\n  ${idsQl('rel', by('relation'))}\n)`;
};

interface OsmMeta {
  tags: Record<string, string>;
  version: number | null;
  editedAt: Date | null;
}

/**
 * Etiquetas y metadatos actuales (out meta). queried: los que se consultaron con éxito.
 * Sólo un elemento consultado que no vuelve puede darse por borrado: si su lote falló,
 * no se sabe nada de él.
 */
async function fetchMeta(externalIds: string[]): Promise<{ meta: Map<string, OsmMeta>; queried: Set<string> }> {
  const meta = new Map<string, OsmMeta>();
  const queried = new Set<string>();
  for (let i = 0; i < externalIds.length; i += OSM_CHUNK) {
    const chunk = externalIds.slice(i, i + OSM_CHUNK);
    console.log(`OSM: metadatos ${i + 1}–${i + chunk.length} de ${externalIds.length}`);
    const elements = (await overpassCached(`[out:json][timeout:60];\n${splitIds(chunk)};\nout meta;\n`, COURTESY_PAUSE_MS)) as
      | (OsmElement & { version?: number; timestamp?: string })[]
      | null;
    if (!elements) continue;
    for (const x of chunk) queried.add(x);
    for (const el of elements) {
      meta.set(`${el.type}/${el.id}`, { tags: el.tags ?? {}, version: el.version ?? null, editedAt: el.timestamp ? new Date(el.timestamp) : null });
    }
  }
  return { meta, queried };
}

/**
 * Consulta con foreach: para cada elemento, «.p out ids;» seguido de lo que produzca body.
 * Devuelve, por elemento, la lista de lo que vino detrás (hasta el siguiente elemento).
 * Los elementos de entrada se distinguen porque son los únicos sin etiquetas.
 */
async function foreachQuery(label: string, externalIds: string[], body: string): Promise<Map<string, OsmElement[]>> {
  const out = new Map<string, OsmElement[]>();
  for (let i = 0; i < externalIds.length; i += FOREACH_CHUNK) {
    const chunk = externalIds.slice(i, i + FOREACH_CHUNK);
    console.log(`OSM: ${label} ${i + 1}–${i + chunk.length} de ${externalIds.length}`);
    const elements = await overpassCached(`[out:json][timeout:60];\n${splitIds(chunk)};\nforeach->.p(\n  .p out ids;\n${body}\n);\n`, FOREACH_PAUSE_MS);
    if (!elements) continue; // sin datos para este lote: sus señales quedan «sin saber»
    const wanted = new Set(chunk);
    let current: string | null = null;
    for (const el of elements) {
      const key = `${el.type}/${el.id}`;
      if (!el.tags && wanted.has(key)) {
        current = key;
        out.set(current, []);
      } else if (current !== null) {
        out.get(current)?.push(el);
      }
    }
  }
  return out;
}

/** Edificios, centros comerciales o locales con dirección que contienen cada nodo (is_in). */
const ENCLOSING_BODY = `  .p is_in->.a;
  (way(pivot.a)["addr:street"]; rel(pivot.a)["addr:street"]; way(pivot.a)["addr:place"];)->.e;
  .e out tags;`;

/**
 * Comercios y locales a 75 y 150 m de cada sitio. Una sola consulta por cada
 * COMMERCE_CHUNK sitios: around sobre el CONJUNTO (no un foreach por sitio, que con lotes
 * de 10 tardaba más de una hora el 17/12) y sólo coordenadas (out skel center). Las
 * distancias se calculan aquí. Un regex sobre amenity vale porque el primer filtro es el
 * radio, no el índice global de etiquetas.
 * Devuelve sólo los sitios de lotes que respondieron: el resto queda «sin saber».
 */
async function fetchCommerce(points: { osmId: string; lon: number; lat: number }[]): Promise<Map<string, [number, number]>> {
  const out = new Map<string, [number, number]>();
  const filters = Object.entries(COMMERCE).map(([k, v]) => (v === true ? `["${k}"]` : `["${k}"~"^(${v.join('|')})$"]`));
  for (let i = 0; i < points.length; i += COMMERCE_CHUNK) {
    const chunk = points.slice(i, i + COMMERCE_CHUNK);
    console.log(`OSM: comercios alrededor ${i + 1}–${i + chunk.length} de ${points.length}`);
    const query = `[out:json][timeout:90];\n${splitIds(chunk.map((p) => p.osmId))}->.p;\n(\n  ${filters.map((f) => `nwr(around.p:150)${f};`).join('\n  ')}\n);\nout skel center qt;\n`;
    // Dos vueltas por los espejos como mucho: si falla, se relanza y la caché hace el resto.
    const elements = await overpassCached(query, COURTESY_PAUSE_MS, 2);
    if (!elements) continue;
    const found = elements.flatMap((el) => {
      const lat = el.lat ?? el.center?.lat;
      const lon = el.lon ?? el.center?.lon;
      return lat === undefined || lon === undefined ? [] : [{ key: `${el.type}/${el.id}`, lon, lat }];
    });
    for (const p of chunk) {
      let c75 = 0;
      let c150 = 0;
      for (const f of found) {
        if (f.key === p.osmId) continue; // él mismo no cuenta
        const d = distanceM(p.lon, p.lat, f.lon, f.lat);
        if (d <= 150) c150++;
        if (d <= 75) c75++;
      }
      out.set(p.osmId, [c75, c150]);
    }
  }
  return out;
}

/**
 * ¿Hay a 60 m otro elemento con nombre equivalente? (el borrado fue sustituido).
 * checked: los que se pudieron comprobar; sin comprobar, no se dan por borrados.
 */
async function findReplacements(missing: { id: string; name: string; lon: number; lat: number }[]): Promise<{ replaced: Map<string, string>; checked: Set<string> }> {
  const out = new Map<string, string>();
  const checked = new Set<string>();
  for (let i = 0; i < missing.length; i += FOREACH_CHUNK) {
    const chunk = missing.slice(i, i + FOREACH_CHUNK);
    console.log(`OSM: sustitutos de elementos borrados ${i + 1}–${i + chunk.length} de ${missing.length}`);
    const body = chunk.map((m, k) => `make marca n="${k}"; out;\nnwr(around:${REPLACED_RADIUS_M},${m.lat},${m.lon})["name"];\nout tags;`).join('\n');
    const elements = await overpassCached(`[out:json][timeout:60];\n${body}\n`, FOREACH_PAUSE_MS);
    if (!elements) continue;
    for (const m of chunk) checked.add(m.id);
    let current: number | null = null;
    for (const el of elements) {
      if ((el.type as string) === 'marca') {
        current = Number(el.tags?.['n']);
        continue;
      }
      const m = current !== null ? chunk[current] : undefined;
      const other = el.tags?.['name'];
      if (m && !out.has(m.id) && other && sameName(m.name, other)) out.set(m.id, `${el.type}/${el.id}`);
    }
  }
  return { replaced: out, checked };
}

// ---------------------------------------------------------------------------------------
// 3. Cola de revisión
// ---------------------------------------------------------------------------------------

type QueueRow = PlaceFields & {
  id: string;
  name: string;
  location: string;
  primary_category_id: number;
  municipality_id: number | null;
  municipality: { name: string } | null;
  place_sources: { source: string; external_id: string }[];
};
const QUEUE_COLS =
  'id,name,location,primary_category_id,municipality_id,municipality:regions(name),address_street,address_postcode,phone,website,email,social,opening_hours,wikidata_qid,locked_fields,place_sources(source,external_id)';

const osmOf = (r: QueueRow): string[] =>
  r.place_sources.filter((s) => s.source === 'osm' && /^(node|way|relation)\/\d+$/.test(s.external_id)).map((s) => s.external_id);

/** ¿Sigue siendo fantasma tras completar? (mismo criterio que ghostFilter). */
const stillGhost = (r: QueueRow, patch: Partial<PlaceFields>): boolean => {
  const v = { ...r, ...patch };
  return !v.website && !v.phone && !v.email && !v.opening_hours && !v.address_street && !v.wikidata_qid && Object.keys(v.social ?? {}).length === 0;
};

async function auditQueue(db: SupabaseClient, deadWebs: Map<string, string>, report: Report): Promise<void> {
  // Categorías: rama de cada subcategoría.
  const cats = await selectAll<{ id: number; slug: string; parent_id: number | null }>((a, b) => db.from('categories').select('id,slug,parent_id').order('id').range(a, b));
  const catById = new Map(cats.map((c) => [c.id, c]));
  const rootOf = (id: number): string | null => {
    let c = catById.get(id);
    while (c && c.parent_id !== null) c = catById.get(c.parent_id);
    return c?.slug ?? null;
  };
  // Sitios publicados por municipio («municipio pequeño»).
  const perMunicipality = new Map<number, number>();
  const published = await selectAll<{ municipality_id: number | null }>((a, b) =>
    db.from('places').select('municipality_id').eq('status', 'published').not('municipality_id', 'is', null).order('id').range(a, b),
  );
  for (const p of published) if (p.municipality_id !== null) perMunicipality.set(p.municipality_id, (perMunicipality.get(p.municipality_id) ?? 0) + 1);

  const ghosts = (await selectAll<QueueRow>((a, b) => ghostFilter(db.from('places').select(QUEUE_COLS)).order('id').range(a, b).overrideTypes<QueueRow[], { merge: false }>())).slice(0, LIMIT);
  const ghostIds = new Set(ghosts.map((g) => g.id));
  const deadIds = [...deadWebs.keys()].filter((id) => !ghostIds.has(id));
  const webDeadRows: QueueRow[] = [];
  for (let i = 0; i < deadIds.length; i += 100) {
    const { data, error } = await db.from('places').select(QUEUE_COLS).in('id', deadIds.slice(i, i + 100)).eq('status', 'published').eq('is_verified', false);
    if (error) throw new Error(error.message);
    webDeadRows.push(...((data ?? []) as unknown as QueueRow[]));
  }
  const queue = [...ghosts, ...webDeadRows];
  report.queue.ghosts = ghosts.length;
  report.queue.web_dead = webDeadRows.length;
  console.log(`\nCola: ${ghosts.length} posibles fantasmas + ${webDeadRows.length} con la web caída`);

  const allIds = [...new Set(queue.flatMap(osmOf))];
  const { meta, queried } = await fetchMeta(allIds);
  const present = allIds.filter((x) => meta.has(x));

  // Dirección del edificio contenedor, sólo para nodos sin calle propia.
  const needAddress = queue
    .filter((g) => g.address_street === null && !(g.locked_fields ?? []).includes('address_street'))
    .flatMap(osmOf)
    .filter((x) => x.startsWith('node/') && meta.has(x) && !meta.get(x)?.tags['addr:street'] && !meta.get(x)?.tags['addr:place']);
  const enclosing = await foreachQuery('edificios contenedores', [...new Set(needAddress)], ENCLOSING_BODY);
  // Coordenadas: las del lugar en NipoMapa (las mismas que las de OSM al importarlo).
  const locOf = new Map(queue.flatMap((r) => osmOf(r).map((x) => [x, lngLat(r.location)] as const)));
  const commerce = await fetchCommerce(
    present.flatMap((osmId) => {
      const ll = locOf.get(osmId);
      return ll ? [{ osmId, lon: ll[0], lat: ll[1] }] : [];
    }),
  );

  // Elementos borrados: ¿hay un sustituto con el mismo nombre al lado?
  const missing = queue
    .filter((r) => osmOf(r).length > 0 && osmOf(r).every((x) => queried.has(x) && !meta.has(x)))
    .flatMap((r) => {
      const ll = lngLat(r.location);
      return ll ? [{ id: r.id, name: r.name, lon: ll[0], lat: ll[1] }] : [];
    });
  const { replaced, checked } = await findReplacements(missing);

  const now = new Date();
  for (const r of queue) {
    const ids = osmOf(r);
    const osmId = ids.find((x) => meta.has(x)) ?? null;
    const m = osmId ? (meta.get(osmId) ?? null) : null;
    const isGhost = ghostIds.has(r.id);
    if (ids.length === 0) report.queue.without_osm++;

    // Completar campos vacíos (sólo fantasmas: los de web caída ya tienen datos).
    if (isGhost && m && osmId) {
      const enc = pickEnclosing((enclosing.get(osmId) ?? []).flatMap((e) => (e.tags ? [e.tags] : [])));
      const e = enrichmentPatch(r, m.tags, enc);
      if (e.fields.length > 0) {
        const still = stillGhost(r, e.patch);
        report.queue.enriched.push({ id: r.id, name: r.name, osm: osmId, fields: e.fields, from_enclosing: e.addressFromEnclosing, still_ghost: still });
        if (!DRY_RUN) {
          const { error } = await db.from('places').update(e.patch).eq('id', r.id);
          if (error) report.queue.errors.push(`completar ${r.name}: ${error.message}`);
          await db.from('place_sources').update({ raw: m.tags, last_seen_at: now.toISOString() }).eq('source', 'osm').eq('external_id', osmId);
          await upsertQuality(db, { place_id: r.id, osm_enriched_at: now.toISOString(), osm_enriched_fields: e.fields });
        }
        if (!still) {
          report.queue.groups.completado++;
          continue;
        }
      }
    }

    const replacedBy = !m ? replaced.get(r.id) : undefined;
    if (replacedBy) report.queue.replaced.push({ id: r.id, name: r.name, osm: ids[0] as string, by: replacedBy });
    // Borrado sólo si se consultó, no volvió y no hay sustituto comprobado. Si algún lote
    // falló, no se sabe: más vale revisar que dar por cerrado.
    const osmMissing = !m && checked.has(r.id) && !replacedBy;
    const counts = osmId ? (commerce.get(osmId) ?? null) : null;
    const total = (k: 0 | 1): number | null => (counts ? counts[k] : null);
    const munCount = r.municipality_id !== null ? (perMunicipality.get(r.municipality_id) ?? 0) : null;
    const closed = m ? closureReason(m.tags) : null;
    const c: Classification = classify(
      {
        osmMissing,
        closedReason: closed,
        webDead: deadWebs.has(r.id),
        webDetail: deadWebs.get(r.id) ?? null,
        version: m?.version ?? null,
        editedAt: m?.editedAt ?? null,
        commerce75: total(0),
        commerce150: total(1),
        chain: chainOf(r.name, m?.tags ?? {}, CHAINS),
        explicitTag: m ? explicitTagOf(m.tags) : null,
        smallMunicipality: munCount !== null && munCount <= SMALL_MUNICIPALITY_MAX,
        gastronomy: rootOf(r.primary_category_id) === GASTRONOMY_ROOT,
        oneWord: nameWords(r.name).length === 1,
      },
      now,
    );
    if (replacedBy) c.evidence.unshift(`Sustituido en OSM por ${replacedBy}`);
    report.queue.groups[c.group]++;
    report.queue.items.push({ id: r.id, name: r.name, osm: osmId ?? ids[0] ?? null, municipality: r.municipality?.name ?? null, ...c });
    if (!DRY_RUN) {
      await upsertQuality(db, {
        place_id: r.id,
        osm_checked_at: now.toISOString(),
        osm_missing_since: osmMissing ? now.toISOString() : null,
        osm_version: m?.version ?? null,
        osm_edited_at: m?.editedAt?.toISOString() ?? null,
        osm_closed_reason: closed,
        commerce_75m: total(0),
        commerce_150m: total(1),
        review_group: c.group,
        review_score: c.score,
        review_evidence: c.evidence,
        audited_at: now.toISOString(),
      });
    }
  }
}

// ---------------------------------------------------------------------------------------

async function upsertQuality(db: SupabaseClient, row: Record<string, unknown> & { place_id: string }): Promise<void> {
  const { error } = await db.from('place_quality').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'place_id' });
  if (error) throw new Error(`place_quality ${row.place_id}: ${error.message}`);
}

const GROUP_TITLES: Record<ReviewGroup, string> = {
  'cierre-probable': 'Cierre probable (arriba en /admin; revisar y archivar a mano)',
  revisar: 'Revisar con calma',
  respaldado: 'Respaldados (salen de la cola; lista aparte en /admin)',
};

const matchesCase = (name: string, c: string, municipality?: string | null): boolean =>
  sameName(name, c) || name.toLowerCase().includes(c.toLowerCase()) || (municipality ? sameName(municipality, c) : false);

function printReport(r: Report): void {
  if (!ONLY_OSM) {
    console.log(`\n## Webs\nComprobadas: ${r.web.checked} · caídas (dos veces): ${r.web.dead.length} · recuperadas: ${r.web.recovered}`);
    for (const x of r.web.dead.slice(0, 40)) console.log(`  ${x.name}  ${x.url}  (${x.detail})`);
    const unk = Object.entries(r.web.unknown).sort((a, b) => b[1] - a[1]);
    if (unk.length) console.log(`Dudosas (no se marcan): ${unk.map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  }
  if (ONLY_WEB) return;
  const q = r.queue;
  const g = q.groups;
  console.log(`\n## Reparto de la cola (${q.ghosts} posibles fantasmas + ${q.web_dead} webs caídas; ${q.without_osm} sin OSM enlazado)`);
  console.log(`  Completados con datos de OSM (dejan de ser fantasma): ${g.completado}`);
  console.log(`  Cierre probable:   ${g['cierre-probable']}`);
  console.log(`  Revisar con calma: ${g.revisar}`);
  console.log(`  Respaldados:       ${g.respaldado}`);
  console.log(`  → Cola en /admin:  ${g['cierre-probable'] + g.revisar}`);
  if (q.replaced.length) console.log(`  (${q.replaced.length} borrados en OSM tenían sustituto con el mismo nombre a < ${REPLACED_RADIUS_M} m: no cuentan como borrados)`);

  for (const grp of ['cierre-probable', 'revisar', 'respaldado'] as ReviewGroup[]) {
    const items = q.items.filter((i) => i.group === grp).sort((a, b) => b.score - a.score);
    console.log(`\n### ${GROUP_TITLES[grp]}: ${items.length}${items.length > 30 ? ' (primeros 30)' : ''}`);
    for (const i of items.slice(0, 30)) console.log(`  [${i.score}] ${i.name}${i.municipality ? ` (${i.municipality})` : ''}  ${i.osm ?? 'sin OSM'}\n        ${i.evidence.join(' · ')}`);
  }
  // Cuántos sitios tienen cada señal.
  const freq = new Map<string, number>();
  for (const i of q.items) {
    for (const e of i.evidence) {
      const k = e.replace(/\d+ comercios/, 'N comercios').replace(/ (en|desde) \d{4}/, ' $1 AAAA').replace(/: [^:]*$/, '');
      freq.set(k, (freq.get(k) ?? 0) + 1);
    }
  }
  console.log('\n### Frecuencia de cada señal');
  for (const [k, v] of [...freq].sort((a, b) => b[1] - a[1])) console.log(`  ${String(v).padStart(4)}  ${k}`);

  console.log('\n### Casos conocidos');
  for (const name of CASES) {
    const hits = q.items.filter((i) => matchesCase(i.name, name, i.municipality));
    const done = q.enriched.filter((i) => !i.still_ghost && matchesCase(i.name, name));
    if (hits.length === 0 && done.length === 0) console.log(`  ${name}: no está en la cola (ya verificado, archivado o con datos)`);
    for (const h of hits) console.log(`  ${name}: ${h.name}${h.municipality ? ` (${h.municipality})` : ''} → ${h.group} [${h.score}] · ${h.evidence.join(' · ')}`);
    for (const d of done) console.log(`  ${name}: completado con ${d.fields.join(', ')} (sale de la cola)`);
  }

  if (q.enriched.length) {
    console.log(`\n### Datos que ${r.dry_run ? 'se completarían' : 'se han completado'}: ${q.enriched.length}`);
    for (const x of q.enriched.slice(0, 40)) console.log(`  ${x.name}  ${x.osm}  → ${x.fields.join(', ')}${x.from_enclosing ? ' (dirección del edificio)' : ''}`);
  }
  for (const e of q.errors) console.warn(`  ⚠ ${e}`);
  if (overpassFailures > 0) {
    console.warn(
      `\n⚠ ${overpassFailures} de ${overpassCalls} consultas a Overpass fallaron: esos sitios quedan sin esas señales (nunca como borrados ni respaldados por ellas).` +
        `\n  Vuelve a lanzar el mismo comando: lo ya descargado está en ${CACHE_DIR}/ (24 h) y sólo se piden los lotes que faltan.`,
    );
  }
  if (r.dry_run) console.log('\nSimulación: no se ha escrito nada. El script nunca cierra ni archiva: eso se hace a mano en /admin.');
}

async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL'] || process.env['PUBLIC_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (en el entorno, .env o .dev.vars)');
  const db = createClient(url, key, { auth: { persistSession: false } });
  pruneCache();

  let rows: QualityRow[] = [];
  try {
    rows = await selectAll<QualityRow>((a, b) =>
      db.from('place_quality').select('place_id,web_url,web_status,web_detail,web_dead_since,osm_missing_since').order('place_id').range(a, b),
    );
    if (!DRY_RUN && !ONLY_WEB) {
      const { error } = await db.from('place_quality').select('review_group').limit(1);
      if (error) throw new Error(error.message);
    }
  } catch (err) {
    if (!DRY_RUN) throw new Error(`Falta la tabla place_quality o sus columnas (${errMsg(err)}). Aplica 20261217210000_calidad_lugares.sql y 20261217220000_calidad_clasificacion.sql.`);
    console.warn(`Aviso: sin tabla place_quality (${errMsg(err)}). En la simulación sigo.`);
  }
  const quality = new Map(rows.map((r) => [r.place_id, r]));

  const report: Report = {
    dry_run: DRY_RUN,
    web: { checked: 0, dead: [], recovered: 0, unknown: {} },
    queue: { ghosts: 0, web_dead: 0, without_osm: 0, enriched: [], replaced: [], groups: { 'cierre-probable': 0, revisar: 0, respaldado: 0, completado: 0 }, items: [], errors: [] },
  };
  // Webs caídas: de esta pasada o, con --solo-osm, las guardadas.
  const deadWebs = ONLY_OSM
    ? new Map(rows.filter((r) => r.web_status === 'dead').map((r) => [r.place_id, r.web_detail ?? '']))
    : await auditWebs(db, quality, report);
  if (!ONLY_WEB) await auditQueue(db, deadWebs, report);
  printReport(report);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
}

main().catch((err: unknown) => {
  console.error(errMsg(err));
  process.exit(1);
});
