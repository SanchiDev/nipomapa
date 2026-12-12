/**
 * Reglas de la importación desde OpenStreetMap: qué se pide a Overpass, qué se admite
 * y en qué subcategoría de NipoMapa entra cada elemento.
 *
 * Sin efectos secundarios (no toca red ni base de datos) para poder probarlo:
 *   npm run test:osm
 */

/** Nombre que delata relación con Japón (para etiquetas OSM genéricas). */
export const JP_NAME = 'jap[oó]n|japon[eé]s|japonesa|japan|nippon|nihon|washi|origami|kokeshi|matcha';
/** Dulces japoneses (cuisine o nombre de pastelerías, cafeterías y heladerías). */
export const SWEETS = 'mochi|taiyaki|dorayaki|wagashi|dango|daifuku|castella|kasutera|melon ?pan';
/** Karaoke con temática japonesa: no se importa cualquier karaoke de España. */
export const KARAOKE_JP = `${JP_NAME}|tokyo|t[oō]ky[oō]|osaka|kyoto|shibuya|shinjuku|akihabara|akiba|harajuku|ginza|anime|manga|otaku|kawaii|sakura|neko|j-?pop|karaoke box|カラオケ`;
/** Términos japoneses en el nombre de tiendas genéricas (librería, súper, té, regalos). */
export const SHOP_NAME = `${JP_NAME}|manga|anime|otaku|ramen|izakaya|konbini|bonsai`;
/** Platos que, en el nombre de un restaurante sin «cuisine», delatan cocina japonesa. */
export const DISH_NAME = 'ramen|izakaya|udon|takoyaki|yakitori|okonomiyaki|tonkatsu';
/** Artes marciales japonesas (valores de sport=*). */
export const MARTIAL = ['judo', 'aikido', 'kendo', 'karate', 'kyudo', 'iaido', 'jujitsu', 'ju_jitsu', 'sumo', 'naginata', 'shorinji_kempo'];

const MARTIAL_RE = MARTIAL.join('|');

/**
 * Consultas Overpass para toda España, por bloques: varias consultas medianas en vez de
 * una enorme (que los servidores públicos cortan con 502 o «out of memory»). El importador
 * las lanza en serie, con pausa entre una y otra. Las líneas marcadas «(filtro)» traen más
 * de la cuenta a propósito: admit() descarta después los falsos positivos.
 */
const BLOCKS: Record<string, string[]> = {
  'Gastronomía': [
    `nwr["amenity"~"^(restaurant|fast_food|cafe)$"]["cuisine"~"japanese|sushi|ramen|udon|soba|takoyaki|izakaya|teppanyaki|yakitori|okonomiyaki|tonkatsu|matcha",i](area.es);`,
    `nwr["amenity"~"^(restaurant|fast_food)$"]["name"~"${DISH_NAME}",i](area.es);`,
  ],
  // Dulces partido en tres: buscar por nombre en todas las panaderías y cafeterías de
  // España es lo más pesado y en un solo bloque superaba el tiempo máximo de Overpass.
  'Dulces (cocina) y té': [
    `nwr["shop"~"^(confectionery|pastry|bakery)$"]["cuisine"~"japanese|${SWEETS}",i](area.es);`,
    `nwr["amenity"~"^(cafe|ice_cream)$"]["cuisine"~"${SWEETS}",i](area.es);`,
    `nwr["shop"="tea"]["name"~"${SHOP_NAME}",i](area.es);`,
  ],
  'Pastelerías por nombre': [`nwr["shop"~"^(confectionery|pastry|bakery)$"]["name"~"${JP_NAME}|${SWEETS}",i](area.es);`],
  'Cafeterías por nombre': [`nwr["amenity"~"^(cafe|ice_cream)$"]["name"~"${SWEETS}|matcha",i](area.es);`],
  // Tiendas partido en cuatro: un regex de nombre sobre todas las tiendas de España a la
  // vez superaba el tiempo máximo de Overpass. Cada bloque fija antes el tipo de tienda.
  'Tiendas (etiquetas exactas)': [
    `nwr["shop"~"^(anime|comics|oriental|japanese)$"](area.es);`,
    `nwr["shop"="books"]["books"~"comic|manga",i](area.es);`,
  ],
  'Librerías y regalos por nombre': [`nwr["shop"~"^(books|gift)$"]["name"~"${SHOP_NAME}",i](area.es);`],
  'Supermercados y konbinis': [
    `nwr["shop"~"^(supermarket|convenience)$"]["origin"~"asian|japanese",i](area.es);`,
    `nwr["shop"~"^(supermarket|convenience)$"]["name"~"${SHOP_NAME}|(^| )asia|asi[aá]tic",i](area.es); // (filtro)`,
  ],
  'Artesanía y papelería por nombre': [`nwr["shop"~"^(pottery|stationery|craft|art)$"]["name"~"${JP_NAME}",i](area.es);`],
  'Karaoke': [
    `nwr["amenity"="karaoke_box"]["name"~"${KARAOKE_JP}",i](area.es);`,
    `nwr["leisure"="karaoke_box"]["name"~"${KARAOKE_JP}",i](area.es);`,
    `nwr["amenity"~"^(karaoke_box|bar|pub|nightclub)$"]["cuisine"~"japanese",i]["karaoke"~"^(yes|only)$"](area.es);`,
    `nwr["amenity"="karaoke_box"]["cuisine"~"japanese",i](area.es);`,
    `nwr["amenity"~"^(bar|pub|nightclub)$"]["karaoke"~"^(yes|only)$"]["name"~"${KARAOKE_JP}",i](area.es);`,
  ],
  'Artes marciales': [`nwr["sport"~"(^|;) *(${MARTIAL_RE}) *(;|$)"](area.es); // (filtro)`],
  'Centros y cultura': [
    `nwr["tourism"~"^(museum|gallery)$"]["name"~"${JP_NAME}|oriental",i](area.es);`,
    `nwr["amenity"~"^(arts_centre|community_centre)$"]["name"~"${JP_NAME}",i](area.es);`,
    `nwr["club"]["name"~"${JP_NAME}",i](area.es);`,
    `nwr["amenity"="cultural_centre"]["name"~"${JP_NAME}",i](area.es);`,
    `nwr["office"~"^(association|foundation|ngo)$"]["name"~"${JP_NAME}",i](area.es);`,
  ],
  'Jardines e instituciones': [
    `nwr["leisure"="garden"]["garden:style"="japanese"](area.es);`,
    `nwr["garden:type"="japanese"](area.es);`,
    `nwr["leisure"="garden"]["name"~"${JP_NAME}",i](area.es);`,
    `nwr["leisure"="park"]["name"~"${JP_NAME}",i](area.es);`,
    `nwr["office"="diplomatic"]["country"="JP"](area.es);`,
  ],
};

export const QUERIES: { label: string; query: string }[] = Object.entries(BLOCKS).map(([label, lines]) => ({
  label,
  query: `[out:json][timeout:240];
area["ISO3166-1"="ES"][admin_level=2]->.es;
(
  ${lines.join('\n  ')}
);
out center tags;
`,
}));

type Tags = Record<string, string>;
const get = (tags: Tags, k: string): string => tags[k] ?? '';
/** Valores de una etiqueta múltiple («judo;karate»). */
const values = (v: string): string[] => v.toLowerCase().split(';').map((s) => s.trim()).filter(Boolean);
const re = (src: string) => new RegExp(src, 'i');

const RE_SHOP_NAME = re(SHOP_NAME);
const RE_JP_NAME = re(JP_NAME);
const RE_MANGA_NAME = /manga|anime|otaku/i;
/** Nombre de dojo o de club dedicado a un arte marcial japonés. */
const RE_DOJO_NAME = re(`dojo|d[oō]j[oō]|budo|bushido|${MARTIAL_RE}|ju-?jitsu|jiu-?jitsu|shotokan|goju|wado|kyokushin|shito|\\b(?:ryu|kai|kan)\\b|${JP_NAME}`);
/** Jiu-jitsu brasileño: no es una disciplina japonesa. */
const RE_BJJ = /brazil|brasil|bjj|gracie/i;
/** Bazares y «todo a 100»: llevan «Japón» en el nombre sin vender nada japonés. */
const RE_BAZAR = /bazar|todo a \d|multiprecio|\bchin[oa]s?\b|\boutlet\b/i;
/** Instalaciones donde sport=judo describe una pista o un uso, no un dojo. */
const NOT_A_DOJO_LEISURE = new Set(['pitch', 'stadium', 'track', 'playground', 'swimming_pool', 'fitness_station', 'park']);
const NOT_A_DOJO_AMENITY = new Set(['school', 'college', 'university', 'kindergarten', 'townhall']);

/** Tiene alguna etiqueta (además de sport) que ya lo hace japonés por sí misma. */
function hasJapaneseSignal(tags: Tags): boolean {
  return /japanese/i.test(get(tags, 'cuisine')) || get(tags, 'garden:type') === 'japanese' || get(tags, 'garden:style') === 'japanese' || get(tags, 'shop') === 'anime';
}

/**
 * Filtro de admisión: null si el elemento entra, o el motivo del descarte.
 * No es espejo de nada en SQL: sólo decide qué se importa, no la subcategoría.
 *
 * Criterio para artes marciales (sport=judo|karate|aikido|kendo…): un dojo o un club
 * de la disciplina, no cualquier instalación donde se practique.
 *  - Fuera pistas, estadios, colegios y similares, aunque tengan sport=judo.
 *  - Dentro si es leisure/amenity=dojo, si el nombre lo dice (dojo, budo, «Club de
 *    Karate…», shotokan, kyokushin…) o si TODOS sus deportes son artes marciales
 *    japonesas (un club de judo sin «judo» en el nombre).
 *  - Un polideportivo multideporte (sport=judo;basketball;swimming) queda fuera salvo
 *    que el nombre diga que es un dojo.
 *  - Jiu-jitsu brasileño (BJJ, Gracie) queda fuera si es su única disciplina.
 *
 * Criterio para tiendas genéricas que entran sólo por el nombre (supermercado o
 * konbini «Japón…»): fuera bazares y «todo a 100». El resto entra como pendiente y se
 * revisa en /admin/pendientes antes de publicarse.
 */
export function admit(tags: Tags): string | null {
  if (!tags['name']) return 'sin nombre';
  const name = get(tags, 'name');
  const sports = values(get(tags, 'sport'));
  const martial = sports.filter((s) => MARTIAL.includes(s));

  if (martial.length > 0 && !hasJapaneseSignal(tags)) {
    const leisure = get(tags, 'leisure');
    const amenity = get(tags, 'amenity');
    if (NOT_A_DOJO_LEISURE.has(leisure) || NOT_A_DOJO_AMENITY.has(amenity)) return `instalación (${leisure || amenity}) con sport=${martial[0]}`;
    if (martial.every((s) => s === 'jujitsu' || s === 'ju_jitsu') && RE_BJJ.test(name)) return 'jiu-jitsu brasileño';
    const isDojo = leisure === 'dojo' || amenity === 'dojo';
    const onlyMartial = sports.every((s) => MARTIAL.includes(s));
    if (!isDojo && !onlyMartial && !RE_DOJO_NAME.test(name)) return 'polideportivo multideporte';
  }

  const shop = get(tags, 'shop');
  if (['supermarket', 'convenience', 'oriental', 'japanese'].includes(shop) && !/asian|japanese/i.test(get(tags, 'origin'))) {
    if (RE_BAZAR.test(name)) return 'bazar con nombre «japonés»';
  }
  return null;
}

/**
 * Devuelve la subcategoría de NipoMapa para unas etiquetas OSM, o null si no encaja.
 * ESPEJO de public.osm_category_slug() (última versión: supabase/migrations/20261212200000_clasificador_tiendas.sql):
 * cualquier cambio aquí debe hacerse también allí, en el mismo orden.
 */
export function categoryFor(tags: Tags): string | null {
  const t = (k: string) => get(tags, k);
  const amenity = t('amenity');
  const shop = t('shop');
  const leisure = t('leisure');
  const name = t('name');
  // Cocina + nombre: «Ramen Kagura» sin cuisine=ramen también es ramen.
  const dish = `${t('cuisine')} ${name}`.toLowerCase();

  // Instituciones
  if (t('office') === 'diplomatic') return 'embajada-consulados';
  // Jardines y Naturaleza
  if (leisure === 'garden' || t('garden:type') === 'japanese' || t('garden:style') === 'japanese') return 'jardines-japoneses';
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
  if (shop === 'anime' || shop === 'comics') return 'manga-anime';
  if (['books', 'gift', 'stationery', 'art', 'craft'].includes(shop) && RE_MANGA_NAME.test(name)) return 'manga-anime';
  if (shop === 'books') return /comic|manga/i.test(t('books')) ? 'manga-anime' : 'librerias';
  // shop=oriental|japanese (tienda de productos asiáticos/japoneses): con los supermercados.
  if (['supermarket', 'convenience', 'grocery', 'food', 'oriental', 'japanese'].includes(shop)) return 'supermercados-asiaticos';
  if (['pottery', 'stationery', 'craft', 'gift', 'art', 'houseware'].includes(shop)) return 'ceramica-papeleria';
  if (amenity === 'karaoke_box' || leisure === 'karaoke_box' || (['bar', 'pub', 'nightclub'].includes(amenity) && /^(yes|only)$/.test(t('karaoke')))) return 'karaoke';
  // Gastronomía
  if (['restaurant', 'fast_food', 'cafe', 'ice_cream'].includes(amenity) || ['confectionery', 'pastry', 'bakery', 'tea'].includes(shop)) {
    // «Matcha y dulces»: cafeterías, tés, pastelerías y heladerías japonesas (una sola subcategoría).
    if (['confectionery', 'pastry', 'bakery', 'tea'].includes(shop) || ['cafe', 'ice_cream'].includes(amenity)) return 'cafeterias-matcha';
    if (/ramen|udon|soba|noodle/.test(dish)) return 'ramen';
    if (/sushi/.test(dish)) return 'sushi';
    if (/izakaya|yakitori/.test(dish)) return 'izakayas';
    return 'restaurantes-japoneses';
  }
  return null;
}

/** Para informes: ¿el nombre por sí solo delata relación con Japón? */
export const hasJapaneseName = (name: string): boolean => RE_JP_NAME.test(name) || RE_SHOP_NAME.test(name);
