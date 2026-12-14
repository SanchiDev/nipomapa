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
export const MARTIAL = ['judo', 'aikido', 'kendo', 'karate', 'kyudo', 'iaido', 'jujitsu', 'ju_jitsu', 'jujutsu', 'sumo', 'naginata', 'shorinji_kempo'];

const MARTIAL_RE = MARTIAL.join('|');

/**
 * Consultas Overpass para toda España, por bloques. El importador las lanza en serie, con
 * pausa entre una y otra. Las búsquedas marcadas «(filtro)» traen más de la cuenta a
 * propósito: admit() descarta después los falsos positivos.
 *
 * TODAS van en dos pasos (14/12/2026). Una sentencia como
 *   nwr["amenity"="community_centre"]["name"~"japon",i](area.es);
 * tarda ~1 min aunque el valor sea raro: con un área o un bbox grandes (> 1 grado²),
 * Overpass resuelve TODOS los filtros de etiqueta con su índice global, y un regex sobre
 * «name», «cuisine» o «sport» recorre cada valor distinto de esa clave en el planeta
 * (Query_Statement::execute → collect_ids, modo ids_useful). Por eso los bloques tardaban
 * de 3 a 5 min y el 15 superaba los 240 s; partirlos en norte/sur no lo arreglaba.
 * En dos pasos, el primero sólo usa valores exactos (índice) y guarda los candidatos en
 * un conjunto; el segundo aplica los regex únicamente a esos candidatos (filtro de
 * conjunto, modo prefer_ranges). Cada bloque tarda segundos.
 *
 * Regla: nunca un «~» en los candidatos; un regex sobre la clave tampoco (valor exacto).
 */
interface Step {
  /** Sentencias con valores exactos («nwr["amenity"="cafe"](area.es);»). */
  candidates: string[];
  /** Filtros sobre los candidatos (cada uno, una sentencia); sin filtros entran todos. */
  filters: string[];
}
const step = (candidates: string[], ...filters: string[]): Step => ({ candidates, filters });
/** Una sentencia por valor exacto: «amenity=restaurant», «amenity=fast_food»… */
const each = (key: string, vals: string[], rest = ''): string[] => vals.map((v) => `nwr["${key}"="${v}"]${rest}(area.es);`);
const nameRe = (src: string): string => `["name"~"${src}",i]`;

/** Tiempo máximo (s) de cada bloque: deberían tardar segundos, no minutos. */
export const QUERY_TIMEOUT_S = 60;

const BLOCKS: Record<string, Step[]> = {
  'Gastronomía': [
    step(
      each('amenity', ['restaurant', 'fast_food']),
      '["cuisine"~"japanese|sushi|ramen|udon|soba|takoyaki|izakaya|teppanyaki|yakitori|okonomiyaki|tonkatsu|matcha",i]',
      nameRe(DISH_NAME),
    ),
    step(each('amenity', ['cafe']), '["cuisine"~"japanese|sushi|ramen|udon|soba|takoyaki|izakaya|teppanyaki|yakitori|okonomiyaki|tonkatsu|matcha",i]'),
  ],
  'Dulces, cafeterías y té': [
    step(each('shop', ['confectionery', 'pastry', 'bakery']), `["cuisine"~"japanese|${SWEETS}",i]`, nameRe(`${JP_NAME}|${SWEETS}`)),
    step(each('amenity', ['cafe', 'ice_cream']), `["cuisine"~"${SWEETS}",i]`, nameRe(`${SWEETS}|matcha`)),
    step(each('shop', ['tea']), nameRe(SHOP_NAME)),
  ],
  'Tiendas': [
    step(each('shop', ['anime', 'comics', 'oriental', 'japanese'])),
    step(each('shop', ['books', 'gift']), '["shop"="books"]["books"~"comic|manga",i]', nameRe(SHOP_NAME)),
    step(each('shop', ['supermarket', 'convenience']), '["origin"~"asian|japanese",i]', nameRe(`${SHOP_NAME}|(^| )asia|asi[aá]tic`)), // (filtro)
    step(each('shop', ['pottery', 'stationery', 'craft', 'art']), nameRe(JP_NAME)),
  ],
  // Sólo locales de karaoke etiquetados como tales. admit() exige después nombre japonés o
  // cocina japonesa. Sin bares con karaoke=yes (Álvaro aceptó perderlos).
  'Karaoke': [step([...each('amenity', ['karaoke_box']), ...each('leisure', ['karaoke_box'])])], // (filtro)
  // Siempre valores exactos de sport; el nombre o el sport múltiple (judo;karate;fitness)
  // sólo se miran en centros deportivos y clubes. Sin jiu-jitsu brasileño: no hay
  // sport=brazilian_jiu-jitsu y admit() descarta BJJ/Gracie.
  'Artes marciales': [
    step([...each('sport', MARTIAL), ...each('leisure', ['dojo']), ...each('amenity', ['dojo'])]),
    step(
      [...each('leisure', ['sports_centre']), ...each('club', ['sport'])],
      nameRe('karate|kárate|judo|yudo'),
      `["sport"~"(^|;) *(${MARTIAL_RE}) *(;|$)"]`,
    ), // (filtro)
  ],
  'Cultura: museos y galerías': [step(each('tourism', ['museum', 'gallery']), nameRe(`${JP_NAME}|oriental`))],
  'Cultura: centros culturales': [step(each('amenity', ['arts_centre', 'community_centre', 'cultural_centre']), nameRe(JP_NAME))],
  'Cultura: asociaciones y fundaciones': [step(each('office', ['association', 'foundation', 'ngo']), nameRe(JP_NAME))],
  // club=* con cualquier valor (culture, sport, hobby…): la clave sola, sin regex, usa el índice.
  'Cultura: clubes': [step(['nwr["club"](area.es);'], nameRe(JP_NAME))],
  'Jardines e instituciones': [
    step([
      ...each('garden:type', ['japanese']),
      ...each('garden:style', ['japanese']),
      ...each('country', ['JP'], '["office"="diplomatic"]'),
      ...each('diplomatic', ['embassy', 'consulate'], '["country"="JP"]'),
    ]),
  ],
  'Jardines por nombre': [step(each('leisure', ['garden']), nameRe(JP_NAME))],
  'Parques por nombre': [step(each('leisure', ['park']), nameRe(JP_NAME))],
};

/** QL de un bloque: un conjunto .cN de candidatos por paso y una unión con los filtros. */
function buildQuery(steps: Step[]): string {
  const sets = steps.map((s, i) => `(\n  ${s.candidates.join('\n  ')}\n)->.c${i + 1};`);
  const out = steps.flatMap((s, i) => (s.filters.length ? s.filters.map((f) => `nwr.c${i + 1}${f};`) : [`nwr.c${i + 1};`]));
  return `[out:json][timeout:${QUERY_TIMEOUT_S}];
area["ISO3166-1"="ES"][admin_level=2]->.es;
${sets.join('\n')}
(
  ${out.join('\n  ')}
);
out center tags;
`;
}

export const QUERIES: { label: string; query: string }[] = Object.entries(BLOCKS).map(([label, steps]) => ({ label, query: buildQuery(steps) }));

type Tags = Record<string, string>;
const get = (tags: Tags, k: string): string => tags[k] ?? '';
/** Valores de una etiqueta múltiple («judo;karate»). */
const values = (v: string): string[] => v.toLowerCase().split(';').map((s) => s.trim()).filter(Boolean);
const re = (src: string) => new RegExp(src, 'i');

const RE_SHOP_NAME = re(SHOP_NAME);
const RE_JP_NAME = re(JP_NAME);
const RE_MANGA_NAME = /manga|anime|otaku/i;
const RE_KARAOKE_JP = re(KARAOKE_JP);
/** Nombre de dojo o de club dedicado a un arte marcial japonés. */
const RE_DOJO_NAME = re(`dojo|d[oō]j[oō]|budo|bushido|${MARTIAL_RE}|ju-?jitsu|jiu-?jitsu|shotokan|goju|wado|kyokushin|shito|\\b(?:ryu|kai|kan)\\b|${JP_NAME}`);
/** Jiu-jitsu brasileño: no es una disciplina japonesa. */
const RE_BJJ = /brazil|brasil|bjj|gracie/i;
/**
 * Disciplinas o referencias chinas y coreanas en el nombre: en OSM esos centros llevan a
 * menudo etiquetas genéricas (sport=martial_arts, amenity=dojo) y se colaban como dojos
 * («Escuela de Artes Marciales Chinas Hera», «Wu Tao»). Con límites de palabra: «china»
 * dentro de otra palabra (machina, Chinchón) no cuenta.
 */
export const RE_NON_JP_MARTIAL =
  /(?<![\p{L}\p{N}])(?:chin[oa]s?|kung[ -]?fu|wu[ -]?shu|tai[ -]?chi|wing[ -]?chun|shaolin|wu[ -]?tao|tae[ -]?kwon[ -]?do|hapkido|corean[oa]s?|corea|korea|korean)(?![\p{L}\p{N}])/iu;
/** Bazares y «todo a 100»: llevan «Japón» en el nombre sin vender nada japonés. */
const RE_BAZAR = /bazar|todo a \d|multiprecio|\bchin[oa]s?\b|\boutlet\b/i;
/** Instalaciones donde sport=judo describe una pista o un uso, no un dojo. */
const NOT_A_DOJO_LEISURE = new Set(['pitch', 'stadium', 'track', 'playground', 'swimming_pool', 'fitness_station', 'park']);
const NOT_A_DOJO_AMENITY = new Set(['school', 'college', 'university', 'kindergarten', 'townhall']);

/** Prefijos de ciclo de vida OSM: el elemento describe algo que ya no funciona como tal. */
const CLOSED_PREFIXES = ['disused:', 'abandoned:', 'was:', 'demolished:', 'removed:', 'razed:', 'destroyed:'];
/** Etiquetas sueltas de cierre (disused=yes, abandoned=yes…). */
const CLOSED_FLAGS = ['disused', 'abandoned', 'demolished', 'removed', 'razed', 'destroyed'];

/**
 * Motivo de descarte si OSM indica que el sitio ha cerrado o ya no existe; null si no.
 *  - Cualquier clave con prefijo disused:, abandoned:, was:, demolished: (y removed:,
 *    razed:, destroyed:), o esas mismas como etiqueta suelta (disused=yes).
 *  - end_date con cualquier valor: en OSM marca el fin de la existencia del elemento.
 *  - opening_hours = off / closed.
 * Va antes que cualquier otra regla de admit(): un local cerrado nunca entra.
 */
export function closureReason(tags: Tags): string | null {
  for (const key of Object.keys(tags)) {
    const prefix = CLOSED_PREFIXES.find((p) => key.toLowerCase().startsWith(p));
    if (prefix) return `cerrado en OSM (${prefix}*)`;
  }
  for (const flag of CLOSED_FLAGS) {
    const v = get(tags, flag).toLowerCase();
    if (v !== '' && v !== 'no') return `cerrado en OSM (${flag}=${v})`;
  }
  if (get(tags, 'end_date').trim() !== '') return 'cerrado en OSM (end_date)';
  const hours = get(tags, 'opening_hours').trim().toLowerCase();
  if (hours === 'off' || hours === 'closed') return `cerrado en OSM (opening_hours=${hours})`;
  return null;
}

/** Tiene alguna etiqueta (además de sport) que ya lo hace japonés por sí misma. */
function hasJapaneseSignal(tags: Tags): boolean {
  return /japanese/i.test(get(tags, 'cuisine')) || get(tags, 'garden:type') === 'japanese' || get(tags, 'garden:style') === 'japanese' || get(tags, 'shop') === 'anime';
}

/**
 * Filtro de admisión: null si el elemento entra, o el motivo del descarte.
 * No es espejo de nada en SQL: sólo decide qué se importa, no la subcategoría.
 * Lo primero: fuera todo lo que OSM marca como cerrado (closureReason()).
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
  const closed = closureReason(tags);
  if (closed) return closed;
  if (!tags['name']) return 'sin nombre';
  const name = get(tags, 'name');
  const sports = values(get(tags, 'sport'));
  const martial = sports.filter((s) => MARTIAL.includes(s));

  // Artes marciales y dojos: fuera las escuelas chinas o coreanas aunque OSM las etiquete
  // como dojo o con un deporte japonés. Sólo en esta subcategoría: un restaurante «China
  // Town» o un museo con «Corea» en el nombre no pasan por aquí.
  if (categoryFor(tags) === 'artes-marciales' && RE_NON_JP_MARTIAL.test(name)) return 'arte marcial china o coreana';

  if (martial.length > 0 && !hasJapaneseSignal(tags)) {
    const leisure = get(tags, 'leisure');
    const amenity = get(tags, 'amenity');
    if (NOT_A_DOJO_LEISURE.has(leisure) || NOT_A_DOJO_AMENITY.has(amenity)) return `instalación (${leisure || amenity}) con sport=${martial[0]}`;
    if (martial.every((s) => s === 'jujitsu' || s === 'ju_jitsu' || s === 'jujutsu') && RE_BJJ.test(name)) return 'jiu-jitsu brasileño';
    const isDojo = leisure === 'dojo' || amenity === 'dojo';
    const onlyMartial = sports.every((s) => MARTIAL.includes(s));
    if (!isDojo && !onlyMartial && !RE_DOJO_NAME.test(name)) return 'polideportivo multideporte';
  }

  // Dojos sin disciplina japonesa (leisure/amenity=dojo con sport=taekwondo, o BJJ): fuera.
  const isDojoTag = get(tags, 'leisure') === 'dojo' || get(tags, 'amenity') === 'dojo';
  if (isDojoTag && martial.length === 0) {
    if (RE_BJJ.test(name)) return 'jiu-jitsu brasileño';
    if (sports.length > 0) return `dojo de ${sports[0]} (no japonés)`;
  }

  const isKaraokeBox = get(tags, 'amenity') === 'karaoke_box' || get(tags, 'leisure') === 'karaoke_box';
  if (isKaraokeBox && !RE_KARAOKE_JP.test(name) && !/japanese/i.test(get(tags, 'cuisine'))) return 'karaoke sin temática japonesa';

  const shop = get(tags, 'shop');
  if (['supermarket', 'convenience', 'oriental', 'japanese'].includes(shop) && !/asian|japanese/i.test(get(tags, 'origin'))) {
    if (RE_BAZAR.test(name)) return 'bazar con nombre «japonés»';
  }
  return null;
}

/**
 * Devuelve la subcategoría de NipoMapa para unas etiquetas OSM, o null si no encaja.
 * ESPEJO de public.osm_category_slug() (última versión: supabase/migrations/20261212210000_clasificador_diplomaticos.sql):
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
  if (t('office') === 'diplomatic' || ['embassy', 'consulate'].includes(t('diplomatic'))) return 'embajada-consulados';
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
