/**
 * Parte determinista del comando /descubrir de Claude Code (.claude/skills/descubrir/SKILL.md).
 * SOLO LEE: nunca escribe en la base de datos. Lo que Álvaro elija se guarda con npm run alta.
 *
 *   npm run descubrir -- --huecos                          páginas de /explorar a un sitio de abrirse
 *   npm run descubrir -- --zona "Navarra" [--tema cultura] fichas que ya hay, en cualquier estado
 *   npm run descubrir -- --cruzar "Kiro Sushi, Logroño" …  ¿ya existe alguna?
 *
 * Cruza siempre con todos los estados (publicados, pendientes, archivados y cerrados), así que
 * necesita SUPABASE_SERVICE_ROLE_KEY. Sin ella se para, salvo con --solo-publicados.
 */
import { loadCategories } from '../src/lib/categories.ts';
import { MIN_PLACES } from '../src/lib/explore.ts';
import { connect, exigirClaves, pages, SITE } from './lib/db.ts';
import { cruzar, cuenta, deZona, estado, huecos, type Hueco, type Sitio } from './lib/huecos.ts';

const args = process.argv.slice(2);

async function load(): Promise<Sitio[]> {
  const db = connect();
  if (!db) {
    exigirClaves(args);
    return loadPublic();
  }
  type Row = {
    id: string; name: string; slug: string; status: string; operational_status: string; address_street: string | null;
    primary_category_id: number; municipality: { name: string; parent: { name: string } | null } | null;
  };
  const [tree, rows] = await Promise.all([
    loadCategories(db),
    pages<Row>((a, b) =>
      db
        .from('places')
        .select('id,name,slug,status,operational_status,address_street,primary_category_id,municipality:regions!municipality_id(name,parent:parent_id(name))')
        .order('id')
        .range(a, b)),
  ]);
  console.log(`Base de datos completa: ${rows.length} fichas en cualquier estado.`);
  const lost = rows.filter((r) => !r.municipality?.parent).length;
  if (lost) console.log(`⚠ ${lost} sin provincia asignada: no salen en --huecos ni en --zona (sí en --cruzar).`);
  return rows.map((r) => {
    const category = tree.byId.get(r.primary_category_id)?.slug ?? '?';
    return {
      id: r.id, name: r.name, slug: r.slug, status: r.status, operational: r.operational_status, street: r.address_street,
      province: r.municipality?.parent?.name ?? null, city: r.municipality?.name ?? null, category, root: tree.rootSlugOf[category] ?? category,
    };
  });
}

/** Con --solo-publicados y sin claves: el GeoJSON público del mapa. */
async function loadPublic(): Promise<Sitio[]> {
  const res = await fetch(`${SITE}/api/map.geojson`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${SITE}/api/map.geojson: HTTP ${res.status}`);
  type Props = { n: string; s: string; c: string; r: string; p?: string; m?: string; a?: string };
  const { features } = (await res.json()) as { features: { properties: Props }[] };
  console.log(`⚠ CRUCE INCOMPLETO: sin claves de Supabase solo veo los ${features.length} publicados. Faltan pendientes, archivados y cerrados.`);
  return features.map(({ properties: f }) => ({
    id: null, name: f.n, slug: f.s, status: 'published', operational: 'open', street: f.a ?? null,
    province: f.p ?? null, city: f.m ?? null, category: f.c, root: f.r,
  }));
}

const link = (s: Sitio): string => (s.id ? `${SITE}/admin/lugares/${s.id}` : `${SITE}/sitio/${s.slug}`);
const names = (list: Sitio[]): string => list.map((s) => s.name).join(', ');

function showHuecos(sitios: Sitio[]): void {
  const all = huecos(sitios);
  const titles: Record<Hueco['nivel'], string> = {
    provincia: 'Provincias sin página',
    rama: 'Ramas sin página',
    subcategoria: 'Subcategorías sin página',
  };
  console.log(`\nPáginas de /explorar que se abren con 1 sitio más (mínimo ${MIN_PLACES}).`);
  for (const nivel of ['provincia', 'rama', 'subcategoria'] as const) {
    const list = all.filter((h) => h.nivel === nivel);
    console.log(`\n${titles[nivel]} (${list.length})`);
    for (const h of list) {
      console.log(`  - ${h.province}${h.category ? ` · ${h.category}` : ''}: ${names(h.actuales)}`);
      if (h.pendientes.length) console.log(`      ya hay pendientes que la abrirían al publicarse: ${names(h.pendientes)}`);
    }
  }
}

function showZona(zona: string, tema: string | null, sitios: Sitio[]): void {
  if (tema && !sitios.some((s) => s.root === tema || s.category === tema)) {
    throw new Error(`Tema «${tema}» desconocido. Válidos: ${[...new Set(sitios.flatMap((s) => [s.root, s.category]))].sort().join(', ')}.`);
  }
  const found = deZona(zona, sitios, tema);
  const filter = tema ? ` · ${tema}` : '';
  if (!found.length) {
    console.log(`\nNinguna ficha en «${zona}»${filter}. Si es un municipio, prueba con su provincia: algunos constan con otro nombre (Pamplona es «Iruña»).`);
    return;
  }
  console.log(`\n${zona}${filter}: ${found.length} fichas, ${found.filter(cuenta).length} publicadas y abiertas.`);
  for (const s of found) console.log(`  - [${estado(s)}] ${s.name} · ${s.category} · ${[s.street, s.city].filter(Boolean).join(', ') || 'sin dirección'}`);
}

function showCruce(queries: string[], sitios: Sitio[]): void {
  for (const q of queries) {
    const cut = q.lastIndexOf(',');
    const name = q.slice(0, cut).trim();
    const city = q.slice(cut + 1).trim();
    if (cut < 1 || !name || !city) throw new Error(`«${q}»: usa "Nombre, Ciudad".`);
    const { zona, aqui, fuera } = cruzar(name, city, sitios);
    console.log(`\n■ ${name} (${city}): ${aqui.length || fuera.length ? '' : 'ninguna ficha con ese nombre'}`);
    if (!zona) console.log(`  ⚠ Ninguna ficha en «${city}», así que comparo con toda España. Con la provincia sale más limpio: "${name}, Provincia".`);
    const list = (title: string, found: Sitio[]) => {
      if (found.length) console.log(`  ${title}:`);
      for (const s of found.slice(0, 10)) console.log(`  - [${estado(s)}] ${s.name} · ${s.city ?? 'municipio sin asignar'} · ${link(s)}`);
      if (found.length > 10) console.log(`  … y ${found.length - 10} más.`);
    };
    list(zona ? 'En su provincia, con nombre parecido' : 'Con nombre parecido', aqui);
    list('En otras provincias, con el mismo nombre', fuera);
  }
}

const value = (flag: string): string | null => {
  const i = args.indexOf(flag);
  const v = i >= 0 ? args[i + 1] : undefined;
  return v && !v.startsWith('--') ? v : null;
};

async function main(): Promise<void> {
  const zona = value('--zona');
  const cruce = args.includes('--cruzar') ? args.slice(args.indexOf('--cruzar') + 1).filter((a) => !a.startsWith('--')) : [];
  if (args.includes('--huecos')) return showHuecos(await load());
  if (zona) return showZona(zona, value('--tema'), await load());
  if (cruce.length) return showCruce(cruce, await load());
  throw new Error('Uso: npm run descubrir -- --huecos  |  --zona "Provincia o municipio" [--tema categoria]  |  --cruzar "Nombre, Ciudad" ["Otro, Ciudad" …]');
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
