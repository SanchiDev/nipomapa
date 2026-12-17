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
  | { kind: 'dns'; code: string }
  | { kind: 'network'; code: string };

/**
 * ¿Cuenta como «web caída»? Sólo dos casos claros: el dominio no existe (ENOTFOUND /
 * ENODATA) o el servidor responde 404 o 410. Un 403, un 429 o un 5xx suelen ser
 * antibots o caídas temporales; un fallo de red o de certificado, también dudoso.
 */
export function isDeadWeb(r: WebCheck): boolean {
  if (r.kind === 'dns') return r.code === 'ENOTFOUND' || r.code === 'ENODATA';
  if (r.kind === 'http') return r.status === 404 || r.status === 410;
  return false;
}

export const describeWeb = (r: WebCheck): string =>
  r.kind === 'ok' ? `HTTP ${r.status}` : r.kind === 'http' ? `HTTP ${r.status}` : r.kind === 'dns' ? `DNS ${r.code}` : r.code;
