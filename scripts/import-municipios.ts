/**
 * Carga comunidades, provincias y municipios de España en public.regions con sus
 * límites (IGN, Equipamiento Geográfico de Referencia Nacional, CC BY 4.0, vía el
 * paquete es-atlas) y asigna a cada lugar y evento su municipio por geometría.
 *
 * Se ejecuta en Node, NUNCA en el Worker:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run import:municipios [-- --dry-run]
 *
 * - Idempotente: upsert por ine_code (comunidad 'CA01'…, provincia '28', municipio '28079').
 * - Nombres en castellano: de «Alacant/Alicante» queda Alicante y la forma cooficial va a
 *   name_alt. Se omiten los condominios (códigos 53xxx) y Gibraltar.
 * - Los polígonos vienen simplificados (~200 m); los sitios que caen fuera (costa,
 *   límites) toman el municipio más cercano a < ~3 km (public.municipality_at).
 * - Requiere la migración 20261215110000_municipios_ign.sql.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createClient } from '@supabase/supabase-js';
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, MultiPolygon, Polygon, Position } from 'geojson';

const DRY_RUN = process.argv.includes('--dry-run');
const BATCH = 200;

/** Provincia (INE) → comunidad autónoma (INE). */
const CCAA_OF_PROVINCE: Record<string, string> = {
  '04': '01', '11': '01', '14': '01', '18': '01', '21': '01', '23': '01', '29': '01', '41': '01',
  '22': '02', '44': '02', '50': '02',
  '33': '03',
  '07': '04',
  '35': '05', '38': '05',
  '39': '06',
  '05': '07', '09': '07', '24': '07', '34': '07', '37': '07', '40': '07', '42': '07', '47': '07', '49': '07',
  '02': '08', '13': '08', '16': '08', '19': '08', '45': '08',
  '08': '09', '17': '09', '25': '09', '43': '09',
  '03': '10', '12': '10', '46': '10',
  '06': '11', '10': '11',
  '15': '12', '27': '12', '32': '12', '36': '12',
  '28': '13',
  '30': '14',
  '31': '15',
  '01': '16', '20': '16', '48': '16',
  '26': '17',
  '51': '18',
  '52': '19',
};

interface RegionRow {
  level: 'comunidad' | 'provincia' | 'municipio';
  ine_code: string;
  parent_code: string | null;
  name: string;
  name_alt: string[];
  slug: string;
  geom: string;
}

function slugify(input: string): string {
  return input.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120);
}

/** «Alacant/Alicante» → Alicante + [Alacant] (el IGN pone la forma cooficial primero). */
function splitName(raw: string): { name: string; alt: string[] } {
  const parts = raw.split('/').map((p) => p.trim()).filter(Boolean);
  const name = parts.pop() ?? raw.trim();
  // «la Vila Joiosa/Villajoyosa»: mayúscula inicial en la forma castellana.
  return { name: name.charAt(0).toUpperCase() + name.slice(1), alt: parts };
}

const ring = (r: Position[]): string => `(${r.map(([x, y]) => `${(x as number).toFixed(5)} ${(y as number).toFixed(5)}`).join(',')})`;
function toEwkt(geom: Polygon | MultiPolygon): string {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : geom.coordinates;
  return `SRID=4326;MULTIPOLYGON(${polys.map((p) => `(${p.map(ring).join(',')})`).join(',')})`;
}

async function main(): Promise<void> {
  const require = createRequire(import.meta.url);
  const topo = JSON.parse(readFileSync(require.resolve('es-atlas/es/municipalities.json'), 'utf8')) as Topology;
  const features = (name: string) =>
    (feature(topo, topo.objects[name] as GeometryCollection<{ name: string }>) as unknown as { features: Feature<Polygon | MultiPolygon, { name: string }>[] }).features;

  const rows: RegionRow[] = [];
  const used = new Set<string>();
  const uniqueSlug = (level: string, base: string, suffix: string): string => {
    let slug = base;
    if (used.has(`${level}/${slug}`)) slug = `${base}-${suffix}`;
    used.add(`${level}/${slug}`);
    return slug;
  };

  for (const f of features('autonomous_regions')) {
    const code = String(f.id);
    if (!Object.values(CCAA_OF_PROVINCE).includes(code) || !f.geometry) continue; // fuera Gibraltar
    const { name, alt } = splitName(f.properties.name);
    rows.push({ level: 'comunidad', ine_code: `CA${code}`, parent_code: null, name, name_alt: alt, slug: uniqueSlug('comunidad', slugify(name), code), geom: toEwkt(f.geometry) });
  }
  const provinceSlug = new Map<string, string>();
  for (const f of features('provinces')) {
    const code = String(f.id);
    const ccaa = CCAA_OF_PROVINCE[code];
    if (!ccaa || !f.geometry) continue;
    const { name, alt } = splitName(f.properties.name);
    const slug = uniqueSlug('provincia', slugify(name), code);
    provinceSlug.set(code, slug);
    rows.push({ level: 'provincia', ine_code: code, parent_code: `CA${ccaa}`, name, name_alt: alt, slug, geom: toEwkt(f.geometry) });
  }
  // Primero los nombres sin homónimos; los repetidos llevan la provincia en el slug.
  const munis = features('municipalities').filter((f) => f.geometry && CCAA_OF_PROVINCE[String(f.id).slice(0, 2)]);
  const nameCount = new Map<string, number>();
  for (const f of munis) {
    const s = slugify(splitName(f.properties.name).name);
    nameCount.set(s, (nameCount.get(s) ?? 0) + 1);
  }
  for (const f of munis) {
    const code = String(f.id);
    const { name, alt } = splitName(f.properties.name);
    const base = slugify(name) || code;
    const slug = (nameCount.get(base) ?? 0) > 1 ? uniqueSlug('municipio', `${base}-${provinceSlug.get(code.slice(0, 2)) ?? code}`, code) : uniqueSlug('municipio', base, code);
    rows.push({ level: 'municipio', ine_code: code, parent_code: code.slice(0, 2), name, name_alt: alt, slug, geom: toEwkt(f.geometry) });
  }
  const count = (l: RegionRow['level']) => rows.filter((r) => r.level === l).length;
  console.log(`IGN (es-atlas): ${count('comunidad')} comunidades, ${count('provincia')} provincias, ${count('municipio')} municipios.`);
  if (DRY_RUN) return;

  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(url, key, { auth: { persistSession: false } });

  // Por niveles: cada uno necesita los id de su nivel padre.
  const idOf = new Map<string, number>();
  for (const level of ['comunidad', 'provincia', 'municipio'] as const) {
    const batch = rows.filter((r) => r.level === level);
    for (let i = 0; i < batch.length; i += BATCH) {
      const chunk = batch.slice(i, i + BATCH).map(({ parent_code, ...r }) => ({ ...r, parent_id: parent_code ? (idOf.get(parent_code) ?? null) : null }));
      const { data, error } = await db.from('regions').upsert(chunk, { onConflict: 'ine_code' }).select('id,ine_code');
      if (error) throw new Error(`${level}: ${error.message}`);
      for (const r of data as { id: number; ine_code: string }[]) idOf.set(r.ine_code, r.id);
      process.stdout.write(`\r${level}: ${Math.min(i + BATCH, batch.length)}/${batch.length}   `);
    }
    process.stdout.write('\n');
  }

  const { data: assigned, error } = await db.rpc('assign_municipalities');
  if (error) throw new Error(`assign_municipalities: ${error.message} (¿falta la migración 20261215110000?)`);
  console.log(`Hecho: ${String(assigned)} lugares con municipio nuevo o corregido.`);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
