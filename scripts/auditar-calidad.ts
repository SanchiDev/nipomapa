/**
 * Auditoría de calidad de los lugares publicados sin verificar. Se ejecuta en el PC de
 * Álvaro (Overpass falla desde GitHub Actions), NUNCA en el Worker.
 *
 *   npm run auditar:calidad -- --dry-run      # consulta todo y lo cuenta; no escribe nada
 *   npm run auditar:calidad                   # completa datos y guarda los avisos
 *   npm run auditar:calidad -- --solo-osm     # sólo la parte de OSM
 *   npm run auditar:calidad -- --solo-webs    # sólo la comprobación de webs
 *   --limite=N (primeros N lugares de cada parte, para probar) · --json=<ruta> (informe)
 *
 * 1. OSM («Posibles fantasmas», mismo filtro que /admin: ghostFilter): vuelve a pedir a
 *    Overpass cada elemento OSM enlazado y completa los campos vacíos con sus etiquetas
 *    actuales, alternativas incluidas (contact:phone, contact:website, instagram,
 *    facebook, wikidata…). Si un nodo sigue sin calle, busca el edificio o centro
 *    comercial que lo contiene (is_in) y toma su dirección. Con eso sale del filtro solo.
 *    Además: si OSM ya lo marca cerrado pasa a permanently_closed, y si el elemento ya no
 *    existe en OSM se guarda como aviso «Borrado en OSM» (sube arriba en /admin).
 *    Nunca pisa un valor existente ni un campo de locked_fields.
 * 2. Webs (todos los publicados sin verificar con website): el dominio no resuelve
 *    (ENOTFOUND) o responde 404/410 → se repite al final de la pasada (al menos 60 s
 *    después) y, si vuelve a fallar, aviso «Web caída» en /admin. 403, 429, 5xx, plazos y
 *    errores de certificado no cuentan (suelen ser antibots o caídas pasajeras).
 *
 * Necesita la migración 20261217210000_calidad_lugares.sql (tabla place_quality).
 * Credenciales: SUPABASE_URL (o PUBLIC_SUPABASE_URL) y SUPABASE_SERVICE_ROLE_KEY, del
 * entorno o de .env / .dev.vars.
 */
import { lookup } from 'node:dns/promises';
import { writeFileSync } from 'node:fs';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Agent, fetch } from 'undici';
import { COURTESY_PAUSE_MS, fetchOverpass, type OsmElement } from './lib/osm.ts';
import { closureReason } from './lib/osm-rules.ts';
import { describeWeb, enrichmentPatch, isDeadWeb, pickEnclosing, type PlaceFields, type WebCheck } from './lib/quality.ts';
import { ghostFilter } from '../src/lib/admin-quality.ts';

const DRY_RUN = process.argv.includes('--dry-run');
const ONLY_OSM = process.argv.includes('--solo-osm');
const ONLY_WEB = process.argv.includes('--solo-webs');
const LIMIT = Number(process.argv.find((a) => a.startsWith('--limite='))?.slice('--limite='.length)) || Infinity;
const JSON_OUT = process.argv.find((a) => a.startsWith('--json='))?.slice('--json='.length);

const PAGE = 1000;
/** Elementos por consulta a Overpass (etiquetas) y nodos por consulta is_in. */
const OSM_CHUNK = 200;
const IS_IN_CHUNK = 40;
/** Webs comprobadas a la vez, plazo de cada una y espera mínima antes de repetir. */
const WEB_CONCURRENCY = 8;
const WEB_TIMEOUT_MS = 15_000;
const WEB_RECHECK_GAP_MS = 60_000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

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
  web_dead_since: string | null;
  osm_missing_since: string | null;
}

interface Report {
  dry_run: boolean;
  osm: {
    ghosts: number;
    without_osm: number;
    elements: number;
    enriched: { id: string; name: string; osm: string; fields: string[]; from_enclosing: boolean }[];
    closed: { id: string; name: string; osm: string; reason: string }[];
    missing: { id: string; name: string; osm: string }[];
    with_brand_only: { id: string; name: string; osm: string; brand: string }[];
    errors: string[];
  };
  web: {
    checked: number;
    dead: { id: string; name: string; url: string; detail: string }[];
    recovered: number;
    unknown: Record<string, number>;
  };
}

// ---------------------------------------------------------------------------------------
// 1. OSM
// ---------------------------------------------------------------------------------------

type GhostRow = PlaceFields & { id: string; name: string; place_sources: { source: string; external_id: string }[] };

const idsQl = (type: string, ids: number[]): string => (ids.length ? `${type}(id:${ids.join(',')});` : '');

/** Etiquetas actuales de unos elementos («node/123»). Los que no vuelven, ya no existen. */
async function fetchTags(externalIds: string[]): Promise<Map<string, Record<string, string>>> {
  const out = new Map<string, Record<string, string>>();
  for (let i = 0; i < externalIds.length; i += OSM_CHUNK) {
    const chunk = externalIds.slice(i, i + OSM_CHUNK);
    const by = (t: string) => chunk.filter((x) => x.startsWith(`${t}/`)).map((x) => Number(x.split('/')[1]));
    const query = `[out:json][timeout:60];\n(\n  ${idsQl('node', by('node'))}\n  ${idsQl('way', by('way'))}\n  ${idsQl('rel', by('relation'))}\n);\nout tags;\n`;
    console.log(`OSM: etiquetas ${i + 1}–${i + chunk.length} de ${externalIds.length}`);
    const elements = await fetchOverpass(query);
    for (const el of elements) out.set(`${el.type}/${el.id}`, el.tags ?? {});
    await sleep(COURTESY_PAUSE_MS);
  }
  return out;
}

/**
 * Edificios, centros comerciales o locales con dirección que contienen cada nodo
 * (is_in sobre las áreas de Overpass). Salida de foreach: el nodo (out ids) seguido de
 * sus contenedores (ways/relations), así que cada nodo abre un grupo nuevo.
 */
async function fetchEnclosing(nodeIds: number[]): Promise<Map<number, Record<string, string>[]>> {
  const out = new Map<number, Record<string, string>[]>();
  for (let i = 0; i < nodeIds.length; i += IS_IN_CHUNK) {
    const chunk = nodeIds.slice(i, i + IS_IN_CHUNK);
    const query = `[out:json][timeout:60];
node(id:${chunk.join(',')});
foreach->.p(
  .p out ids;
  .p is_in->.a;
  (way(pivot.a)["addr:street"]; rel(pivot.a)["addr:street"]; way(pivot.a)["addr:place"];)->.e;
  .e out tags;
);
`;
    console.log(`OSM: edificios contenedores ${i + 1}–${i + chunk.length} de ${nodeIds.length}`);
    const elements: OsmElement[] = await fetchOverpass(query);
    let current: number | null = null;
    for (const el of elements) {
      if (el.type === 'node') {
        current = el.id;
        out.set(current, []);
      } else if (current !== null && el.tags) {
        out.get(current)?.push(el.tags);
      }
    }
    await sleep(COURTESY_PAUSE_MS);
  }
  return out;
}

async function auditOsm(db: SupabaseClient, quality: Map<string, QualityRow>, report: Report): Promise<void> {
  const ghosts = (
    await selectAll<GhostRow>((a, b) =>
      ghostFilter(
        db
          .from('places')
          .select('id,name,address_street,address_postcode,phone,website,email,social,opening_hours,wikidata_qid,locked_fields,place_sources(source,external_id)'),
      )
        .order('id')
        .range(a, b),
    )
  ).slice(0, LIMIT);
  report.osm.ghosts = ghosts.length;
  const osmOf = (g: GhostRow) => g.place_sources.filter((s) => s.source === 'osm' && /^(node|way|relation)\/\d+$/.test(s.external_id)).map((s) => s.external_id);
  const withOsm = ghosts.filter((g) => osmOf(g).length > 0);
  report.osm.without_osm = ghosts.length - withOsm.length;
  console.log(`\nPosibles fantasmas: ${ghosts.length} (${withOsm.length} enlazados a OSM)`);

  const allIds = [...new Set(withOsm.flatMap(osmOf))];
  const tags = await fetchTags(allIds);
  report.osm.elements = tags.size;

  // Nodos que siguen sin calle propia: buscar el edificio que los contiene.
  const needAddress = withOsm
    .filter((g) => g.address_street === null && !(g.locked_fields ?? []).includes('address_street'))
    .flatMap(osmOf)
    .filter((x) => x.startsWith('node/') && tags.has(x) && !tags.get(x)?.['addr:street'] && !tags.get(x)?.['addr:place'])
    .map((x) => Number(x.split('/')[1]));
  let enclosing = new Map<number, Record<string, string>[]>();
  try {
    enclosing = await fetchEnclosing([...new Set(needAddress)]);
  } catch (err) {
    // Sin contenedores se sigue con lo demás: la dirección por edificio es un extra.
    report.osm.errors.push(`is_in: ${err instanceof Error ? err.message : String(err)}`);
    console.warn(`No se pudieron consultar los edificios contenedores: ${report.osm.errors.at(-1)}`);
  }

  const now = new Date().toISOString();
  for (const g of withOsm) {
    const ids = osmOf(g);
    const present = ids.filter((x) => tags.has(x));
    const q = quality.get(g.id);
    if (present.length === 0) {
      report.osm.missing.push({ id: g.id, name: g.name, osm: ids[0] as string });
      if (!DRY_RUN) await upsertQuality(db, { place_id: g.id, osm_checked_at: now, osm_missing_since: q?.osm_missing_since ?? now });
      continue;
    }
    const osmId = present[0] as string;
    const t = tags.get(osmId) as Record<string, string>;

    const closed = closureReason(t);
    if (closed) {
      report.osm.closed.push({ id: g.id, name: g.name, osm: osmId, reason: closed });
      if (!DRY_RUN && !(g.locked_fields ?? []).includes('operational_status')) {
        const { error } = await db.from('places').update({ operational_status: 'permanently_closed' }).eq('id', g.id);
        if (error) report.osm.errors.push(`cerrar ${g.name}: ${error.message}`);
      }
    }

    const nodeId = osmId.startsWith('node/') ? Number(osmId.split('/')[1]) : null;
    const enc = nodeId !== null ? pickEnclosing(enclosing.get(nodeId) ?? []) : null;
    const e = enrichmentPatch(g, t, enc);
    if (e.fields.length > 0) {
      report.osm.enriched.push({ id: g.id, name: g.name, osm: osmId, fields: e.fields, from_enclosing: e.addressFromEnclosing });
      if (!DRY_RUN) {
        const { error } = await db.from('places').update(e.patch).eq('id', g.id);
        if (error) report.osm.errors.push(`completar ${g.name}: ${error.message}`);
        await db.from('place_sources').update({ raw: t, last_seen_at: now }).eq('source', 'osm').eq('external_id', osmId);
      }
    } else if (e.brand) {
      report.osm.with_brand_only.push({ id: g.id, name: g.name, osm: osmId, brand: e.brand });
    }
    if (!DRY_RUN) {
      await upsertQuality(db, {
        place_id: g.id,
        osm_checked_at: now,
        osm_missing_since: null,
        ...(e.fields.length ? { osm_enriched_at: now, osm_enriched_fields: e.fields } : {}),
      });
    }
  }
}

// ---------------------------------------------------------------------------------------
// 2. Webs
// ---------------------------------------------------------------------------------------

const webAgent = new Agent({ connect: { timeout: 10_000, autoSelectFamily: true }, headersTimeout: WEB_TIMEOUT_MS, bodyTimeout: WEB_TIMEOUT_MS });
const BROWSER_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (compatible; NipoMapa-auditoria/1.0; +https://nipomapa.es)',
  Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
  'Accept-Language': 'es-ES,es;q=0.9',
};

const errCode = (err: unknown): string => {
  const e = err as { code?: string; name?: string; cause?: { code?: string; name?: string } };
  return e?.cause?.code ?? e?.code ?? e?.cause?.name ?? e?.name ?? 'error';
};

/** GET (muchas webs responden mal a HEAD), siguiendo redirecciones, sin leer el cuerpo. */
async function checkWeb(url: string): Promise<WebCheck> {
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

async function pool<T>(items: T[], n: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length) await fn(items[next++] as T);
  }));
}

async function auditWebs(db: SupabaseClient, quality: Map<string, QualityRow>, report: Report): Promise<void> {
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

  const now = new Date().toISOString();
  report.web.checked = rows.length;
  for (const r of rows) {
    const a = (first.get(r.id) as { check: WebCheck }).check;
    const b = second.get(r.id);
    const dead = isDeadWeb(a) && b !== undefined && isDeadWeb(b);
    const result = b ?? a;
    const status = dead ? 'dead' : result.kind === 'ok' ? 'ok' : 'unknown';
    if (dead) report.web.dead.push({ id: r.id, name: r.name, url: r.website, detail: describeWeb(result) });
    else if (status === 'unknown') report.web.unknown[describeWeb(result)] = (report.web.unknown[describeWeb(result)] ?? 0) + 1;
    const q = quality.get(r.id);
    if (!dead && q?.web_status === 'dead' && q.web_url === r.website) report.web.recovered++;
    if (!DRY_RUN) {
      await upsertQuality(db, {
        place_id: r.id,
        web_url: r.website,
        web_status: status,
        web_detail: describeWeb(result),
        web_checked_at: now,
        web_dead_since: dead ? (q?.web_status === 'dead' && q.web_url === r.website ? q.web_dead_since : now) : null,
      });
    }
  }
}

// ---------------------------------------------------------------------------------------

async function upsertQuality(db: SupabaseClient, row: Record<string, unknown> & { place_id: string }): Promise<void> {
  const { error } = await db.from('place_quality').upsert({ ...row, updated_at: new Date().toISOString() }, { onConflict: 'place_id' });
  if (error) throw new Error(`place_quality ${row.place_id}: ${error.message}`);
}

function printReport(r: Report): void {
  const verb = r.dry_run ? 'se completarían' : 'completados';
  const o = r.osm;
  if (!ONLY_WEB) {
    console.log(`\n## OSM\nPosibles fantasmas: ${o.ghosts} (${o.without_osm} sin OSM enlazado) · elementos aún en OSM: ${o.elements}`);
    console.log(`Con datos que ${verb}: ${o.enriched.length} (dirección del edificio contenedor: ${o.enriched.filter((x) => x.from_enclosing).length})`);
    for (const x of o.enriched.slice(0, 60)) console.log(`  ${x.name}  ${x.osm}  → ${x.fields.join(', ')}${x.from_enclosing ? ' (dirección del edificio)' : ''}`);
    console.log(`Borrados de OSM (aviso en /admin): ${o.missing.length}`);
    for (const x of o.missing.slice(0, 60)) console.log(`  ${x.name}  ${x.osm}`);
    console.log(`Marcados como cerrados en OSM${r.dry_run ? '' : ' (pasados a permanently_closed)'}: ${o.closed.length}`);
    for (const x of o.closed.slice(0, 40)) console.log(`  ${x.name}  ${x.osm}  (${x.reason})`);
    if (o.with_brand_only.length) console.log(`Sólo con brand=* (no se guarda; revísalos): ${o.with_brand_only.map((x) => `${x.name} [${x.brand}]`).join(' · ')}`);
    for (const e of o.errors) console.warn(`  ⚠ ${e}`);
  }
  if (!ONLY_OSM) {
    console.log(`\n## Webs\nComprobadas: ${r.web.checked} · caídas (dos veces): ${r.web.dead.length} · recuperadas: ${r.web.recovered}`);
    for (const x of r.web.dead) console.log(`  ${x.name}  ${x.url}  (${x.detail})`);
    const unk = Object.entries(r.web.unknown).sort((a, b) => b[1] - a[1]);
    if (unk.length) console.log(`Dudosas (no se marcan): ${unk.map(([k, v]) => `${k} ${v}`).join(' · ')}`);
  }
  if (r.dry_run) console.log('\nSimulación: no se ha escrito nada.');
}

async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL'] || process.env['PUBLIC_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (en el entorno, .env o .dev.vars)');
  const db = createClient(url, key, { auth: { persistSession: false } });

  let rows: QualityRow[] = [];
  try {
    rows = await selectAll<QualityRow>((a, b) => db.from('place_quality').select('place_id,web_url,web_status,web_dead_since,osm_missing_since').order('place_id').range(a, b));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!DRY_RUN) throw new Error(`Falta la tabla place_quality (${msg}). Aplica supabase/migrations/20261217210000_calidad_lugares.sql.`);
    console.warn(`Aviso: sin tabla place_quality (${msg}). En la simulación sigo; para escribir, aplica 20261217210000_calidad_lugares.sql.`);
  }
  const quality = new Map(rows.map((r) => [r.place_id, r]));

  const report: Report = {
    dry_run: DRY_RUN,
    osm: { ghosts: 0, without_osm: 0, elements: 0, enriched: [], closed: [], missing: [], with_brand_only: [], errors: [] },
    web: { checked: 0, dead: [], recovered: 0, unknown: {} },
  };
  if (!ONLY_WEB) await auditOsm(db, quality, report);
  if (!ONLY_OSM) await auditWebs(db, quality, report);
  printReport(report);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
