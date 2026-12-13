/**
 * Diagnóstico de fotos libres en Wikimedia Commons para los lugares de NipoMapa.
 *
 * Se ejecuta en Node (en el PC), NUNCA en el Worker.
 *   npm run fetch:commons -- --dry-run                 # sólo informa; no escribe nada
 *   npm run fetch:commons -- --dry-run --json=fotos.json
 *   npm run fetch:commons                              # además guarda en place_commons_images
 * Opciones: --limit=N (sólo los N primeros lugares con etiquetas, para probar).
 * Credenciales: SUPABASE_URL (o PUBLIC_SUPABASE_URL) y SUPABASE_SERVICE_ROLE_KEY, del
 * entorno o de .env / .dev.vars (también en --dry-run: hay que leer los lugares).
 *
 * De dónde salen las fotos (en este orden de preferencia, por lugar):
 *   1. Etiqueta OSM `wikimedia_commons` (File:…; las categorías se ignoran).
 *   2. Etiqueta OSM `image`, sólo si apunta a Commons (commons/upload.wikimedia.org).
 *   3. Propiedad P18 (imagen) de su entidad de Wikidata (places.wikidata_qid o etiqueta `wikidata`).
 * Las etiquetas OSM se leen de place_sources.raw. Nunca se consulta Google, Yelp ni redes.
 *
 * Commons: action=query&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=800,
 * en lotes de 50 títulos y en serie con pausa, maxlag=5 y reintentos en 429/503.
 * Licencias admitidas: CC0, dominio público, CC BY y CC BY-SA (cualquier versión); se
 * descartan NC/ND, GFDL sola, no libres y CC BY sin autor. Sólo fotos (JPEG/PNG/WebP/TIFF):
 * los SVG suelen ser logotipos. Reglas en scripts/lib/commons.ts (npm run test:commons).
 *
 * Sin --dry-run se guarda la mejor foto de cada lugar en place_commons_images
 * (migración 20261213210000_fotos_commons.sql) y se borran las filas de los lugares que
 * ya no tienen foto válida. Los lugares sin foto libre se quedan como están.
 */
import { writeFileSync } from 'node:fs';
import { Agent, fetch } from 'undici';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  candidatesFromTags,
  evaluatePage,
  p18FromEntity,
  type Candidate,
  type CommonsImage,
  type CommonsVia,
  type ImageInfoPage,
} from './lib/commons.ts';

const DRY_RUN = process.argv.includes('--dry-run');
const JSON_OUT = process.argv.find((a) => a.startsWith('--json='))?.slice('--json='.length);
const LIMIT = Number(process.argv.find((a) => a.startsWith('--limit='))?.slice('--limit='.length) ?? '') || Infinity;

/** User-Agent genérico del proyecto, como pide la política de Wikimedia (sin datos personales). */
const USER_AGENT = 'NipoMapa-commons/0.1 (+https://nipomapa.es; directorio de cultura japonesa en España)';
const COMMONS_API = 'https://commons.wikimedia.org/w/api.php';
const WIKIDATA_API = 'https://www.wikidata.org/w/api.php';
/** Máximo de títulos/ids por petición para clientes sin permiso de bot. */
const BATCH = 50;
const PAUSE_MS = 1_000;
const RETRIES = 5;
const PAGE = 1000;

/** Sólo IPv4 y plazos holgados, como en scripts/lib/osm.ts (en Windows la IPv6 daba problemas). */
const agent = new Agent({ connect: { family: 4, timeout: 15_000 }, headersTimeout: 60_000, bodyTimeout: 60_000 });
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Petición POST a una API MediaWiki con maxlag, reintentos y respeto de Retry-After. */
async function mediawiki<T>(endpoint: string, params: Record<string, string>): Promise<T> {
  const body = new URLSearchParams({ format: 'json', formatversion: '2', maxlag: '5', ...params });
  let lastError = '';
  for (let attempt = 1; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        body,
        headers: { 'User-Agent': USER_AGENT, 'Api-User-Agent': USER_AGENT, Accept: 'application/json' },
        dispatcher: agent,
      });
      const retryAfter = Number(res.headers.get('retry-after')) * 1000 || 0;
      if (res.status === 429 || res.status >= 500) {
        lastError = `HTTP ${res.status}`;
        await sleep(Math.max(retryAfter, 2_000 * 2 ** (attempt - 1)));
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} en ${endpoint}`);
      const json = (await res.json()) as { error?: { code?: string; info?: string } } & T;
      if (json.error?.code === 'maxlag') {
        lastError = 'maxlag';
        await sleep(Math.max(retryAfter, 5_000));
        continue;
      }
      if (json.error) throw new Error(`${endpoint}: ${json.error.code ?? ''} ${json.error.info ?? ''}`.trim());
      return json;
    } catch (err) {
      lastError = err instanceof Error ? `${err.message}${err.cause instanceof Error ? ` (${err.cause.message})` : ''}` : String(err);
      if (attempt === RETRIES || /^HTTP 4/.test(lastError)) break;
      await sleep(2_000 * 2 ** (attempt - 1));
    }
  }
  throw new Error(`No se pudo consultar ${endpoint}: ${lastError}`);
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** P18 de cada entidad de Wikidata (QID → títulos «File:…»). */
async function resolveWikidata(qids: string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  for (const [i, batch] of chunks(qids, BATCH).entries()) {
    if (i > 0) await sleep(PAUSE_MS);
    type Res = { entities?: Record<string, { claims?: Record<string, unknown[]> }> };
    const json = await mediawiki<Res>(WIKIDATA_API, { action: 'wbgetentities', ids: batch.join('|'), props: 'claims' });
    for (const [id, entity] of Object.entries(json.entities ?? {})) out.set(id, p18FromEntity(entity));
    // Entidades fusionadas: wbgetentities las devuelve bajo el id pedido. Las que no existen, sin foto.
    for (const qid of batch) if (!out.has(qid)) out.set(qid, []);
    process.stdout.write(`\r  Wikidata: ${Math.min((i + 1) * BATCH, qids.length)}/${qids.length}`);
  }
  if (qids.length) process.stdout.write('\n');
  return out;
}

/** imageinfo de cada archivo (título pedido → página de Commons, siguiendo normalizaciones y redirecciones). */
async function fetchImageInfo(titles: string[]): Promise<Map<string, ImageInfoPage>> {
  const out = new Map<string, ImageInfoPage>();
  for (const [i, batch] of chunks(titles, BATCH).entries()) {
    if (i > 0) await sleep(PAUSE_MS);
    type Res = {
      query?: {
        normalized?: { from: string; to: string }[];
        redirects?: { from: string; to: string }[];
        pages?: ImageInfoPage[];
      };
    };
    const json = await mediawiki<Res>(COMMONS_API, {
      action: 'query',
      prop: 'imageinfo',
      titles: batch.join('|'),
      redirects: '1',
      iiprop: 'url|size|mime|extmetadata',
      iiurlwidth: '800',
      iiextmetadatafilter: 'Artist|LicenseShortName|License|LicenseUrl|UsageTerms|NonFree|Copyrighted',
      iiextmetadatalanguage: 'es',
    });
    const q = json.query ?? {};
    const pages = new Map((q.pages ?? []).map((p) => [p.title, p]));
    const follow = (t: string, list: { from: string; to: string }[] | undefined) => list?.find((x) => x.from === t)?.to ?? t;
    for (const t of batch) {
      const page = pages.get(follow(follow(t, q.normalized), q.redirects));
      if (page) out.set(t, page);
    }
    process.stdout.write(`\r  Commons: ${Math.min((i + 1) * BATCH, titles.length)}/${titles.length}`);
  }
  if (titles.length) process.stdout.write('\n');
  return out;
}

async function selectAll<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

interface PlaceInfo {
  id: string;
  slug: string;
  name: string;
  status: string;
  candidates: Candidate[];
}

async function loadPlaces(db: SupabaseClient): Promise<{ total: number; withTags: PlaceInfo[] }> {
  type PlaceRow = { id: string; slug: string; name: string; status: string; wikidata_qid: string | null };
  const places = await selectAll<PlaceRow>((a, b) =>
    db.from('places').select('id,slug,name,status,wikidata_qid').neq('status', 'archived').order('id').range(a, b),
  );
  type SourceRow = { place_id: string; source: string; raw: Record<string, unknown> | null };
  const sources = await selectAll<SourceRow>((a, b) => db.from('place_sources').select('place_id,source,raw').order('id').range(a, b));
  // Etiquetas por lugar: OSM manda; otras fuentes sólo rellenan lo que falte.
  const tagsByPlace = new Map<string, Record<string, string>>();
  for (const s of [...sources].sort((x, y) => Number(x.source !== 'osm') - Number(y.source !== 'osm'))) {
    const tags = tagsByPlace.get(s.place_id) ?? {};
    for (const [k, v] of Object.entries(s.raw ?? {})) if (typeof v === 'string' && !(k in tags)) tags[k] = v;
    tagsByPlace.set(s.place_id, tags);
  }
  const withTags = places
    .map((p) => ({ ...p, candidates: candidatesFromTags(tagsByPlace.get(p.id) ?? {}, p.wikidata_qid) }))
    .filter((p) => p.candidates.length > 0)
    .slice(0, LIMIT)
    .map(({ id, slug, name, status, candidates }) => ({ id, slug, name, status, candidates }));
  return { total: places.length, withTags };
}

interface Found extends CommonsImage {
  place_id: string;
  slug: string;
  name: string;
  status: string;
  via: CommonsVia;
}

interface Report {
  dry_run: boolean;
  places_total: number;
  places_with_tags: number;
  by_tag: Record<CommonsVia, number>;
  wikidata_without_p18: number;
  found: Found[];
  rejected: { slug: string; name: string; reasons: string[] }[];
  license_counts: Record<string, number>;
  written?: number;
  deleted?: number;
}

async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL'] || process.env['PUBLIC_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (en .env o .dev.vars).');
  const db = createClient(url, key, { auth: { persistSession: false } });

  if (!DRY_RUN) {
    const { error } = await db.from('place_commons_images').select('place_id', { head: true, count: 'exact' });
    if (error) throw new Error(`Falta la tabla place_commons_images (${error.message}). Aplica supabase/migrations/20261213210000_fotos_commons.sql.`);
  }

  const { total, withTags } = await loadPlaces(db);
  const byTag: Record<CommonsVia, number> = { wikimedia_commons: 0, image: 0, wikidata: 0 };
  for (const p of withTags) for (const via of new Set(p.candidates.map((c) => c.via))) byTag[via]++;
  console.log(`${total} lugares (sin archivados); ${withTags.length} con wikimedia_commons, image de Commons o wikidata.`);
  console.log(`  wikimedia_commons: ${byTag.wikimedia_commons} · image (Commons): ${byTag.image} · wikidata: ${byTag.wikidata}`);

  // 1. Wikidata → P18.
  const qids = [...new Set(withTags.flatMap((p) => p.candidates.filter((c) => c.via === 'wikidata').map((c) => c.ref)))];
  const p18 = await resolveWikidata(qids);
  let wikidataWithoutP18 = 0;
  const filesByPlace = new Map<string, { via: CommonsVia; title: string }[]>();
  for (const p of withTags) {
    const files: { via: CommonsVia; title: string }[] = [];
    for (const c of p.candidates) {
      const titles = c.via === 'wikidata' ? (p18.get(c.ref) ?? []) : [c.ref];
      if (c.via === 'wikidata' && titles.length === 0) wikidataWithoutP18++;
      for (const t of titles) if (!files.some((f) => f.title === t)) files.push({ via: c.via, title: t });
    }
    filesByPlace.set(p.id, files);
  }

  // 2. Commons → imageinfo de todos los archivos.
  const allTitles = [...new Set([...filesByPlace.values()].flat().map((f) => f.title))];
  const info = await fetchImageInfo(allTitles);

  // 3. La primera foto admitida de cada lugar.
  const report: Report = {
    dry_run: DRY_RUN,
    places_total: total,
    places_with_tags: withTags.length,
    by_tag: byTag,
    wikidata_without_p18: wikidataWithoutP18,
    found: [],
    rejected: [],
    license_counts: {},
  };
  for (const p of withTags) {
    const reasons: string[] = [];
    let found: Found | null = null;
    for (const f of filesByPlace.get(p.id) ?? []) {
      const page = info.get(f.title);
      const verdict = page ? evaluatePage(page) : { reason: 'Commons no devolvió el archivo' };
      if ('image' in verdict) {
        found = { ...verdict.image, place_id: p.id, slug: p.slug, name: p.name, status: p.status, via: f.via };
        break;
      }
      reasons.push(`${f.title} (${f.via}): ${verdict.reason}`);
    }
    if (found) {
      report.found.push(found);
      report.license_counts[found.license] = (report.license_counts[found.license] ?? 0) + 1;
    } else {
      report.rejected.push({ slug: p.slug, name: p.name, reasons: reasons.length ? reasons : ['wikidata sin imagen (P18)'] });
    }
  }

  // 4. Guardar (sin --dry-run).
  if (!DRY_RUN) {
    const rows = report.found.map((f) => ({
      place_id: f.place_id,
      file_title: f.file_title,
      thumb_url: f.thumb_url,
      width: f.width,
      height: f.height,
      author: f.author,
      license: f.license,
      license_url: f.license_url,
      description_url: f.description_url,
      via: f.via,
      fetched_at: new Date().toISOString(),
    }));
    for (const batch of chunks(rows, 200)) {
      const { error } = await db.from('place_commons_images').upsert(batch, { onConflict: 'place_id' });
      if (error) throw new Error(`place_commons_images: ${error.message}`);
    }
    report.written = rows.length;
    // Lugares revisados que ya no tienen foto válida: se borra la fila antigua, si la había.
    if (LIMIT === Infinity) {
      const keep = new Set(rows.map((r) => r.place_id));
      const existing = await selectAll<{ place_id: string }>((a, b) => db.from('place_commons_images').select('place_id').order('place_id').range(a, b));
      const stale = existing.map((r) => r.place_id).filter((id) => !keep.has(id));
      for (const batch of chunks(stale, 200)) {
        const { error } = await db.from('place_commons_images').delete().in('place_id', batch);
        if (error) throw new Error(`place_commons_images (borrado): ${error.message}`);
      }
      report.deleted = stale.length;
    }
  }

  printReport(report);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
}

function printReport(r: Report): void {
  const pct = r.places_total ? ((100 * r.found.length) / r.places_total).toFixed(1) : '0';
  console.log(`\n=== Fotos libres en Wikimedia Commons${r.dry_run ? ' (simulación, no se ha guardado nada)' : ''} ===`);
  console.log(`Lugares revisados: ${r.places_total} · con etiquetas útiles: ${r.places_with_tags}`);
  console.log(`Con foto libre: ${r.found.length} (${pct} % del total)`);
  const viaCount = (v: CommonsVia) => r.found.filter((f) => f.via === v).length;
  console.log(`  vía wikimedia_commons: ${viaCount('wikimedia_commons')} · vía image: ${viaCount('image')} · vía Wikidata P18: ${viaCount('wikidata')}`);
  console.log(`  licencias: ${Object.entries(r.license_counts).sort((a, b) => b[1] - a[1]).map(([l, n]) => `${l} ${n}`).join(' · ') || '—'}`);
  console.log(`Sin foto válida: ${r.rejected.length} · lugares con Wikidata cuya entidad no tiene imagen (P18): ${r.wikidata_without_p18}`);
  if (r.found.length) {
    console.log('\nCon foto:');
    for (const f of r.found) {
      console.log(`  ✓ ${f.name} [${f.status}] · ${f.license} · ${f.author ?? 'sin autor (no hace falta)'}`);
      console.log(`      ${f.thumb_url}`);
      console.log(`      ${f.description_url}`);
    }
  }
  const interesting = r.rejected.filter((x) => !(x.reasons.length === 1 && x.reasons[0] === 'wikidata sin imagen (P18)'));
  if (interesting.length) {
    console.log('\nDescartadas:');
    for (const x of interesting) console.log(`  ✗ ${x.name}: ${x.reasons.join(' | ')}`);
  }
  if (!r.dry_run) console.log(`\nGuardadas ${r.written ?? 0} filas en place_commons_images${r.deleted ? `, borradas ${r.deleted} antiguas` : ''}.`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
