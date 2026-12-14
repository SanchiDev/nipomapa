/**
 * Importación desde OpenStreetMap (Overpass) para toda España.
 *
 * Se ejecuta en Node (local o GitHub Actions), NUNCA en el Worker.
 *   npm run import:osm -- --dry-run        # sólo cuenta y lista; no escribe nada
 *   npm run import:osm -- --solo-nuevos    # lo que hace el cron mensual (sync-osm.yml)
 *   npm run import:osm -- --dry-run --no-cache --bloques=15-20   # mide sólo esos bloques
 *   npm run import:osm                     # además refresca los datos de los ya importados
 * Credenciales: SUPABASE_URL (o PUBLIC_SUPABASE_URL) y SUPABASE_SERVICE_ROLE_KEY, del
 * entorno o de .env / .dev.vars. En --dry-run son opcionales: sin ellas sólo se cuenta lo
 * que devuelve Overpass, sin comparar con la base de datos.
 *
 * - Hallazgos nuevos: entran como status = 'pending' (nunca publicados) y se revisan en
 *   /admin/pendientes. Necesita la migración 20261212170000_lugares_pending.sql.
 * - Deduplicación (scripts/lib/dedupe.ts): por osm_id en place_sources y, si no, por
 *   lugar a < 50 m con nombre equivalente (igual, contenido o similitud ≥ 0,5), en
 *   cualquier estado. Si existe, sólo se le enlaza la fuente OSM, sin tocar sus datos.
 * - Lugares ya importados: sin --solo-nuevos se actualizan los campos que no estén en
 *   locked_fields; con --solo-nuevos sólo se refresca su place_sources (last_seen_at).
 *   En ambos modos, si OSM ya los marca como cerrados (closureReason) pasan a
 *   operational_status = 'permanently_closed', salvo que ese campo esté bloqueado.
 * - Qué se admite y en qué subcategoría: scripts/lib/osm-rules.ts.
 * - Cada lugar guarda su procedencia en place_sources (licencia ODbL + etiquetas brutas).
 * - --json=<ruta> guarda el informe completo (nuevos, enlaces, descartes).
 * - Caché por bloque en .cache-osm/, válida 7 días: si se corta, al relanzarlo continúa
 *   por el bloque que faltaba. --no-cache fuerza a descargarlo todo.
 */
import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ATTRIBUTION, COURTESY_PAUSE_MS, fetchOverpass, fieldsFrom, slugify, type OsmElement } from './lib/osm.ts';
import { PlaceIndex } from './lib/dedupe.ts';
import { QUERIES, admit, categoryFor, closureReason } from './lib/osm-rules.ts';
import { lngLat } from '../src/lib/geo.ts';

const DRY_RUN = process.argv.includes('--dry-run');
const ONLY_NEW = process.argv.includes('--solo-nuevos');
const JSON_OUT = process.argv.find((a) => a.startsWith('--json='))?.slice('--json='.length);
/** --no-cache: descarga todos los bloques aunque estén en .cache-osm/ de hoy. */
const USE_CACHE = !process.argv.includes('--no-cache');
/**
 * --bloques=15-20 (o 15,17): sólo esos bloques, numerados como en la salida «[n/total]».
 * Con --dry-run --no-cache sirve para medir cuánto tarda Overpass en cada uno.
 */
const ONLY_BLOCKS = parseBlocks(process.argv.find((a) => a.startsWith('--bloques='))?.slice('--bloques='.length));

function parseBlocks(spec: string | undefined): Set<number> | null {
  if (!spec) return null;
  const out = new Set<number>();
  for (const part of spec.split(',')) {
    const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim());
    if (!m) throw new Error(`--bloques no válido: «${part}» (ejemplo: --bloques=15-20)`);
    const from = Number(m[1]);
    const to = Number(m[2] ?? m[1]);
    for (let n = from; n <= to; n++) out.add(n);
  }
  return out;
}
const CACHE_DIR = '.cache-osm';

/** Días que vale un bloque descargado (los datos de OSM cambian poco en una semana). */
const CACHE_DAYS = 7;

const isoDay = (d: Date): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/**
 * Caché por bloque: .cache-osm/bloque-<n>-<hash>-AAAA-MM-DD.json (la fecha es la de la
 * descarga). Vale CACHE_DAYS días: se reutiliza el archivo más reciente de ese bloque
 * dentro del plazo y, al arrancar, se borran los más antiguos. El hash es de la consulta,
 * así que si cambian las reglas de osm-rules.ts no se reutiliza un bloque viejo aunque
 * conserve el mismo número.
 */
class BlockCache {
  private readonly today: string;
  /** Primer día aún válido (AAAA-MM-DD: el orden alfabético es el cronológico). */
  private readonly oldestValid: string;
  private readonly enabled: boolean;
  constructor(enabled: boolean) {
    this.enabled = enabled;
    const now = new Date();
    this.today = isoDay(now);
    this.oldestValid = isoDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (CACHE_DAYS - 1)));
    mkdirSync(CACHE_DIR, { recursive: true });
    for (const f of readdirSync(CACHE_DIR)) {
      const day = /^bloque-.*-(\d{4}-\d{2}-\d{2})\.json$/.exec(f)?.[1];
      if (day && day < this.oldestValid) rmSync(join(CACHE_DIR, f), { force: true });
    }
  }
  private prefix(index: number, query: string): string {
    const hash = createHash('sha256').update(query).digest('hex').slice(0, 10);
    return `bloque-${index + 1}-${hash}-`;
  }
  read(index: number, query: string): { elements: OsmElement[]; day: string } | null {
    if (!this.enabled) return null;
    const prefix = this.prefix(index, query);
    const candidates = readdirSync(CACHE_DIR)
      .map((f) => (f.startsWith(prefix) && f.endsWith('.json') ? f.slice(prefix.length, -'.json'.length) : null))
      .filter((day): day is string => day !== null && /^\d{4}-\d{2}-\d{2}$/.test(day) && day >= this.oldestValid)
      .sort()
      .reverse();
    for (const day of candidates) {
      try {
        const data = JSON.parse(readFileSync(join(CACHE_DIR, `${prefix}${day}.json`), 'utf8')) as unknown;
        if (Array.isArray(data)) return { elements: data as OsmElement[], day };
      } catch {
        // archivo corrupto: se prueba el anterior o se descarga de nuevo
      }
    }
    return null;
  }
  write(index: number, query: string, elements: OsmElement[]): void {
    const f = join(CACHE_DIR, `${this.prefix(index, query)}${this.today}.json`);
    writeFileSync(`${f}.tmp`, JSON.stringify(elements));
    renameSync(`${f}.tmp`, f); // escritura atómica: un corte no deja un JSON a medias
  }
}
const PAGE = 1000;
/** Sin base de datos (simulación): sólo deduplica dentro de lo que devuelve Overpass. */
const batchOnlyIndex = new PlaceIndex();

type Action = 'nuevo' | 'enlazar' | 'actualizar' | 'ya-importado';
interface Item {
  osm: string;
  name: string;
  category: string;
  action: Action;
  match?: { id: string; name: string; status: string; distance_m: number };
}
interface Report {
  dry_run: boolean;
  only_new: boolean;
  with_database: boolean;
  overpass_elements: number;
  counts: Record<Action, number>;
  new_by_category: Record<string, number>;
  rejected: Record<string, number>;
  rejected_examples: { osm: string; name: string; reason: string }[];
  /** Ya importados antes que con las reglas actuales no entrarían (para revisarlos a mano). */
  imported_now_rejected: { osm: string; name: string; reason: string; place_id: string }[];
  /** Ya importados que OSM marca como cerrados y se han pasado a permanently_closed. */
  closed_now: { osm: string; name: string; place_id: string }[];
  items: Item[];
  errors: string[];
}

interface DbState {
  db: SupabaseClient;
  catId: Map<string, number>;
  index: PlaceIndex;
  byOsm: Map<string, { place_id: string; locked: string[] }>;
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

async function loadDb(url: string, key: string): Promise<DbState> {
  const db = createClient(url, key, { auth: { persistSession: false } });
  const { data: cats, error: catErr } = await db.from('categories').select('id,slug');
  if (catErr) throw new Error(`categories: ${catErr.message}`);
  const catId = new Map((cats as { id: number; slug: string }[]).map((c) => [c.slug, c.id]));

  type PlaceRow = { id: string; name: string; status: string; location: string; locked_fields: string[] };
  const places = await selectAll<PlaceRow>((a, b) => db.from('places').select('id,name,status,location,locked_fields').order('id').range(a, b));
  const index = new PlaceIndex();
  const locked = new Map<string, string[]>();
  for (const p of places) {
    locked.set(p.id, p.locked_fields ?? []);
    const ll = lngLat(p.location);
    if (ll) index.add({ id: p.id, name: p.name, status: p.status, lon: ll[0], lat: ll[1] });
  }

  type SourceRow = { place_id: string; external_id: string };
  const sources = await selectAll<SourceRow>((a, b) => db.from('place_sources').select('place_id,external_id').eq('source', 'osm').order('id').range(a, b));
  const byOsm = new Map(sources.map((s) => [s.external_id, { place_id: s.place_id, locked: locked.get(s.place_id) ?? [] }]));
  console.log(`Base de datos: ${places.length} lugares, ${byOsm.size} enlazados a OSM`);
  return { db, catId, index, byOsm };
}

/** Falla pronto (antes de escribir nada) si la base de datos no admite status = 'pending'. */
async function assertPendingStatus(db: SupabaseClient): Promise<void> {
  const { error } = await db.from('places').select('id', { head: true, count: 'exact' }).eq('status', 'pending');
  if (error) throw new Error(`La base de datos no admite status = 'pending' (${error.message}). Aplica supabase/migrations/20261212170000_lugares_pending.sql.`);
}

function emptyReport(withDb: boolean, elements: number): Report {
  return {
    dry_run: DRY_RUN,
    only_new: ONLY_NEW,
    with_database: withDb,
    overpass_elements: elements,
    counts: { nuevo: 0, enlazar: 0, actualizar: 0, 'ya-importado': 0 },
    new_by_category: {},
    rejected: {},
    rejected_examples: [],
    imported_now_rejected: [],
    closed_now: [],
    items: [],
    errors: [],
  };
}

async function upsertSource(db: SupabaseClient, placeId: string, externalId: string, fields: string[], tags: Record<string, string>): Promise<void> {
  const { error } = await db.from('place_sources').upsert(
    {
      place_id: placeId,
      source: 'osm',
      external_id: externalId,
      license: 'ODbL-1.0',
      attribution: ATTRIBUTION,
      source_url: `https://www.openstreetmap.org/${externalId}`,
      fields,
      raw: tags,
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'source,external_id' },
  );
  if (error) throw new Error(`place_sources ${externalId}: ${error.message}`);
}

async function processElement(el: OsmElement, state: DbState | null, report: Report): Promise<void> {
  const tags = el.tags ?? {};
  const externalId = `${el.type}/${el.id}`;
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  const name = tags['name'] ?? '';
  const category = categoryFor(tags);
  const categoryId = category && state ? state.catId.get(category) : undefined;
  const existing = state?.byOsm.get(externalId);

  const reason =
    lat === undefined || lon === undefined ? 'sin coordenadas' : !category ? 'sin subcategoría' : state && categoryId === undefined ? `subcategoría ${category} no existe en la BD` : admit(tags);
  if (reason) {
    report.rejected[reason] = (report.rejected[reason] ?? 0) + 1;
    if (report.rejected_examples.filter((r) => r.reason === reason).length < 15) report.rejected_examples.push({ osm: externalId, name, reason });
    if (existing) {
      report.imported_now_rejected.push({ osm: externalId, name, reason, place_id: existing.place_id });
      // Ya importado y OSM dice que ha cerrado: se marca cerrado (sale del mapa y del
      // sitemap) salvo que operational_status esté bloqueado a mano. También con --solo-nuevos.
      if (!DRY_RUN && state && closureReason(tags) && !existing.locked.includes('operational_status')) {
        const { data, error } = await state.db
          .from('places')
          .update({ operational_status: 'permanently_closed' })
          .eq('id', existing.place_id)
          .neq('operational_status', 'permanently_closed')
          .select('id');
        if (error) throw new Error(`cerrar ${externalId}: ${error.message}`);
        if (data?.length) report.closed_now.push({ osm: externalId, name, place_id: existing.place_id });
      }
    }
    return;
  }
  if (lat === undefined || lon === undefined || !category) return; // (ya filtrado arriba; para el tipado)

  const fields = fieldsFrom(tags, lon, lat);
  const index = state?.index ?? batchOnlyIndex;
  const dup = existing ? null : index.findDuplicate(name, lon, lat);
  const action: Action = existing ? (ONLY_NEW ? 'ya-importado' : 'actualizar') : dup ? 'enlazar' : 'nuevo';
  const item: Item = { osm: externalId, name, category, action };
  if (dup) item.match = { id: dup.id, name: dup.name, status: dup.status, distance_m: Math.round(dup.distance) };

  if (DRY_RUN || !state) {
    // En la simulación también se indexan los nuevos: dos elementos OSM del mismo sitio
    // (nodo + edificio) cuentan una sola vez, igual que en la importación real.
    if (action === 'nuevo') index.add({ id: `nuevo:${externalId}`, name, status: 'nuevo', lon, lat });
    record(report, item);
    return;
  }

  const { db } = state;
  if (existing) {
    const placeId = existing.place_id;
    if (!ONLY_NEW) {
      const locked = new Set(existing.locked);
      const patch: Record<string, unknown> = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !locked.has(k) && v !== null));
      if (!locked.has('primary_category_id')) patch['primary_category_id'] = categoryId;
      const { error } = await db.from('places').update(patch).eq('id', placeId);
      if (error) throw new Error(`actualizar ${externalId}: ${error.message}`);
      if (patch['primary_category_id'] !== undefined) {
        await db.from('place_categories').delete().eq('place_id', placeId).neq('category_id', categoryId);
        await db.from('place_categories').upsert({ place_id: placeId, category_id: categoryId }, { ignoreDuplicates: true });
      }
    }
    await upsertSource(db, placeId, externalId, Object.keys(fields), tags);
  } else if (dup) {
    // Ya estaba (alta manual, otra fuente u otro elemento OSM): sólo se registra la procedencia.
    await upsertSource(db, dup.id, externalId, Object.keys(fields), tags);
  } else {
    const base = slugify(name) || 'sitio';
    const { data: inserted, error } = await db
      .from('places')
      .insert({
        ...fields,
        slug: `${base}-${el.type[0]}${el.id}`,
        primary_category_id: categoryId,
        status: 'pending', // nunca se publica solo: se revisa en /admin/pendientes
        operational_status: 'open', // los cerrados ya los descarta admit()
        is_verified: false,
      })
      .select('id')
      .single<{ id: string }>();
    if (error) throw new Error(`insertar ${externalId}: ${error.message}`);
    await db.from('place_categories').insert({ place_id: inserted.id, category_id: categoryId });
    await upsertSource(db, inserted.id, externalId, Object.keys(fields), tags);
    index.add({ id: inserted.id, name, status: 'pending', lon, lat });
  }
  record(report, item);
}

function record(report: Report, item: Item): void {
  report.counts[item.action]++;
  if (item.action === 'nuevo') report.new_by_category[item.category] = (report.new_by_category[item.category] ?? 0) + 1;
  if (item.action === 'nuevo' || item.action === 'enlazar') report.items.push(item);
}

function printReport(r: Report): void {
  const verb = r.dry_run ? 'se crearían' : 'creados';
  const lines = [
    `Overpass: ${r.overpass_elements} elementos`,
    r.with_database
      ? `Nuevos (${verb} como pendientes): ${r.counts.nuevo} · enlazados a un lugar existente: ${r.counts.enlazar} · ya importados: ${r.counts.actualizar + r.counts['ya-importado']}`
      : `Candidatos que pasan el filtro: ${r.counts.nuevo} (+${r.counts.enlazar} repetidos en OSM; sin base de datos: no se ha comparado con lo ya importado)`,
    `Descartados: ${Object.values(r.rejected).reduce((a, b) => a + b, 0)}`,
  ];
  console.log(`\n${lines.join('\n')}`);
  console.log('\nNuevos por subcategoría:');
  for (const [k, v] of Object.entries(r.new_by_category).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(26)} ${v}`);
  console.log('\nDescartes por motivo:');
  for (const [k, v] of Object.entries(r.rejected).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(40)} ${v}`);
  if (r.imported_now_rejected.length) {
    console.log(`\nYa importados que hoy no pasarían el filtro (${r.imported_now_rejected.length}; salvo los cerrados, no se tocan: revísalos a mano):`);
    for (const x of r.imported_now_rejected.slice(0, 40)) console.log(`  ${x.osm}  ${x.name}  (${x.reason})`);
  }
  if (r.closed_now.length) {
    console.log(`\nMarcados como cerrados definitivamente (${r.closed_now.length}; ya no salen en el mapa):`);
    for (const x of r.closed_now.slice(0, 40)) console.log(`  ${x.osm}  ${x.name}`);
  }
  const links = r.items.filter((i) => i.action === 'enlazar');
  if (links.length) {
    console.log(`\nEnlaces por proximidad + nombre (${links.length}):`);
    for (const i of links.slice(0, 40)) console.log(`  ${i.osm}  «${i.name}» → «${i.match?.name}» (${i.match?.status}, ${i.match?.distance_m} m)`);
  }
  console.log('\nMuestra de nuevos:');
  for (const i of r.items.filter((x) => x.action === 'nuevo').slice(0, 60)) console.log(`  ${i.category.padEnd(26)} ${i.name}  https://www.openstreetmap.org/${i.osm}`);

  // En GitHub Actions: resumen del job y anotaciones (visibles sin abrir el log).
  if (process.env['GITHUB_ACTIONS']) {
    for (const l of lines) console.log(`::notice title=sync-osm::${l}`);
    const cats = Object.entries(r.new_by_category).sort((a, b) => b[1] - a[1]);
    if (cats.length) console.log(`::notice title=Nuevos por subcategoría::${cats.map(([k, v]) => `${k} ${v}`).join(' · ')}`);
    const rej = Object.entries(r.rejected).sort((a, b) => b[1] - a[1]);
    if (rej.length) console.log(`::notice title=Descartes::${rej.map(([k, v]) => `${k} ${v}`).join(' · ')}`);
    const summary = process.env['GITHUB_STEP_SUMMARY'];
    if (summary) {
      const md = [
        `## Sincronización OSM${r.dry_run ? ' (simulación)' : ''}`,
        ...lines.map((l) => `- ${l}`),
        '',
        '| Subcategoría | Nuevos |',
        '|---|---:|',
        ...cats.map(([k, v]) => `| ${k} | ${v} |`),
        '',
        '| Motivo de descarte | Elementos |',
        '|---|---:|',
        ...rej.map(([k, v]) => `| ${k} | ${v} |`),
        '',
      ];
      appendFileSync(summary, md.join('\n'));
    }
  }
}

async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL'] || process.env['PUBLIC_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  const haveDb = Boolean(url && key);
  if (!haveDb && !DRY_RUN) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY');
  if (!haveDb) console.warn('Sin credenciales de Supabase: simulación sólo con los datos de Overpass.');

  const state = haveDb ? await loadDb(url as string, key as string) : null;
  if (state && !DRY_RUN) await assertPendingStatus(state.db);

  // Consultas por bloques, en serie y con pausa: más llevadero para los servidores públicos.
  // Cada bloque descargado se guarda en .cache-osm/ y se reutiliza ese mismo día.
  const cache = new BlockCache(USE_CACHE);
  const seen = new Map<string, OsmElement>();
  let downloaded = 0;
  for (const [i, { label, query }] of QUERIES.entries()) {
    if (ONLY_BLOCKS && !ONLY_BLOCKS.has(i + 1)) continue;
    console.log(`\n[${i + 1}/${QUERIES.length}] ${label}`);
    const cached = cache.read(i, query);
    let found: OsmElement[];
    if (cached) {
      found = cached.elements;
      console.log(`  ${found.length} elementos (caché del ${cached.day})`);
    } else {
      if (downloaded++ > 0) await new Promise((r) => setTimeout(r, COURTESY_PAUSE_MS));
      const started = Date.now();
      found = await fetchOverpass(query);
      cache.write(i, query, found);
      console.log(`  ${found.length} elementos en ${((Date.now() - started) / 1000).toFixed(1)} s`);
    }
    for (const el of found) seen.set(`${el.type}/${el.id}`, el);
  }
  const elements = [...seen.values()];
  console.log(`${elements.length} elementos distintos recibidos`);
  const report = emptyReport(haveDb, elements.length);

  for (const el of elements) {
    try {
      await processElement(el, state, report);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      report.errors.push(msg);
      console.warn(msg);
      if (report.errors.length >= 25) throw new Error('Demasiados errores; se detiene la importación.');
    }
  }

  if (state && !DRY_RUN) await state.db.rpc('refresh_region_counts').then(() => undefined, () => undefined);
  printReport(report);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify(report, null, 2));
  if (report.errors.length) {
    console.error(`\n${report.errors.length} errores (ver arriba).`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
