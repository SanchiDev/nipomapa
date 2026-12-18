/**
 * Genera las tarjetas para compartir de cada sitio (las que enseñan WhatsApp, Telegram, X…)
 * y las sube a R2. Se ejecuta en el PC de Álvaro, como carto:webp o auditar:calidad.
 *
 *   npm run og:generar                    # genera y sube sólo las que faltan o han cambiado
 *   npm run og:generar -- --dry-run       # cuenta y genera los PNG en .cache-og/, sin subir nada
 *   npm run og:generar -- --limite=20     # sólo los 20 primeros (para probar)
 *   npm run og:generar -- --todas         # vuelve a subir todas, aunque ya constaran como subidas
 *
 * Por qué aquí y no en el Worker: dibujar una tarjeta cuesta ~0,5 s de CPU y el plan gratuito
 * de Workers corta a los 10 ms, así que /og/sitio/<slug>.png nunca llegaba a guardarla y
 * siempre respondía con la tarjeta general. El endpoint sigue igual: busca en R2
 * og/sitio/<slug>-<huella>.png y, si está, la sirve.
 *
 * La huella sale de los datos de la tarjeta (buildPlaceShare, el mismo código que usa la web),
 * así que al cambiar el nombre, la categoría o el municipio de un sitio cambia la clave y este
 * script la vuelve a generar en la siguiente pasada. Conviene pasarlo tras cada importación
 * o tanda de cambios en /admin (si no, ese sitio se comparte con la tarjeta general).
 *
 * Credenciales: PUBLIC_SUPABASE_URL y PUBLIC_SUPABASE_ANON_KEY (de .env; lee sólo lo público,
 * igual que la web). Subida con `wrangler r2 object put --remote`: hace falta `wrangler login`
 * (la misma sesión que para desplegar). Las claves ya subidas se apuntan en
 * .cache-og/subidas.json para no repetirlas.
 */
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { loadCategories } from '../src/lib/categories.ts';
import { buildPlaceShare, type PlaceShare } from '../src/lib/og-place.ts';
import { initOgRenderer, renderOgCard } from '../src/lib/og-render.ts';
import type { Place, Region } from '../src/lib/types.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE = join(ROOT, '.cache-og');
const PNG_DIR = join(CACHE, 'png');
const MANIFEST = join(CACHE, 'subidas.json');
/** Mismo bucket que el binding IMAGES de wrangler.jsonc. */
const BUCKET = 'nipomapa-images';
/** Subidas en paralelo (cada una es un proceso de wrangler). */
const UPLOADS_AT_ONCE = 6;

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const ALL = args.includes('--todas');
const LIMIT = Number(args.find((a) => a.startsWith('--limite='))?.split('=')[1] ?? 0) || Infinity;

type SharePlace = Pick<Place, 'id' | 'slug' | 'name' | 'summary_es' | 'primary_category_id' | 'municipality_id' | 'is_verified' | 'operational_status'>;

/** Los sitios públicos (la RLS de anon deja ver los mismos que la web), en páginas de 1.000. */
async function loadPlaces(db: SupabaseClient): Promise<SharePlace[]> {
  const out: SharePlace[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from('places')
      .select('id,slug,name,summary_es,primary_category_id,municipality_id,is_verified,operational_status')
      .order('slug')
      .range(from, from + 999)
      .overrideTypes<SharePlace[], { merge: false }>();
    if (error) throw new Error(`No se pudieron cargar los sitios: ${error.message}`);
    out.push(...(data ?? []));
    if (!data || data.length < 1000) return out;
  }
}

async function loadRegions(db: SupabaseClient, ids: Iterable<number>): Promise<Map<number, Region>> {
  const list = [...new Set(ids)];
  const map = new Map<number, Region>();
  for (let i = 0; i < list.length; i += 200) {
    const { data, error } = await db.from('regions').select('id,name,slug,parent_id').in('id', list.slice(i, i + 200)).overrideTypes<Region[], { merge: false }>();
    if (error) throw new Error(`No se pudieron cargar los municipios: ${error.message}`);
    for (const r of data ?? []) map.set(r.id, r);
  }
  return map;
}

/**
 * resvg da PNG de 24 bits de ~450 KB; WhatsApp deja de enseñar imágenes grandes (a partir
 * de ~300 KB falla a menudo). Con paleta de 256 colores quedan en ~130 KB sin diferencia
 * visible. sharp ya viene con Astro (lo usa también carto:webp); sin él, se sube tal cual.
 */
type Sharp = (input: Uint8Array) => { png: (o: Record<string, unknown>) => { toBuffer: () => Promise<Buffer> } };
let sharp: Sharp | null | undefined;
async function compress(png: Uint8Array): Promise<Uint8Array> {
  if (sharp === undefined) sharp = await import('sharp').then((m) => m.default as unknown as Sharp).catch(() => null);
  if (!sharp) return png;
  return sharp(png).png({ palette: true, quality: 90, effort: 8, compressionLevel: 9 }).toBuffer();
}

const run = promisify(execFile);
const WRANGLER = join(ROOT, 'node_modules', 'wrangler', 'bin', 'wrangler.js');

/** Sube un PNG con wrangler (node + su script: funciona igual en Windows que en Linux). */
async function upload(key: string, file: string): Promise<void> {
  await run(
    process.execPath,
    [WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${key}`, '--file', file, '--remote', '--content-type', 'image/png', '--cache-control', 'public, max-age=31536000, immutable'],
    { cwd: ROOT, maxBuffer: 4 * 1024 * 1024 },
  );
}

async function main(): Promise<void> {
  const url = process.env['PUBLIC_SUPABASE_URL'] || process.env['SUPABASE_URL'];
  const key = process.env['PUBLIC_SUPABASE_ANON_KEY'];
  if (!url || !key) throw new Error('Faltan PUBLIC_SUPABASE_URL y PUBLIC_SUPABASE_ANON_KEY (en el entorno o en .env)');
  const db = createClient(url, key, { auth: { persistSession: false } });

  mkdirSync(PNG_DIR, { recursive: true });
  const uploaded = new Set<string>(existsSync(MANIFEST) ? (JSON.parse(readFileSync(MANIFEST, 'utf8')) as string[]) : []);
  const saveManifest = (): void => writeFileSync(MANIFEST, JSON.stringify([...uploaded].sort(), null, 1));

  const [tree, places] = await Promise.all([loadCategories(db), loadPlaces(db)]);
  const municipalities = await loadRegions(db, places.flatMap((p) => (p.municipality_id === null ? [] : [p.municipality_id])));
  const provinces = await loadRegions(db, [...municipalities.values()].flatMap((m) => (m.parent_id === null ? [] : [m.parent_id])));

  const shares: PlaceShare[] = [];
  for (const place of places) {
    const category = tree.byId.get(place.primary_category_id);
    if (!category) continue;
    const root = tree.bySlug.get(tree.rootSlugOf[category.slug] ?? category.slug) ?? category;
    const municipality = place.municipality_id === null ? null : municipalities.get(place.municipality_id) ?? null;
    const province = municipality?.parent_id ? provinces.get(municipality.parent_id) ?? null : null;
    shares.push(await buildPlaceShare({ place: place as Place, category, root, municipality, province }));
  }

  const r2Key = (s: PlaceShare): string => `og/sitio/${s.slug}-${s.version}.png`;
  const pending = shares.filter((s) => ALL || !uploaded.has(r2Key(s))).slice(0, LIMIT);
  console.log(`${shares.length} sitios públicos · ${shares.length - pending.length} tarjetas ya subidas · ${pending.length} por generar${DRY_RUN ? ' (simulación: no se sube nada)' : ''}`);
  if (pending.length === 0) return;

  const require = createRequire(import.meta.url);
  await initOgRenderer(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));

  let done = 0;
  let failed = 0;
  const queue = [...pending];
  const started = Date.now();
  // Se dibuja una a una (resvg usa un solo hilo) y se suben en paralelo mientras tanto.
  const inFlight = new Set<Promise<void>>();
  for (const share of queue) {
    const key = r2Key(share);
    const file = join(PNG_DIR, `${share.slug}-${share.version}.png`);
    if (!existsSync(file)) writeFileSync(file, await compress(await renderOgCard(share.card)));
    if (DRY_RUN) {
      done++;
      continue;
    }
    const job = upload(key, file)
      .then(() => {
        uploaded.add(key);
        done++;
        if (done % 25 === 0) {
          saveManifest();
          const secs = Math.round((Date.now() - started) / 1000);
          console.log(`  ${done}/${pending.length} subidas (${secs} s)`);
        }
      })
      .catch((err: unknown) => {
        failed++;
        const msg = err instanceof Error ? err.message.split('\n').slice(-3).join(' ') : String(err);
        console.error(`  ✗ ${share.slug}: ${msg}`);
      })
      .finally(() => inFlight.delete(job));
    inFlight.add(job);
    if (inFlight.size >= UPLOADS_AT_ONCE) await Promise.race(inFlight);
  }
  await Promise.all(inFlight);
  if (!DRY_RUN) saveManifest();

  console.log(DRY_RUN ? `Generadas ${done} tarjetas en ${PNG_DIR}` : `Subidas ${done} tarjetas${failed ? ` · ${failed} fallidas (vuelve a ejecutarlo: sólo repite las que faltan)` : ''}`);
  if (failed && failed === pending.length) console.error('¿Has hecho `npx wrangler login`?');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
