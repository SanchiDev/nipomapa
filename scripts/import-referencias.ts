/**
 * Alta/actualización de los espacios culturales de referencia (scripts/data/referencias-cultura.ts).
 *
 * Se ejecuta en Node, NUNCA en el Worker:
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run import:referencias [-- --dry-run] [--nominatim]
 *
 * - Coordenadas de OSM vía Overpass; si Overpass falla (o con --nominatim), vía Nominatim
 *   (el buscador oficial de OSM: mismos datos, 1 petición por segundo como pide su política).
 * - Las coordenadas salen de OpenStreetMap (Overpass): nunca se escriben a mano.
 * - Idempotente. Clave: place_sources (manual, 'referencia/<key>'). Si el sitio ya existe
 *   (importado de OSM o dado de alta a mano a < 60 m con el mismo nombre), se completa
 *   ese lugar en vez de crear otro.
 * - No pisa ediciones manuales: respeta locked_fields. Fija la categoría curada
 *   (añade 'primary_category_id' a locked_fields) para que una reimportación OSM no la cambie.
 * - Los lugares quedan publicados y verificados (is_verified = true).
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ATTRIBUTION, fetchOverpass, findDuplicate, normName, type OsmElement } from './lib/osm.ts';
import { REFERENCIAS, type Referencia } from './data/referencias-cultura.ts';

const DRY_RUN = process.argv.includes('--dry-run');
/** --nominatim: no intenta Overpass (p. ej. si está caído) y busca directamente en Nominatim. */
const ONLY_NOMINATIM = process.argv.includes('--nominatim');
/** Elementos que comparten nombre pero no son el sitio (calles, paradas, rutas…). */
const NOT_A_PLACE = ['highway', 'public_transport', 'railway', 'route', 'boundary', 'waterway'];

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function query(ref: Referencia): string {
  if (ref.osm) {
    const [type, id] = ref.osm.split('/');
    return `[out:json][timeout:60];${type}(${id});out center tags;`;
  }
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return `[out:json][timeout:60];
area["boundary"="administrative"]["admin_level"="8"]["name"~"${esc(ref.municipio)}"]->.a;
nwr["name"~"${esc(ref.match)}",i](area.a);
out center tags;`;
}

/** Puntuación del candidato; null = descartado. */
function score(ref: Referencia, el: OsmElement): number | null {
  const tags = el.tags ?? {};
  if (NOT_A_PLACE.some((k) => tags[k] !== undefined) || tags['type'] === 'route') return null;
  if ((el.lat ?? el.center?.lat) === undefined) return null;
  let s = 0;
  const street = tags['addr:street'];
  if (ref.street && street) {
    if (!normName(street).includes(normName(ref.street))) return null;
    s += 3;
  }
  const garden = tags['leisure'] === 'garden' || tags['leisure'] === 'park';
  if (ref.category === 'jardines-japoneses' || ref.category === 'parques') s += garden ? 3 : -2;
  else if (tags['building'] || tags['amenity'] || tags['office'] || tags['tourism']) s += 1;
  const osmName = normName(tags['name'] ?? '');
  const refName = normName(ref.name);
  if (osmName && (osmName === refName || refName.includes(osmName) || osmName.includes(refName))) s += 2;
  if (el.type !== 'node') s += 1;
  return s;
}

interface NominatimHit {
  osm_type: 'node' | 'way' | 'relation';
  osm_id: number;
  lat: string;
  lon: string;
  category: string;
  type: string;
  name?: string;
  address?: Record<string, string>;
  extratags?: Record<string, string> | null;
}

/** Busca en Nominatim por nombre y, si no hay nada, por dirección. */
async function fetchNominatim(ref: Referencia): Promise<OsmElement[]> {
  const clean = (t: string) => t.replace(/\s*\(.*?\)/g, '').split(',')[0]!.trim();
  const queries = [`${clean(ref.name)}, ${ref.ciudad}`];
  if (ref.address_street) queries.push(`${clean(ref.address_street)}, ${ref.address_postcode ?? ''} ${ref.ciudad}`);
  for (const q of queries) {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({ q, format: 'jsonv2', countrycodes: 'es', limit: '10', addressdetails: '1', extratags: '1' }).toString();
    const res = await fetch(url, { headers: { 'User-Agent': 'NipoMapa-importer/0.1', 'Accept-Language': 'es' }, signal: AbortSignal.timeout(30_000) });
    await sleep(1100);
    if (!res.ok) throw new Error(`Nominatim: HTTP ${res.status}`);
    const hits = (await res.json()) as NominatimHit[];
    if (hits.length) {
      return hits.map((h) => ({
        type: h.osm_type,
        id: h.osm_id,
        lat: Number(h.lat),
        lon: Number(h.lon),
        tags: {
          ...(h.extratags ?? {}),
          [h.category]: h.type,
          ...(h.name ? { name: h.name } : {}),
          ...(h.address?.['road'] ? { 'addr:street': h.address['road'] } : {}),
        },
      }));
    }
  }
  return [];
}

async function candidates(ref: Referencia): Promise<OsmElement[]> {
  if (!ONLY_NOMINATIM) {
    try {
      return await fetchOverpass(query(ref));
    } catch (err) {
      console.warn(`Overpass no responde (${err instanceof Error ? err.message.split('\n')[0] : err}); pruebo con Nominatim.`);
    }
  }
  return fetchNominatim(ref);
}

async function locate(ref: Referencia): Promise<OsmElement | null> {
  const elements = await candidates(ref);
  const ranked = elements
    .map((el) => ({ el, s: score(ref, el) }))
    .filter((c): c is { el: OsmElement; s: number } => c.s !== null)
    .sort((a, b) => b.s - a.s);
  const [best, second] = ranked;
  if (!best) {
    console.warn(`✗ ${ref.key}: sin candidatos en OSM. Revisa 'match'/'municipio' o fija 'osm'.`);
    return null;
  }
  if (!ref.osm && second && second.s === best.s) {
    console.warn(`✗ ${ref.key}: varios candidatos empatados; fija 'osm' en referencias-cultura.ts:`);
    for (const c of ranked.filter((r) => r.s === best.s)) {
      console.warn(`    ${c.el.type}/${c.el.id}  ${c.el.tags?.['name'] ?? ''}  ${c.el.tags?.['addr:street'] ?? ''}`);
    }
    return null;
  }
  return best.el;
}

async function placeFor(db: SupabaseClient, ref: Referencia, el: OsmElement, lon: number, lat: number): Promise<string | null> {
  const bySource = async (source: string, externalId: string) =>
    (await db.from('place_sources').select('place_id').eq('source', source).eq('external_id', externalId).maybeSingle<{ place_id: string }>()).data
      ?.place_id ?? null;
  return (
    (await bySource('manual', `referencia/${ref.key}`)) ??
    (await bySource('osm', `${el.type}/${el.id}`)) ??
    (await findDuplicate(db, ref.name, lon, lat)) ??
    (el.tags?.['name'] ? await findDuplicate(db, el.tags['name'], lon, lat) : null)
  );
}

async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(url, key, { auth: { persistSession: false } });

  const { data: cats, error: catErr } = await db.from('categories').select('id,slug');
  if (catErr) throw catErr;
  const catId = new Map((cats as { id: number; slug: string }[]).map((c) => [c.slug, c.id]));

  const stats = { inserted: 0, updated: 0, skipped: 0 };
  for (const ref of REFERENCIAS) {
    const categoryId = catId.get(ref.category);
    if (categoryId === undefined) throw new Error(`No existe la categoría ${ref.category}: ejecuta antes las migraciones.`);

    const el = await locate(ref);
    await sleep(1500); // cortesía con Overpass
    const lat = el?.lat ?? el?.center?.lat;
    const lon = el?.lon ?? el?.center?.lon;
    if (!el || lat === undefined || lon === undefined) {
      stats.skipped++;
      continue;
    }
    const osmId = `${el.type}/${el.id}`;
    const existingId = await placeFor(db, ref, el, lon, lat);
    console.log(`${existingId ? '↻' : '+'} ${ref.key} ← ${osmId} (${lat.toFixed(5)}, ${lon.toFixed(5)}) ${el.tags?.['name'] ?? ''}`);
    if (DRY_RUN) continue;

    const fields: Record<string, unknown> = {
      name: ref.name,
      name_ja: ref.name_ja ?? null,
      summary_es: ref.summary_es,
      location: `SRID=4326;POINT(${lon} ${lat})`,
      address_street: ref.address_street ?? null,
      address_postcode: ref.address_postcode ?? null,
      website: ref.website ?? null,
      primary_category_id: categoryId,
    };

    let placeId: string;
    if (existingId) {
      const { data: place } = await db.from('places').select('locked_fields').eq('id', existingId).single<{ locked_fields: string[] }>();
      const locked = new Set(place?.locked_fields ?? []);
      const patch = Object.fromEntries(Object.entries(fields).filter(([k, v]) => v !== null && !locked.has(k)));
      patch['is_verified'] = true;
      patch['locked_fields'] = [...new Set([...locked, 'primary_category_id'])];
      const { error } = await db.from('places').update(patch).eq('id', existingId);
      if (error) {
        console.warn(ref.key, error.message);
        continue;
      }
      placeId = existingId;
      stats.updated++;
    } else {
      const { data: inserted, error } = await db
        .from('places')
        .insert({ ...fields, slug: ref.key, status: 'published', operational_status: 'open', is_verified: true, locked_fields: ['primary_category_id'] })
        .select('id')
        .single<{ id: string }>();
      if (error) {
        console.warn(ref.key, error.message);
        continue;
      }
      placeId = inserted.id;
      stats.inserted++;
    }

    // Categoría efectiva (la manual manda si estaba fijada).
    const { data: now } = await db.from('places').select('primary_category_id').eq('id', placeId).single<{ primary_category_id: number }>();
    if (now) {
      await db.from('place_categories').delete().eq('place_id', placeId).neq('category_id', now.primary_category_id);
      await db.from('place_categories').upsert({ place_id: placeId, category_id: now.primary_category_id }, { ignoreDuplicates: true });
    }

    await db.from('place_sources').upsert(
      {
        place_id: placeId,
        source: 'manual',
        external_id: `referencia/${ref.key}`,
        license: 'propia',
        attribution: `NipoMapa · coordenadas ${ATTRIBUTION}`,
        source_url: ref.website ?? `https://www.openstreetmap.org/${osmId}`,
        fields: Object.keys(fields),
        raw: { osm: osmId, fuente: ref.fuente, ...(el.tags ?? {}) },
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: 'source,external_id' },
    );
  }

  await db.rpc('refresh_region_counts').then(() => undefined, () => undefined);
  console.log('Hecho:', stats);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
