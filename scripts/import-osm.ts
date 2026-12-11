/**
 * Importación inicial/periódica desde OpenStreetMap (Overpass) para toda España.
 *
 * Se ejecuta en Node (local o GitHub Actions), NUNCA en el Worker.
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run import:osm [-- --dry-run]
 *
 * - Lugares nuevos: se publican como base amplia (is_verified = false).
 * - Lugares existentes: sólo se actualizan los campos que no estén en locked_fields.
 * - Antes de crear uno nuevo se busca un lugar ya publicado a menos de 60 m con el
 *   mismo nombre (p. ej. dado de alta a mano): si existe, sólo se le enlaza la fuente
 *   OSM, sin tocar sus datos, para no duplicarlo.
 * - Cada lugar guarda su procedencia en place_sources (licencia ODbL + etiquetas brutas).
 */
import { createClient } from '@supabase/supabase-js';
import { ATTRIBUTION, fetchOverpass, fieldsFrom, findDuplicate, slugify } from './lib/osm.ts';

const DRY_RUN = process.argv.includes('--dry-run');

/** Nombre que delata relación con Japón (para etiquetas OSM genéricas). */
const JP_NAME = 'jap[oó]n|japon[eé]s|japonesa|japan|nippon|nihon|washi|origami|kokeshi|matcha';
/** Dulces japoneses (cuisine o nombre de pastelerías, cafeterías y heladerías). */
const SWEETS = 'mochi|taiyaki|dorayaki|wagashi|dango|daifuku|castella|kasutera|melon ?pan';
/** Karaoke con temática japonesa: no se importa cualquier karaoke de España. */
const KARAOKE_JP = `${JP_NAME}|tokyo|t[oō]ky[oō]|osaka|kyoto|shibuya|shinjuku|akihabara|akiba|harajuku|ginza|anime|manga|otaku|kawaii|sakura|neko|j-?pop|karaoke box|カラオケ`;

const QUERY = `
[out:json][timeout:300];
area["ISO3166-1"="ES"][admin_level=2]->.es;
(
  // Gastronomía
  nwr["amenity"~"^(restaurant|fast_food|cafe)$"]["cuisine"~"japanese|sushi|ramen|udon|soba|izakaya|teppanyaki|yakitori|okonomiyaki|tonkatsu|matcha",i](area.es);
  nwr["shop"~"^(confectionery|pastry|bakery)$"]["cuisine"~"japanese|${SWEETS}",i](area.es);
  nwr["shop"~"^(confectionery|pastry|bakery)$"]["name"~"${JP_NAME}|${SWEETS}",i](area.es);
  nwr["amenity"~"^(cafe|ice_cream)$"]["cuisine"~"${SWEETS}",i](area.es);
  nwr["amenity"~"^(cafe|ice_cream)$"]["name"~"${SWEETS}",i](area.es);
  nwr["shop"="tea"]["name"~"${JP_NAME}",i](area.es);
  // Tiendas y Ocio
  nwr["shop"="anime"](area.es);
  nwr["shop"="books"]["books"~"comic|manga",i](area.es);
  nwr["shop"="books"]["name"~"${JP_NAME}|manga",i](area.es);
  nwr["shop"~"^(supermarket|convenience)$"]["origin"~"asian|japanese",i](area.es);
  nwr["shop"~"^(pottery|stationery|craft|gift|art)$"]["name"~"${JP_NAME}",i](area.es);
  nwr["amenity"="karaoke_box"]["name"~"${KARAOKE_JP}",i](area.es);
  nwr["leisure"="karaoke_box"]["name"~"${KARAOKE_JP}",i](area.es);
  nwr["amenity"~"^(karaoke_box|bar|pub|nightclub)$"]["cuisine"~"japanese",i]["karaoke"~"^(yes|only)$"](area.es);
  nwr["amenity"="karaoke_box"]["cuisine"~"japanese",i](area.es);
  nwr["amenity"~"^(bar|pub|nightclub)$"]["karaoke"~"^(yes|only)$"]["name"~"${KARAOKE_JP}",i](area.es);
  // Cultura y Tradición
  nwr["sport"~"^(judo|aikido|kendo|karate|kyudo|iaido|jujitsu|sumo)$"](area.es);
  nwr["tourism"~"^(museum|gallery)$"]["name"~"${JP_NAME}|oriental",i](area.es);
  nwr["amenity"~"^(arts_centre|community_centre)$"]["name"~"${JP_NAME}",i](area.es);
  nwr["club"]["name"~"${JP_NAME}",i](area.es);
  nwr["amenity"="cultural_centre"]["name"~"${JP_NAME}",i](area.es);
  nwr["office"~"^(association|foundation|ngo)$"]["name"~"${JP_NAME}",i](area.es);
  // Jardines y Naturaleza
  nwr["leisure"="garden"]["garden:style"="japanese"](area.es);
  nwr["leisure"="park"]["name"~"${JP_NAME}",i](area.es);
  // Instituciones
  nwr["office"="diplomatic"]["country"="JP"](area.es);
);
out center tags;
`;

/**
 * Devuelve la subcategoría de NipoMapa para unas etiquetas OSM, o null si no encaja.
 * ESPEJO de public.osm_category_slug() (última versión: supabase/migrations/20261211150000_cultura_dos_subcategorias.sql):
 * cualquier cambio aquí debe hacerse también allí, en el mismo orden.
 */
function categoryFor(tags: Record<string, string>): string | null {
  const t = (k: string) => tags[k] ?? '';
  const amenity = t('amenity');
  const shop = t('shop');
  const leisure = t('leisure');
  const cuisine = t('cuisine').toLowerCase();

  // Instituciones
  if (t('office') === 'diplomatic') return 'embajada-consulados';
  // Jardines y Naturaleza
  if (leisure === 'garden') return 'jardines-japoneses';
  if (leisure === 'park') return 'parques';
  // Cultura y Tradición
  if (tags['sport'] !== undefined || leisure === 'dojo' || leisure === 'sports_centre' || amenity === 'dojo') return 'artes-marciales';
  // «Centros y cultura»: museos, centros culturales, asociaciones y fundaciones.
  if (
    ['museum', 'gallery'].includes(t('tourism')) ||
    ['arts_centre', 'community_centre', 'cultural_centre'].includes(amenity) ||
    tags['club'] !== undefined ||
    ['association', 'ngo', 'foundation'].includes(t('office'))
  )
    return 'centros-culturales';
  // Tiendas y Ocio
  if (shop === 'anime') return 'manga-anime';
  if (shop === 'books') return /comic|manga/i.test(t('books')) ? 'manga-anime' : 'librerias';
  if (['supermarket', 'convenience', 'grocery', 'food'].includes(shop)) return 'supermercados-asiaticos';
  if (['pottery', 'stationery', 'craft', 'gift', 'art', 'houseware'].includes(shop)) return 'ceramica-papeleria';
  if (amenity === 'karaoke_box' || leisure === 'karaoke_box' || (['bar', 'pub', 'nightclub'].includes(amenity) && /^(yes|only)$/.test(t('karaoke')))) return 'karaoke';
  // Gastronomía
  if (['restaurant', 'fast_food', 'cafe', 'ice_cream'].includes(amenity) || ['confectionery', 'pastry', 'bakery', 'tea'].includes(shop)) {
    // «Matcha y dulces»: cafeterías, tés, pastelerías y heladerías japonesas (una sola subcategoría).
    if (['confectionery', 'pastry', 'bakery', 'tea'].includes(shop) || ['cafe', 'ice_cream'].includes(amenity)) return 'cafeterias-matcha';
    if (/ramen|udon|soba|noodle/.test(cuisine)) return 'ramen';
    if (/sushi/.test(cuisine)) return 'sushi';
    if (/izakaya|yakitori/.test(cuisine)) return 'izakayas';
    return 'restaurantes-japoneses';
  }
  return null;
}


async function main(): Promise<void> {
  const url = process.env['SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!url || !key) throw new Error('Faltan SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY');
  const db = createClient(url, key, { auth: { persistSession: false } });

  const { data: cats, error: catErr } = await db.from('categories').select('id,slug');
  if (catErr) throw catErr;
  const catId = new Map((cats as { id: number; slug: string }[]).map((c) => [c.slug, c.id]));

  const elements = await fetchOverpass(QUERY);
  console.log(`${elements.length} elementos recibidos`);

  const stats = { inserted: 0, updated: 0, linked: 0, skipped: 0 };
  for (const el of elements) {
    const tags = el.tags ?? {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    const category = categoryFor(tags);
    const categoryId = category ? catId.get(category) : undefined;
    if (!tags['name'] || lat === undefined || lon === undefined || categoryId === undefined) {
      stats.skipped++;
      continue;
    }
    const externalId = `${el.type}/${el.id}`;
    const fields = fieldsFrom(tags, lon, lat);
    const closed = tags['disused:amenity'] || tags['disused:shop'] ? 'permanently_closed' : 'open';

    const { data: existing } = await db
      .from('place_sources')
      .select('place_id, places(locked_fields)')
      .eq('source', 'osm')
      .eq('external_id', externalId)
      .maybeSingle<{ place_id: string; places: { locked_fields: string[] } | null }>();

    // Sin fuente OSM previa: ¿ya existe el sitio (alta manual u otra fuente)?
    const duplicateOf = existing || !fields.name ? null : await findDuplicate(db, fields.name, lon, lat);

    if (DRY_RUN) {
      console.log(existing ? 'actualizar' : duplicateOf ? 'enlazar' : 'nuevo', externalId, fields.name, category);
      continue;
    }

    let placeId: string;
    if (existing) {
      const locked = new Set(existing.places?.locked_fields ?? []);
      const patch: Record<string, unknown> = Object.fromEntries(Object.entries(fields).filter(([k, v]) => !locked.has(k) && v !== null));
      if (!locked.has('primary_category_id')) patch['primary_category_id'] = categoryId;
      const { error } = await db.from('places').update(patch).eq('id', existing.place_id);
      if (error) {
        console.warn(externalId, error.message);
        continue;
      }
      placeId = existing.place_id;
      if (patch['primary_category_id'] !== undefined) {
        await db.from('place_categories').delete().eq('place_id', placeId).neq('category_id', categoryId);
        await db.from('place_categories').upsert({ place_id: placeId, category_id: categoryId }, { ignoreDuplicates: true });
      }
      stats.updated++;
    } else if (duplicateOf) {
      // Ya estaba (p. ej. creado a mano): sólo se registra la procedencia, sin pisar nada.
      placeId = duplicateOf;
      stats.linked++;
    } else {
      const base = slugify(fields.name ?? '') || 'sitio';
      const { data: inserted, error } = await db
        .from('places')
        .insert({
          ...fields,
          slug: `${base}-${el.type[0]}${el.id}`,
          primary_category_id: categoryId,
          status: 'published',
          operational_status: closed,
          is_verified: false,
        })
        .select('id')
        .single<{ id: string }>();
      if (error) {
        console.warn(externalId, error.message);
        continue;
      }
      placeId = inserted.id;
      await db.from('place_categories').insert({ place_id: placeId, category_id: categoryId });
      stats.inserted++;
    }

    await db.from('place_sources').upsert(
      {
        place_id: placeId,
        source: 'osm',
        external_id: externalId,
        license: 'ODbL-1.0',
        attribution: ATTRIBUTION,
        source_url: `https://www.openstreetmap.org/${externalId}`,
        fields: Object.keys(fields),
        raw: tags,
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
