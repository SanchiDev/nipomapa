/**
 * Reglas puras de npm run auditar:calidad (sin red ni base de datos, para probarlas con
 * npm run test:osm):
 *  - enrichmentPatch(): qué campos de un lugar se pueden completar con las etiquetas
 *    actuales de OSM (incluidas las alternativas contact:*, redes y wikidata) o con la
 *    dirección del edificio o centro comercial que lo contiene.
 *  - classifyWeb(): si el resultado de comprobar una web cuenta como «web caída».
 */

type Tags = Record<string, string>;

/** Campos de places que la auditoría puede completar (sólo si están vacíos y no bloqueados). */
export interface PlaceFields {
  address_street: string | null;
  address_postcode: string | null;
  phone: string | null;
  website: string | null;
  email: string | null;
  social: Record<string, string> | null;
  opening_hours: string | null;
  wikidata_qid: string | null;
  locked_fields: string[] | null;
}

export interface Enrichment {
  /** Cambios para places (vacío si no hay nada que completar). */
  patch: Partial<Omit<PlaceFields, 'locked_fields'>>;
  /** Nombres de los campos completados, para el informe. */
  fields: string[];
  /** La dirección viene del edificio o centro comercial que lo contiene. */
  addressFromEnclosing: boolean;
  /** Tiene brand=* (no hay columna para ello: sólo se informa). */
  brand: string | null;
}

const first = (tags: Tags, keys: string[]): string | null => {
  for (const k of keys) {
    const v = tags[k]?.trim();
    if (v) return v;
  }
  return null;
};

/** Varios teléfonos («+34 1; +34 2»): el primero. */
const firstValue = (v: string | null): string | null => v?.split(';')[0]?.trim() || null;

const httpUrl = (v: string | null): string | null => (v && /^https?:\/\/\S+$/i.test(v) ? v : null);

/** Perfil de una red social como URL: acepta URL, «@usuario» o «usuario». */
export function socialUrl(network: 'instagram' | 'facebook', value: string | null): string | null {
  if (!value) return null;
  const v = value.trim();
  if (/^https?:\/\//i.test(v)) return httpUrl(v);
  const handle = v.replace(/^@/, '').replace(/^(www\.)?(instagram|facebook)\.com\//i, '').replace(/\/+$/, '');
  if (!/^[\w.\-]{1,100}$/.test(handle)) return null;
  return `https://www.${network}.com/${handle}`;
}

const streetOf = (tags: Tags): string | null => {
  const street = first(tags, ['addr:street', 'addr:place']);
  if (!street) return null;
  return [street, tags['addr:housenumber']?.trim()].filter(Boolean).join(' ');
};

/**
 * Elemento que contiene el nodo y sirve para darle dirección: un edificio, centro
 * comercial o local con addr:street. Fuera límites administrativos y usos del suelo.
 */
export function pickEnclosing(candidates: Tags[]): Tags | null {
  const usable = candidates.filter((t) => streetOf(t) && !t['boundary'] && !t['admin_level'] && !t['landuse'] && !t['place']);
  const rank = (t: Tags): number => (t['shop'] === 'mall' ? 0 : t['building'] ? 1 : 2);
  return usable.sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

/**
 * Campos que se pueden completar. Nunca pisa un valor que ya exista ni un campo en
 * locked_fields (editado a mano).
 */
export function enrichmentPatch(place: PlaceFields, tags: Tags, enclosing: Tags | null): Enrichment {
  const locked = new Set(place.locked_fields ?? []);
  const patch: Enrichment['patch'] = {};
  const fields: string[] = [];
  const can = (k: keyof PlaceFields): boolean => !locked.has(k) && (place[k] === null || place[k] === undefined || place[k] === '');
  const set = <K extends keyof Enrichment['patch']>(k: K, v: Enrichment['patch'][K] | null): void => {
    if (v === null || v === undefined || !can(k)) return;
    patch[k] = v;
    fields.push(k);
  };

  set('phone', firstValue(first(tags, ['phone', 'contact:phone', 'contact:mobile', 'mobile'])));
  set('website', httpUrl(first(tags, ['website', 'contact:website', 'url'])));
  set('email', firstValue(first(tags, ['email', 'contact:email'])));
  const qid = first(tags, ['wikidata']);
  set('wikidata_qid', qid && /^Q[0-9]+$/.test(qid) ? qid : null);
  const hours = first(tags, ['opening_hours']);
  set('opening_hours', hours && !/^(off|closed)$/i.test(hours) ? hours : null);

  const social: Record<string, string> = {};
  const ig = socialUrl('instagram', first(tags, ['contact:instagram', 'instagram']));
  const fb = socialUrl('facebook', first(tags, ['contact:facebook', 'facebook']));
  if (ig) social['instagram'] = ig;
  if (fb) social['facebook'] = fb;
  const currentSocial = place.social ?? {};
  if (!locked.has('social') && Object.keys(social).some((k) => !currentSocial[k])) {
    patch.social = { ...social, ...currentSocial };
    fields.push('social');
  }

  let addressFromEnclosing = false;
  const own = streetOf(tags);
  const enc = own ? null : enclosing;
  const street = own ?? (enc ? streetOf(enc) : null);
  if (street && can('address_street')) {
    set('address_street', street);
    addressFromEnclosing = !own;
  }
  const postcode = (own ? tags : enc ?? {})['addr:postcode']?.trim();
  if (street) set('address_postcode', postcode && /^[0-5][0-9]{4}$/.test(postcode) ? postcode : null);

  return { patch, fields, addressFromEnclosing, brand: first(tags, ['brand']) };
}

/** Resultado de comprobar una web. */
export type WebCheck =
  | { kind: 'ok'; status: number }
  | { kind: 'http'; status: number }
  /** La página da 404/410 pero la raíz del dominio responde: la web sigue viva (URL movida). */
  | { kind: 'moved'; status: number }
  /** Plataforma que ya no sirve nada aunque el negocio siga (business.site de Google…). */
  | { kind: 'ignored'; reason: string }
  | { kind: 'dns'; code: string }
  | { kind: 'network'; code: string };

/**
 * ¿Cuenta como «web caída»? Sólo dos casos claros: el dominio no existe (ENOTFOUND /
 * ENODATA) o la RAÍZ del dominio responde 404 o 410 (checkWeb() comprueba la raíz cuando
 * falla una página interior: las cadenas cambian sus URLs de locales sin cerrar). Un 403,
 * un 429 o un 5xx suelen ser antibots o caídas temporales; un fallo de red o de
 * certificado, también dudoso.
 */
export function isDeadWeb(r: WebCheck): boolean {
  if (r.kind === 'dns') return r.code === 'ENOTFOUND' || r.code === 'ENODATA';
  if (r.kind === 'http') return r.status === 404 || r.status === 410;
  return false;
}

export const describeWeb = (r: WebCheck): string =>
  r.kind === 'ok' || r.kind === 'http'
    ? `HTTP ${r.status}`
    : r.kind === 'moved'
      ? `página ${r.status}, dominio activo`
      : r.kind === 'ignored'
        ? r.reason
        : r.kind === 'dns'
          ? `DNS ${r.code}`
          : r.code;

/**
 * Plataformas de webs que se apagaron enteras: un 404 allí no dice nada del negocio.
 * Google cerró los sitios de Business Profile (*.business.site, *.negocio.site) en 2024.
 */
export function ignoredPlatform(url: string): string | null {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (/(^|\.)(business\.site|negocio\.site)$/.test(host)) return 'web de Google Business (cerrada por Google)';
  return null;
}

/** URL de la raíz del dominio, o null si ya es la raíz. */
export function rootOf(url: string): string | null {
  try {
    const u = new URL(url);
    if ((u.pathname === '/' || u.pathname === '') && !u.search) return null;
    return `${u.protocol}//${u.host}/`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------
// Clasificación de la cola de revisión (17/12/2026)
//
// Prioridad: no archivar nunca un negocio abierto (Calonge Còmics). Por eso:
//  - «cierre-probable» exige pruebas fuertes o dos señales independientes;
//  - una sola señal de respaldo basta para sacar un sitio de la cola («respaldado»): el
//    único coste de equivocarse ahí es que un fantasma tarde más en salir;
//  - las señales débiles (antigüedad, aislamiento, municipio pequeño…) sólo ordenan.
// El script nunca cierra ni archiva: sólo clasifica. Decide una persona en /admin.
// ---------------------------------------------------------------------------------------

export type ReviewGroup = 'cierre-probable' | 'revisar' | 'respaldado';

export interface Signals {
  /** El elemento OSM enlazado ya no existe. */
  osmMissing: boolean;
  /** OSM lo marca como cerrado (closureReason), o null. */
  closedReason: string | null;
  /** Web que no resuelve o da 404/410 en dos comprobaciones. */
  webDead: boolean;
  webDetail: string | null;
  /** Versión y fecha del último cambio del elemento OSM (out meta), o null si no se sabe. */
  version: number | null;
  editedAt: Date | null;
  /** Comercios y locales a 75 m y a 150 m (sin contar el propio), o null si no se sabe. */
  commerce75: number | null;
  commerce150: number | null;
  /** Nombre de cadena conocida (brand=* o Name Suggestion Index), o null. */
  chain: string | null;
  /** Etiqueta específica que describe un negocio concreto (shop=comics, leisure=dojo…). */
  explicitTag: string | null;
  smallMunicipality: boolean;
  gastronomy: boolean;
  oneWord: boolean;
}

export interface Classification {
  group: ReviewGroup;
  /** Más alto = más arriba en su grupo. */
  score: number;
  /** Pruebas que se enseñan en /admin, de la más a la menos importante. */
  evidence: string[];
}

/** Calle comercial: al menos estos comercios a 75 m. */
export const COMMERCIAL_STREET_MIN = 3;
/**
 * En un municipio con muy pocos sitios en NipoMapa, 3 comercios a 75 m son cualquier
 * plaza del pueblo: hacen falta más. El nodo fantasma de Talarn (Ryokan Sushi) tenía 3.
 */
export const COMMERCIAL_STREET_MIN_SMALL = 5;
/** Edición reciente: menos de estos años desde el último cambio en OSM. */
export const RECENT_EDIT_YEARS = 3;
/** Edición muy antigua: al menos estos años sin cambios. */
export const OLD_EDIT_YEARS = 6;

const YEAR_MS = 365.25 * 24 * 3600 * 1000;

export function classify(s: Signals, now: Date = new Date()): Classification {
  const age = s.editedAt ? (now.getTime() - s.editedAt.getTime()) / YEAR_MS : null;
  const year = s.editedAt?.getUTCFullYear();

  const old = age !== null && age >= OLD_EDIT_YEARS;
  const backing: string[] = [];
  const notes: string[] = [];
  const streetMin = s.smallMunicipality ? COMMERCIAL_STREET_MIN_SMALL : COMMERCIAL_STREET_MIN;
  if (s.commerce75 !== null && s.commerce75 >= streetMin) backing.push(`Calle comercial: ${s.commerce75} comercios a 75 m`);
  // Crear no es confirmar (el nodo fantasma de Talarn se creó en 2024, versión 1): sólo
  // respalda una edición posterior a la creación (versión ≥ 2) reciente.
  if (age !== null && age < RECENT_EDIT_YEARS) {
    if (s.version !== null && s.version >= 2) backing.push(`Editado en OSM en ${year}`);
    else notes.push(`Creado en OSM en ${year}, sin cambios después`);
  }
  // Las cadenas también cierran locales: una cadena en un nodo v1 viejo no respalda nada.
  if (s.chain) {
    if (s.version === 1 && old) notes.push(`Cadena conocida: ${s.chain} (nodo viejo sin tocar)`);
    else backing.push(`Cadena conocida: ${s.chain}`);
  }

  const weak: string[] = [];
  let score = 0;
  if (s.webDead) {
    score += 5;
    weak.push(`Web caída (${s.webDetail ?? '404'})`);
  }
  if (s.version === 1) {
    score += 3;
    weak.push('Versión 1 en OSM (nunca retocado)');
  }
  if (old) {
    score += age >= 10 ? 6 : 4;
    weak.push(`Sin cambios en OSM desde ${year}`);
  }
  if (s.commerce150 === 0) {
    score += 3;
    weak.push('Aislado: ningún comercio a 150 m');
  }
  if (s.smallMunicipality) {
    score += 2;
    weak.push('Municipio con pocos sitios');
  }
  if (s.gastronomy) {
    score += 2;
    weak.push('Gastronomía');
  }
  if (s.oneWord) {
    score += 1;
    weak.push('Nombre de una palabra');
  }
  if (s.explicitTag) {
    score -= 3;
    weak.push(`Etiqueta específica: ${s.explicitTag}`);
  }

  // Pruebas fuertes: una persona ha borrado el elemento o lo ha marcado cerrado en OSM (y
  // el sitio no tiene contacto propio o su web ha caído: segunda señal).
  if (s.osmMissing) return { group: 'cierre-probable', score: 100 + score, evidence: ['Borrado en OSM', ...weak] };
  if (s.closedReason) return { group: 'cierre-probable', score: 90 + score, evidence: [s.closedReason.replace(/^cerrado en OSM/, 'Cerrado en OSM'), ...weak] };
  // Web caída + otra señal independiente de abandono, y nada que lo respalde. Un dojo, una
  // asociación o una tienda especializada dejan caducar el dominio sin cerrar: a revisar.
  // Web caída + sin cambios en OSM desde hace años: cierre probable aunque esté en una
  // calle comercial o sea de una cadena (18/12/2026, Baratie, vullSUSHI, Ramen House): en
  // una calle comercial el local suele haber cambiado de negocio sin que nadie toque OSM.
  if (s.webDead && old && !s.explicitTag) return { group: 'cierre-probable', score: 60 + score, evidence: [...weak, ...backing, ...notes] };
  const abandoned = s.version === 1 || s.commerce150 === 0;
  if (s.webDead && abandoned && backing.length === 0 && !s.explicitTag) return { group: 'cierre-probable', score: 50 + score, evidence: [...weak, ...notes] };
  // Una web caída con respaldo es un caso mixto: a revisar, no fuera.
  if (backing.length > 0 && !s.webDead) return { group: 'respaldado', score, evidence: [...backing, ...weak, ...notes] };
  return { group: 'revisar', score, evidence: [...weak, ...backing, ...notes] };
}

/** Etiquetas que describen un negocio concreto, no un punto genérico. */
export function explicitTagOf(tags: Tags): string | null {
  const shop = tags['shop'];
  if (shop && ['comics', 'anime', 'books', 'games', 'video_games', 'collector', 'model', 'pottery', 'tea', 'japanese'].includes(shop)) return `shop=${shop}`;
  for (const k of ['leisure', 'amenity']) if (tags[k] === 'dojo') return `${k}=dojo`;
  if (tags['garden:type'] === 'japanese') return 'garden:type=japanese';
  return null;
}

const plainWords = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(' ');

/**
 * Cadena conocida: brand=* en OSM, o nombre igual a una cadena del Name Suggestion Index
 * (scripts/data/cadenas-nsi.json) o que empieza por ella («Sushi Shop Gran Vía»).
 */
export function chainOf(name: string, tags: Tags, chains: ReadonlySet<string>): string | null {
  const brand = tags['brand']?.trim();
  if (brand) return brand;
  const n = plainWords(name);
  if (!n) return null;
  if (chains.has(n)) return name;
  const words = n.split(' ');
  for (let k = words.length - 1; k >= 1; k--) {
    const prefix = words.slice(0, k).join(' ');
    if (prefix.length >= 5 && chains.has(prefix)) return prefix;
  }
  return null;
}

/** Comercios y locales que cuentan para «calle comercial» (valores exactos para Overpass). */
export const COMMERCE: Record<string, string[] | true> = {
  shop: true,
  office: true,
  craft: true,
  amenity: ['restaurant', 'cafe', 'bar', 'pub', 'fast_food', 'ice_cream', 'pharmacy', 'bank', 'dentist', 'clinic', 'post_office'],
};

/** ¿El propio elemento cuenta como comercio? (para no contarse a sí mismo). */
export const isCommerce = (tags: Tags): boolean =>
  Object.entries(COMMERCE).some(([k, v]) => tags[k] !== undefined && (v === true || v.includes(tags[k] as string)));
