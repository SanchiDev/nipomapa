/**
 * Alta asistida de sitios: la parte determinista del comando /alta de Claude Code
 * (.claude/skills/alta/SKILL.md). Claude investiga y redacta un JSON; este script valida,
 * sitúa el lugar con fuentes abiertas, busca duplicados y lo guarda como PENDIENTE.
 *
 *   npm run alta -- --buscar "Pastelería Hanabusa, Madrid"   ¿existe ya? ¿está en OSM?
 *   npm run alta -- .altas/hanabusa.json                     simulación (no escribe nada)
 *   npm run alta -- .altas/hanabusa.json --guardar           guarda en /admin/pendientes
 *
 * Se ejecuta en Node, NUNCA en el Worker. Lee SUPABASE_URL (o PUBLIC_SUPABASE_URL) y
 * SUPABASE_SERVICE_ROLE_KEY de .env/.dev.vars; sin ellas la simulación compara solo con
 * los lugares publicados en nipomapa.es.
 */
import { readFile } from 'node:fs/promises';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { lngLat } from '../src/lib/geo.ts';
import { formatOpeningHours } from '../src/lib/opening-hours.ts';
import { sameName } from './lib/dedupe.ts';
import { duplicados, parecidos, revisar, slugLibre, SUBCATEGORIAS, type Existente, type Ficha } from './lib/alta.ts';
import { IGN_ATTRIBUTION, lookupOsm, pickPortal, portalQuery, searchOsm, searchPortals, toElement, type NominatimHit } from './lib/nominatim.ts';
import { ATTRIBUTION, fieldsFrom, slugify } from './lib/osm.ts';

const SITE = 'https://nipomapa.es';
/** Los mismos campos que protege /admin frente a una reimportación de OSM. */
const IMPORTABLE = ['name', 'primary_category_id', 'location', 'address_street', 'address_postcode', 'phone', 'website', 'opening_hours', 'wikidata_qid'];
const args = process.argv.slice(2);
const SAVE = args.includes('--guardar');

interface State {
  db: SupabaseClient | null;
  catId: Map<string, number>;
  places: Existente[];
  slugs: Set<string>;
  /** osm_id ya enlazado → lugar. */
  byOsm: Map<string, string>;
}

function connect(): SupabaseClient | null {
  const url = process.env['SUPABASE_URL'] ?? process.env['PUBLIC_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

async function pages<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

async function loadState(): Promise<State> {
  const db = connect();
  if (!db) {
    if (SAVE) throw new Error('Para --guardar hacen falta PUBLIC_SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY en .env.');
    return loadPublic();
  }
  type Row = { id: string; name: string; slug: string; status: string; location: string; municipality: { name: string } | null };
  const [cats, rows, sources] = await Promise.all([
    db.from('categories').select('id,slug').eq('is_active', true).not('parent_id', 'is', null),
    pages<Row>((a, b) => db.from('places').select('id,name,slug,status,location,municipality:regions(name)').order('id').range(a, b)),
    pages<{ place_id: string; external_id: string }>((a, b) => db.from('place_sources').select('place_id,external_id').eq('source', 'osm').order('id').range(a, b)),
  ]);
  if (cats.error) throw new Error(`categories: ${cats.error.message}`);
  const places = rows.flatMap((r): Existente[] => {
    const ll = lngLat(r.location);
    return ll ? [{ id: r.id, name: r.name, slug: r.slug, status: r.status, lon: ll[0], lat: ll[1], city: r.municipality?.name ?? null }] : [];
  });
  console.log(`Comparado con Supabase: ${rows.length} lugares en cualquier estado.`);
  return {
    db,
    catId: new Map((cats.data as { id: number; slug: string }[]).map((c) => [c.slug, c.id])),
    places,
    slugs: new Set(rows.map((r) => r.slug)),
    byOsm: new Map(sources.map((s) => [s.external_id, s.place_id])),
  };
}

/** Sin claves: el GeoJSON público del mapa (solo lo publicado). */
async function loadPublic(): Promise<State> {
  const res = await fetch(`${SITE}/api/map.geojson`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${SITE}/api/map.geojson: HTTP ${res.status}`);
  type Feature = { geometry: { coordinates: [number, number] }; properties: { n: string; s: string; m?: string } };
  const { features } = (await res.json()) as { features: Feature[] };
  console.log(`Comparado solo con los ${features.length} lugares publicados en ${SITE} (sin claves de Supabase).`);
  const places = features.map((f): Existente => ({
    id: null, name: f.properties.n, slug: f.properties.s, status: 'published',
    lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], city: f.properties.m ?? null,
  }));
  return { db: null, catId: new Map(SUBCATEGORIAS.map((s) => [s, 0])), places, slugs: new Set(places.map((p) => p.slug)), byOsm: new Map() };
}

interface Ubicacion {
  lat: number;
  lon: number;
  origen: string;
  attribution: string;
  /** Solo si el elemento de OSM es el propio sitio. */
  osm: { id: string; tags: Record<string, string> } | null;
  /** Código postal del portal del IGN. */
  postcode?: string | null;
}

function fromHit(h: NominatimHit, city: string): Ubicacion {
  const el = toElement(h);
  const id = `${h.osm_type}/${h.osm_id}`;
  return {
    lat: Number(h.lat),
    lon: Number(h.lon),
    origen: `OpenStreetMap ${id}${h.name ? ` («${h.name}»)` : ''}`,
    attribution: `NipoMapa · ubicación ${ATTRIBUTION}`,
    osm: { id, tags: { 'addr:city': city, ...(el.tags ?? {}) } },
  };
}

/** Sitio en OSM fijado → coordenadas propias → portal oficial del IGN. Nunca el centro de la calle. */
async function situar(f: Ficha): Promise<Ubicacion> {
  if (f.osm) {
    const [hit] = await lookupOsm(f.osm);
    if (!hit) throw new Error(`OSM no tiene ${f.osm}.`);
    if (hit.category === 'highway' || (hit.name && !sameName(f.name, hit.name))) {
      throw new Error(`${f.osm} es «${hit.name ?? hit.type}», no «${f.name}»: quita «osm» o fija el elemento correcto.`);
    }
    return fromHit(hit, f.ciudad);
  }
  if (f.coords) return { lat: f.coords.lat, lon: f.coords.lon, origen: `coordenadas propias (${f.coords.fuente})`, attribution: 'NipoMapa', osm: null };
  const query = f.address_street ? portalQuery(f.address_street, f.ciudad) : null;
  if (query && f.address_street) {
    const portal = pickPortal(await searchPortals(query), f.address_street, f.ciudad, f.address_postcode);
    if (portal) {
      return { lat: portal.lat, lon: portal.lng, origen: `portal oficial del IGN: ${portal.address}`, attribution: `NipoMapa · ubicación ${IGN_ATTRIBUTION}`, osm: null, postcode: portal.postalCode };
    }
  }
  throw new Error('Sin ubicación exacta: el portal no está en CartoCiudad. Revisa la dirección, fija «osm» o indica «coords» propias (nunca de Google).');
}

const link = (p: Existente): string => (p.id ? `${SITE}/admin/lugares/${p.id}` : `${SITE}/sitio/${p.slug}`);

async function buscar(text: string): Promise<void> {
  const cut = text.lastIndexOf(',');
  const name = (cut > 0 ? text.slice(0, cut) : text).trim();
  const city = cut > 0 ? text.slice(cut + 1).trim() : '';
  if (!name || !city) throw new Error('Uso: --buscar "Nombre, Ciudad"');
  const { places } = await loadState();
  const found = parecidos(name, city, places);
  console.log(found.length ? 'Fichas con un nombre parecido:' : 'Ninguna ficha con un nombre parecido.');
  for (const p of found) console.log(`  - ${p.name} (${p.city ?? 'municipio sin asignar'}, ${p.status}) ${link(p)}`);
  const hits = await searchOsm(`${name}, ${city}`);
  console.log(hits.length ? 'En OpenStreetMap:' : 'Sin resultados en OpenStreetMap.');
  for (const h of hits) console.log(`  - ${h.osm_type}/${h.osm_id} ${h.category}=${h.type} · ${h.display_name ?? h.name ?? ''}\n    ${JSON.stringify(h.extratags ?? {})}`);
}

/** Completa con OSM (o el código postal del portal del IGN) solo lo que quedó vacío. */
function completar(f: Ficha, u: Ubicacion): string[] {
  if (!u.osm) {
    if (f.address_postcode !== null || !u.postcode) return [];
    f.address_postcode = u.postcode;
    return ['address_postcode (IGN)'];
  }
  const tags = fieldsFrom(u.osm.tags, u.lon, u.lat);
  const filled: string[] = [];
  for (const k of ['name_ja', 'address_street', 'address_postcode', 'phone', 'website', 'opening_hours'] as const) {
    if (f[k] === null && tags[k] !== null) {
      f[k] = tags[k];
      filled.push(k);
    }
  }
  return filled;
}

function show(f: Ficha, u: Ubicacion, slug: string, filled: string[], notes: string[]): void {
  const line = (k: string, v: string | number | null) => console.log(`  ${k.padEnd(12)} ${v ?? '—'}`);
  line('Slug', slug);
  line('Japonés', f.name_ja);
  line('Categoría', f.category);
  line('Dirección', [f.address_street, f.address_postcode, f.ciudad].filter(Boolean).join(', '));
  line('Ubicación', `${u.lat.toFixed(6)}, ${u.lon.toFixed(6)} · ${u.origen}`);
  line('Teléfono', f.phone);
  line('Web', f.website);
  line('Horario', f.opening_hours);
  for (const h of formatOpeningHours(f.opening_hours) ?? []) line('', `${h.days}: ${h.hours}`);
  line('Precio', f.price_level ? '€'.repeat(f.price_level) : null);
  console.log(`  Resumen (${f.summary_es.length}):\n    ${f.summary_es}`);
  console.log(`  Descripción (${f.description_es.length}):\n    ${f.description_es.replace(/\n/g, '\n    ')}`);
  if (filled.length) console.log(`  Completado: ${filled.join(', ')}`);
  console.log('  Fuentes:');
  for (const s of f.fuentes) console.log(`    - ${s.url} (${s.campos.join(', ')})`);
  for (const n of notes) console.log(`  ⚠ ${n}`);
}

async function guardar(db: SupabaseClient, f: Ficha, u: Ubicacion, slug: string, categoryId: number, notes: string[]): Promise<string> {
  const qid = u.osm?.tags['wikidata'];
  const record: Record<string, unknown> = {
    name: f.name,
    slug,
    name_ja: f.name_ja,
    summary_es: f.summary_es,
    description_es: f.description_es,
    primary_category_id: categoryId,
    location: `SRID=4326;POINT(${u.lon} ${u.lat})`,
    address_street: f.address_street,
    address_postcode: f.address_postcode,
    phone: f.phone,
    website: f.website,
    opening_hours: f.opening_hours,
    price_level: f.price_level,
    wikidata_qid: qid && /^Q\d+$/.test(qid) ? qid : null,
  };
  const { data, error } = await db
    .from('places')
    .insert({
      ...record,
      status: 'pending', // nunca se publica solo: se revisa en /admin/pendientes
      operational_status: 'open',
      is_verified: false,
      locked_fields: IMPORTABLE.filter((k) => record[k] !== null),
    })
    .select('id')
    .single<{ id: string }>();
  if (error) throw new Error(`No se pudo guardar: ${error.message}`);

  const now = new Date().toISOString();
  const rows = [
    {
      place_id: data.id, source: 'manual', external_id: `alta/${slug}`, license: 'propia', attribution: u.attribution,
      source_url: f.fuentes[0]?.url ?? null, fields: Object.keys(record).filter((k) => record[k] !== null),
      raw: { 'addr:city': f.ciudad, ubicacion: u.origen, fuentes: f.fuentes, avisos: notes }, last_seen_at: now,
    },
    ...(u.osm
      ? [{
          place_id: data.id, source: 'osm', external_id: u.osm.id, license: 'ODbL-1.0', attribution: ATTRIBUTION,
          source_url: `https://www.openstreetmap.org/${u.osm.id}`, fields: ['location'], raw: u.osm.tags, last_seen_at: now,
        }]
      : []),
  ];
  const results = [
    await db.from('place_categories').insert({ place_id: data.id, category_id: categoryId }),
    await db.from('place_sources').insert(rows),
  ];
  const failed = results.find((r) => r.error)?.error;
  if (failed) {
    // Sin procedencia no queda a medias: se retira el lugar que se acaba de crear.
    const undo = await db.from('places').delete().eq('id', data.id);
    throw new Error(`No se pudo guardar la procedencia: ${failed.message}${undo.error ? ` (y quedó a medias: ${SITE}/admin/lugares/${data.id})` : ''}`);
  }
  return data.id;
}

async function procesar(input: unknown, state: State): Promise<boolean> {
  const { ficha, errores, avisos } = revisar(input, [...state.catId.keys()]);
  console.log(`\n■ ${ficha?.name || '(sin nombre)'}`);
  if (!ficha || errores.length) {
    for (const e of errores) console.log(`  ✗ ${e}`);
    return false;
  }
  let u: Ubicacion;
  try {
    u = await situar(ficha);
  } catch (err) {
    console.log(`  ✗ ${err instanceof Error ? err.message : String(err)}`);
    return false;
  }
  const filled = completar(ficha, u);
  const { seguros, posibles } = duplicados(ficha.name, u.lon, u.lat, state.places);
  const linked = u.osm ? state.byOsm.get(u.osm.id) : undefined;
  const base = slugify(ficha.name);
  const slug = slugLibre(base, slugify(ficha.ciudad), state.slugs);
  const notes = [
    ...ficha.avisos,
    ...avisos,
    ...posibles.map((p) => `Posible duplicado a ${Math.round(p.distance)} m: ${p.name} (${p.status}) ${link(p)}`),
  ];
  show(ficha, u, slug, filled, notes);
  if (linked || seguros.length) {
    for (const p of seguros) console.log(`  ✗ Ya existe a ${Math.round(p.distance)} m: ${p.name} (${p.status}) ${link(p)}`);
    if (linked && !seguros.some((p) => p.id === linked)) console.log(`  ✗ Ese elemento de OSM ya está enlazado: ${SITE}/admin/lugares/${linked}`);
    console.log('  No se guarda.');
    return !SAVE;
  }
  if (!SAVE) {
    console.log('  ✓ Lista para guardar (simulación: no se ha escrito nada).');
    return true;
  }
  const id = await guardar(state.db!, ficha, u, slug, state.catId.get(ficha.category)!, notes);
  state.slugs.add(slug);
  state.places.push({ id, name: ficha.name, slug, status: 'pending', lon: u.lon, lat: u.lat, city: ficha.ciudad });
  if (u.osm) state.byOsm.set(u.osm.id, id);
  console.log(`  ✓ Guardada como pendiente: ${SITE}/admin/lugares/${id}`);
  return true;
}

async function main(): Promise<void> {
  const search = args.indexOf('--buscar');
  if (search >= 0) return buscar(args[search + 1] ?? '');
  const files = args.filter((a) => !a.startsWith('--'));
  if (!files.length) throw new Error('Uso: npm run alta -- <ficha.json> [--guardar]  |  npm run alta -- --buscar "Nombre, Ciudad"');
  const inputs: unknown[] = [];
  for (const file of files) {
    const json = JSON.parse(await readFile(file, 'utf8')) as unknown;
    inputs.push(...(Array.isArray(json) ? json : [json]));
  }
  const state = await loadState();
  let failed = 0;
  for (const input of inputs) {
    try {
      if (!(await procesar(input, state))) failed++;
    } catch (err) {
      failed++;
      console.log(`  ✗ ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  if (failed) {
    console.log(`\n${failed} de ${inputs.length} sin guardar.`);
    process.exitCode = 1;
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
