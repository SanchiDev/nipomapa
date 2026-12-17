/**
 * Reglas de la importación desde OpenStreetMap: qué se pide a Overpass, qué se admite
 * y en qué subcategoría de NipoMapa entra cada elemento.
 *
 * Sin efectos secundarios (no toca red ni base de datos) para poder probarlo:
 *   npm run test:osm
 */

/**
 * Patrón con la misma lógica en Overpass (regex POSIX de glibc), en JavaScript y en
 * PostgreSQL. sql y ql son el mismo texto.
 */
export interface Pattern {
  ql: string;
  js: RegExp;
  /** Sin distinción de mayúsculas (",i" en Overpass, «~*» en SQL). */
  ci: boolean;
}

/**
 * Palabras completas (14/12/2026): «castella» coló «Café Castellano» y «Horno
 * Castellano». Cada término sólo cuenta como palabra entera, con plural opcional
 * («mochis», «japoneses», «orientales»): castella ≠ castellano, nori ≠ noria, tea ≠ teatro.
 * POSIX no tiene \b ni lookbehind: el límite es «principio o algo que no sea letra/cifra».
 */
export function words(terms: string[]): Pattern {
  const alt = terms.join('|');
  return {
    ql: `(^|[^[:alnum:]])(${alt})(e?s)?([^[:alnum:]]|$)`,
    js: new RegExp(`(?<![\\p{L}\\p{N}])(?:${alt})(?:e?s)?(?![\\p{L}\\p{N}])`, 'iu'),
    ci: true,
  };
}
const raw = (src: string, ci: boolean): Pattern => ({ ql: src, js: new RegExp(src, ci ? 'i' : ''), ci });

/** Nombre que delata relación con Japón (para etiquetas OSM genéricas). */
export const JP_WORDS = ['jap[oó]n', 'japon[eé]s', 'japonesa', 'japan', 'japanese', 'nippon', 'nihon', 'washi', 'origami', 'kokeshi', 'matcha'];
/** Dulces japoneses (cuisine o nombre de pastelerías, cafeterías y heladerías). */
export const SWEETS = ['mochi', 'taiyaki', 'dorayaki', 'wagashi', 'dango', 'daifuku', 'castella', 'kasutera', 'mel[oó]n ?pan'];
/** Términos japoneses en el nombre de tiendas genéricas (librería, súper, té, regalos). */
export const SHOP_WORDS = [...JP_WORDS, 'manga', 'anime', 'otaku', 'ramen', 'izakaya', 'konbini', 'bons[aá]i'];
/** Platos que, en el nombre de un restaurante sin «cuisine», delatan cocina japonesa. */
export const DISH_WORDS = ['ramen', 'izakaya', 'udon', 'takoyaki', 'yakitori', 'okonomiyaki', 'tonkatsu'];
/** Valores de cuisine japoneses. */
const CUISINE_WORDS = ['japanese', 'sushi', 'ramen', 'udon', 'soba', 'takoyaki', 'izakaya', 'teppanyaki', 'yakitori', 'okonomiyaki', 'tonkatsu', 'matcha'];
/** Karaoke con temática japonesa: no se importa cualquier karaoke de España. */
const KARAOKE_WORDS = [
  ...JP_WORDS,
  ...['tokyo', 't[oō]ky[oō]', 'osaka', 'kyoto', 'shibuya', 'shinjuku', 'akihabara', 'akiba', 'harajuku', 'ginza'],
  ...['anime', 'manga', 'otaku', 'kawaii', 'sakura', 'neko', 'j-?pop', 'karaoke box'],
];
/** Artes marciales japonesas (valores de sport=*). */
export const MARTIAL = ['judo', 'aikido', 'kendo', 'karate', 'kyudo', 'iaido', 'jujitsu', 'ju_jitsu', 'jujutsu', 'sumo', 'naginata', 'shorinji_kempo'];

const MARTIAL_RE = MARTIAL.join('|');

export const P_JP = words(JP_WORDS);
export const P_SHOP = words(SHOP_WORDS);
export const P_DISH = words(DISH_WORDS);
export const P_MANGA = words(['manga', 'anime', 'otaku']);
const P_CUISINE = words(CUISINE_WORDS);
const P_KARAOKE = words(KARAOKE_WORDS);
/** Clasificación (categoryFor y su espejo SQL osm_category_slug): también palabras completas. */
export const P_BOOKS = words(['comic', 'manga']);
export const P_RAMEN = words(['ramen', 'udon', 'soba', 'noodle']);
export const P_SUSHI = words(['sushi']);
export const P_IZAKAYA = words(['izakaya', 'yakitori']);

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
 * Los bloques son datos: generan el QL y, con selectedBy(), se evalúan también en
 * JavaScript sobre unas etiquetas (lo usa npm run audit:sospechosos).
 */
/** Candidato: etiquetas exactas (true = la clave basta, con cualquier valor). */
type Cand = Record<string, string | true>;
interface Filter {
  /** Etiquetas exactas que debe tener además. */
  exact?: Record<string, string>;
  /** Clave cuyo valor debe casar con el patrón. */
  key: string;
  pattern: Pattern;
}
interface Step {
  candidates: Cand[];
  /** Filtros sobre los candidatos (cada uno, una sentencia); sin filtros entran todos. */
  filters: Filter[];
}
const step = (candidates: Cand[], ...filters: Filter[]): Step => ({ candidates, filters });
/** Un candidato por valor exacto: «amenity=restaurant», «amenity=fast_food»… */
const each = (key: string, vals: string[], and: Record<string, string> = {}): Cand[] => vals.map((v) => ({ [key]: v, ...and }));
const byName = (pattern: Pattern): Filter => ({ key: 'name', pattern });

/** Tiempo máximo (s) de cada bloque: deberían tardar segundos, no minutos. */
export const QUERY_TIMEOUT_S = 60;

const BLOCKS: Record<string, Step[]> = {
  'Gastronomía': [
    step(each('amenity', ['restaurant', 'fast_food']), { key: 'cuisine', pattern: P_CUISINE }, byName(P_DISH)),
    step(each('amenity', ['cafe']), { key: 'cuisine', pattern: P_CUISINE }),
  ],
  'Dulces, cafeterías y té': [
    step(each('shop', ['confectionery', 'pastry', 'bakery']), { key: 'cuisine', pattern: words(['japanese', ...SWEETS]) }, byName(words([...JP_WORDS, ...SWEETS]))),
    step(each('amenity', ['cafe', 'ice_cream']), { key: 'cuisine', pattern: words(SWEETS) }, byName(words([...SWEETS, 'matcha']))),
    step(each('shop', ['tea']), byName(P_SHOP)),
  ],
  'Tiendas': [
    step(each('shop', ['anime', 'comics', 'oriental', 'japanese'])),
    step(each('shop', ['books', 'gift']), { exact: { shop: 'books' }, key: 'books', pattern: P_BOOKS }, byName(P_SHOP)),
    // (filtro)
    step(each('shop', ['supermarket', 'convenience']), { key: 'origin', pattern: words(['asian', 'japanese']) }, byName(words([...SHOP_WORDS, 'asia', 'asi[aá]tic[oa]']))),
    step(each('shop', ['pottery', 'stationery', 'craft', 'art']), byName(P_JP)),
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
      byName(words(['kar[aá]te', 'judo', 'yudo'])),
      { key: 'sport', pattern: raw(`(^|;) *(${MARTIAL_RE}) *(;|$)`, false) },
    ), // (filtro)
  ],
  'Cultura: museos y galerías': [step(each('tourism', ['museum', 'gallery']), byName(words([...JP_WORDS, 'oriental'])))],
  'Cultura: centros culturales': [step(each('amenity', ['arts_centre', 'community_centre', 'cultural_centre']), byName(P_JP))],
  'Cultura: asociaciones y fundaciones': [step(each('office', ['association', 'foundation', 'ngo']), byName(P_JP))],
  // club=* con cualquier valor (culture, sport, hobby…): la clave sola, sin regex, usa el índice.
  'Cultura: clubes': [step([{ club: true }], byName(P_JP))],
  'Jardines e instituciones': [
    step([
      ...each('garden:type', ['japanese']),
      ...each('garden:style', ['japanese']),
      ...each('country', ['JP'], { office: 'diplomatic' }),
      ...each('diplomatic', ['embassy', 'consulate'], { country: 'JP' }),
    ]),
  ],
  'Jardines por nombre': [step(each('leisure', ['garden']), byName(P_JP))],
  'Parques por nombre': [step(each('leisure', ['park']), byName(P_JP))],
};

const qlTags = (t: Record<string, string | true>): string => Object.entries(t).map(([k, v]) => (v === true ? `["${k}"]` : `["${k}"="${v}"]`)).join('');
const qlFilter = (f: Filter): string => `${qlTags(f.exact ?? {})}["${f.key}"~"${f.pattern.ql}"${f.pattern.ci ? ',i' : ''}]`;

/** QL de un bloque: un conjunto .cN de candidatos por paso y una unión con los filtros. */
function buildQuery(steps: Step[]): string {
  const sets = steps.map((s, i) => `(\n  ${s.candidates.map((c) => `nwr${qlTags(c)}(area.es);`).join('\n  ')}\n)->.c${i + 1};`);
  const out = steps.flatMap((s, i) => (s.filters.length ? s.filters.map((f) => `nwr.c${i + 1}${qlFilter(f)};`) : [`nwr.c${i + 1};`]));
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

const candMatches = (c: Cand, tags: Record<string, string>): boolean =>
  Object.entries(c).every(([k, v]) => (v === true ? tags[k] !== undefined : tags[k] === v));
const filterMatches = (f: Filter, tags: Record<string, string>): boolean =>
  Object.entries(f.exact ?? {}).every(([k, v]) => tags[k] === v) && tags[f.key] !== undefined && f.pattern.js.test(tags[f.key] as string);

/**
 * ¿Lo pedirían hoy las consultas? selected: algún bloque lo trae. nameOnly: sólo lo trae
 * por el nombre (ninguna etiqueta japonesa explícita: cuisine, sport, shop=anime…).
 * Ignora el área (España) y el tipo de elemento.
 */
export function selectedBy(tags: Record<string, string>): { selected: boolean; nameOnly: boolean } {
  let byNameOnly = false;
  for (const steps of Object.values(BLOCKS)) {
    for (const s of steps) {
      if (!s.candidates.some((c) => candMatches(c, tags))) continue;
      if (s.filters.length === 0) return { selected: true, nameOnly: false };
      for (const f of s.filters) {
        if (!filterMatches(f, tags)) continue;
        if (f.key !== 'name') return { selected: true, nameOnly: false };
        byNameOnly = true;
      }
    }
  }
  return { selected: byNameOnly, nameOnly: byNameOnly };
}

type Tags = Record<string, string>;
const get = (tags: Tags, k: string): string => tags[k] ?? '';
/** Valores de una etiqueta múltiple («judo;karate»). */
const values = (v: string): string[] => v.toLowerCase().split(';').map((s) => s.trim()).filter(Boolean);

/** Karaoke japonés: palabras completas, o «カラオケ» en cualquier parte (sin espacios en japonés). */
const isKaraokeJp = (name: string): boolean => P_KARAOKE.js.test(name) || /カラオケ/.test(name);
/** Nombre de dojo o de club dedicado a un arte marcial japonés. */
const P_DOJO_NAME = words(['dojo', 'd[oō]j[oō]', 'budo', 'bushido', MARTIAL_RE, 'ju-?jitsu', 'jiu-?jitsu', 'shotokan', 'goju', 'wado', 'kyokushin', 'shito', 'ryu', 'kai', 'kan', ...JP_WORDS]);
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

/**
 * Subcategorías de gastronomía: donde más abundan los nodos «fantasma» (un restaurante
 * cerrado hace años, o mal situado, que en OSM sólo conserva nombre y cuisine).
 */
const GASTRONOMY = new Set(['restaurantes-japoneses', 'ramen', 'sushi', 'izakayas', 'cafeterias-matcha']);
/**
 * Etiquetas que respaldan que el local existe y alguien lo ha comprobado: dirección de
 * calle, contacto (web, teléfono, correo, redes), horario, enlace a Wikidata o fecha de
 * comprobación. addr:city o addr:postcode sueltos no cuentan: no sitúan el local.
 */
export const BACKING_KEYS = [
  'addr:street',
  'addr:housenumber',
  'addr:place',
  'addr:full',
  'website',
  'contact:website',
  'url',
  'phone',
  'contact:phone',
  'contact:mobile',
  'email',
  'contact:email',
  'facebook',
  'contact:facebook',
  'instagram',
  'contact:instagram',
  'opening_hours',
  'wikidata',
  'brand:wikidata',
  'check_date',
  'survey:date',
] as const;

/** ¿Trae algún dato de respaldo además del nombre y la cocina? */
export const hasBackingData = (tags: Tags): boolean => BACKING_KEYS.some((k) => get(tags, k).trim() !== '');

/**
 * Baja confianza (17/12/2026, nodo fantasma de Talarn): un local de gastronomía que en
 * OSM sólo trae nombre y cocina, sin dirección de calle, contacto ni horario, no se
 * importa. Devuelve el motivo, o null si hay algún respaldo o no es gastronomía.
 * Los ya importados que hoy caerían aquí no se archivan solos: salen en
 * imported_now_rejected del informe, en npm run audit:sospechosos y en el filtro
 * «Posibles fantasmas» de /admin/lugares.
 */
export function lowConfidenceReason(tags: Tags): string | null {
  const category = categoryFor(tags);
  if (!category || !GASTRONOMY.has(category) || hasBackingData(tags)) return null;
  return 'baja confianza: sólo nombre y cocina, sin dirección ni contacto';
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
 * revisa en /admin/pendientes antes de publicarse. *
 * Lo último: fuera la gastronomía sin ningún dato de respaldo (lowConfidenceReason()).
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
    if (!isDojo && !onlyMartial && !P_DOJO_NAME.js.test(name)) return 'polideportivo multideporte';
  }

  // Dojos sin disciplina japonesa (leisure/amenity=dojo con sport=taekwondo, o BJJ): fuera.
  const isDojoTag = get(tags, 'leisure') === 'dojo' || get(tags, 'amenity') === 'dojo';
  if (isDojoTag && martial.length === 0) {
    if (RE_BJJ.test(name)) return 'jiu-jitsu brasileño';
    if (sports.length > 0) return `dojo de ${sports[0]} (no japonés)`;
  }

  const isKaraokeBox = get(tags, 'amenity') === 'karaoke_box' || get(tags, 'leisure') === 'karaoke_box';
  if (isKaraokeBox && !isKaraokeJp(name) && !/japanese/i.test(get(tags, 'cuisine'))) return 'karaoke sin temática japonesa';

  const shop = get(tags, 'shop');
  if (['supermarket', 'convenience', 'oriental', 'japanese'].includes(shop) && !/asian|japanese/i.test(get(tags, 'origin'))) {
    if (RE_BAZAR.test(name)) return 'bazar con nombre «japonés»';
  }
  return lowConfidenceReason(tags);
}

/**
 * Devuelve la subcategoría de NipoMapa para unas etiquetas OSM, o null si no encaja.
 * ESPEJO de public.osm_category_slug() (última versión: supabase/migrations/20261214130000_clasificador_palabras_completas.sql):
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
  if (['books', 'gift', 'stationery', 'art', 'craft'].includes(shop) && P_MANGA.js.test(name)) return 'manga-anime';
  if (shop === 'books') return P_BOOKS.js.test(t('books')) ? 'manga-anime' : 'librerias';
  // shop=oriental|japanese (tienda de productos asiáticos/japoneses): con los supermercados.
  if (['supermarket', 'convenience', 'grocery', 'food', 'oriental', 'japanese'].includes(shop)) return 'supermercados-asiaticos';
  if (['pottery', 'stationery', 'craft', 'gift', 'art', 'houseware'].includes(shop)) return 'ceramica-papeleria';
  if (amenity === 'karaoke_box' || leisure === 'karaoke_box' || (['bar', 'pub', 'nightclub'].includes(amenity) && /^(yes|only)$/.test(t('karaoke')))) return 'karaoke';
  // Gastronomía
  if (['restaurant', 'fast_food', 'cafe', 'ice_cream'].includes(amenity) || ['confectionery', 'pastry', 'bakery', 'tea'].includes(shop)) {
    // «Matcha y dulces»: cafeterías, tés, pastelerías y heladerías japonesas (una sola subcategoría).
    if (['confectionery', 'pastry', 'bakery', 'tea'].includes(shop) || ['cafe', 'ice_cream'].includes(amenity)) return 'cafeterias-matcha';
    if (P_RAMEN.js.test(dish)) return 'ramen';
    if (P_SUSHI.js.test(dish)) return 'sushi';
    if (P_IZAKAYA.js.test(dish)) return 'izakayas';
    return 'restaurantes-japoneses';
  }
  return null;
}

/** Para informes: ¿el nombre por sí solo delata relación con Japón? */
export const hasJapaneseName = (name: string): boolean => P_SHOP.js.test(name);
