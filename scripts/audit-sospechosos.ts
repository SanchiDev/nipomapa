/**
 * Auditoría de lugares publicados que vinieron de OpenStreetMap. SÓLO LEE: no escribe
 * nada en la base de datos. Muestra dos listas y el SQL para archivarlas a mano:
 *
 *  1. Ya no pasarían las reglas de scripts/lib/osm-rules.ts (las consultas actuales no
 *     los pedirían, admit() los descarta o no tienen subcategoría). Ej.: «Café Castellano»,
 *     que entró por «castella» antes de exigir palabras completas.
 *  2. Pasan, pero entraron sólo por el nombre, sin etiqueta japonesa explícita (cuisine,
 *     sport, shop=anime, garden:type…). Revisarlos uno a uno: muchos son buenos.
 *
 *   npm run audit:sospechosos
 *
 * Se evalúan las etiquetas guardadas en place_sources.raw (las de la última importación),
 * no las actuales de OSM. Lugares con «status» en locked_fields: se listan, pero quedan
 * fuera del SQL (alguien los publicó a mano).
 * Credenciales: SUPABASE_URL (o PUBLIC_SUPABASE_URL) y SUPABASE_SERVICE_ROLE_KEY, del
 * entorno o de .env / .dev.vars.
 */
import { createClient } from '@supabase/supabase-js';
import { admit, categoryFor, selectedBy } from './lib/osm-rules.ts';

interface PlaceRow {
  id: string;
  name: string;
  locked_fields: string[] | null;
}
interface SourceRow {
  place_id: string;
  external_id: string;
  raw: Record<string, string> | null;
}
interface Finding {
  id: string;
  name: string;
  osm: string;
  category: string;
  reason: string;
  locked: boolean;
}

const PAGE = 1000;

async function selectAll<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/** Motivo por el que hoy no entraría, o null si entraría. */
function rejection(tags: Record<string, string>): string | null {
  if (!categoryFor(tags)) return 'sin subcategoría';
  const admitted = admit(tags);
  if (admitted) return admitted;
  if (!selectedBy(tags).selected) return 'las consultas actuales ya no lo piden (nombre sin palabra japonesa completa)';
  return null;
}

const sqlList = (rows: Finding[]): string => rows.map((r) => `  '${r.id}'  -- ${r.name.replace(/[\r\n]/g, ' ')}`).join(',\n');
const archiveSql = (rows: Finding[]): string =>
  `update public.places set status = 'archived'\nwhere status = 'published' and id in (\n${sqlList(rows)}\n);`;

function printList(title: string, rows: Finding[]): void {
  console.log(`\n## ${title}: ${rows.length}\n`);
  for (const r of rows) console.log(`- ${r.name}  [${r.category}]  ${r.osm}  · ${r.reason}${r.locked ? '  (status bloqueado: fuera del SQL)' : ''}`);
}

async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL'] || process.env['PUBLIC_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY (en el entorno, .env o .dev.vars)');
  const db = createClient(url, key, { auth: { persistSession: false } });

  const places = await selectAll<PlaceRow>((a, b) => db.from('places').select('id,name,locked_fields').eq('status', 'published').order('id').range(a, b));
  const sources = await selectAll<SourceRow>((a, b) => db.from('place_sources').select('place_id,external_id,raw').eq('source', 'osm').order('id').range(a, b));
  const byPlace = new Map<string, SourceRow[]>();
  for (const s of sources) byPlace.set(s.place_id, [...(byPlace.get(s.place_id) ?? []), s]);

  const failing: Finding[] = [];
  const nameOnly: Finding[] = [];
  let fromOsm = 0;
  let withoutTags = 0;
  for (const p of places) {
    const srcs = (byPlace.get(p.id) ?? []).filter((s) => s.raw && typeof s.raw === 'object');
    if (!byPlace.has(p.id)) continue; // no viene de OSM (referencias, alta manual…)
    fromOsm++;
    if (srcs.length === 0) {
      withoutTags++;
      continue;
    }
    const locked = (p.locked_fields ?? []).includes('status');
    // Con varios nodos OSM enlazados, basta con que uno pase.
    const results = srcs.map((s) => ({ s, tags: s.raw as Record<string, string>, reason: rejection(s.raw as Record<string, string>) }));
    const passing = results.filter((r) => r.reason === null);
    const first = (passing[0] ?? results[0])!;
    const base = { id: p.id, name: p.name, osm: first.s.external_id, category: categoryFor(first.tags) ?? '—', locked };
    if (passing.length === 0) {
      failing.push({ ...base, reason: first.reason ?? '' });
    } else if (passing.every((r) => selectedBy(r.tags).nameOnly)) {
      nameOnly.push({ ...base, reason: 'sólo por el nombre' });
    }
  }
  const byCat = (a: Finding, b: Finding) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name, 'es');
  failing.sort(byCat);
  nameOnly.sort(byCat);

  console.log(`# Auditoría de lugares publicados\n\n${places.length} publicados, ${fromOsm} de OpenStreetMap${withoutTags ? ` (${withoutTags} sin etiquetas guardadas, no evaluados)` : ''}.`);
  printList('1. Ya no pasarían las reglas', failing);
  printList('2. Entraron sólo por el nombre (revisar)', nameOnly);

  const archivable = failing.filter((r) => !r.locked);
  console.log('\n## SQL (ejecutar a mano en el editor SQL de Supabase; este script no cambia nada)\n');
  console.log(archivable.length ? `-- 1. Ya no pasarían las reglas\n${archiveSql(archivable)}` : '-- 1. Nada que archivar.');
  const reviewable = nameOnly.filter((r) => !r.locked);
  if (reviewable.length) {
    console.log('\n-- 2. Sólo por el nombre: REVISAR ANTES. Borra de la lista los que estén bien.');
    console.log(archiveSql(reviewable).replace(/^/gm, '-- '));
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
