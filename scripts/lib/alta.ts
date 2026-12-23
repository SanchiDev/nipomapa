/**
 * Reglas puras del alta asistida (npm run alta): qué forma tiene una ficha, qué se valida y
 * de dónde sale su ubicación. Sin red ni base de datos: se prueba en alta.test.ts.
 */
import { formatOpeningHours } from '../../src/lib/opening-hours.ts';
import { coreName, distanceM, sameName } from './dedupe.ts';

/** Subcategorías vigentes. Con base de datos manda la tabla categories. */
export const SUBCATEGORIAS = [
  'restaurantes-japoneses', 'ramen', 'sushi', 'izakayas', 'cafeterias-matcha',
  'manga-anime', 'supermercados-asiaticos', 'librerias', 'ceramica-papeleria', 'karaoke',
  'artes-marciales', 'centros-culturales', 'jardines-japoneses', 'parques', 'embajada-consulados',
] as const;

/** Lo que hay que respaldar con una fuente si se rellena. */
export const CON_FUENTE = ['name_ja', 'address_street', 'address_postcode', 'phone', 'website', 'opening_hours', 'price_level', 'textos'] as const;

export interface Fuente {
  url: string;
  /** Campos de CON_FUENTE que salen de esta página («textos» = datos del resumen y la descripción). */
  campos: string[];
}

export interface Ficha {
  name: string;
  ciudad: string;
  category: string;
  summary_es: string;
  description_es: string;
  name_ja: string | null;
  address_street: string | null;
  address_postcode: string | null;
  phone: string | null;
  website: string | null;
  opening_hours: string | null;
  price_level: number | null;
  /** Elemento de OSM que ES el sitio (no el edificio que lo contiene). */
  osm: string | null;
  /** Coordenadas propias, solo si no hay portal ni OSM: in situ o sobre la ortofoto del PNOA. Nunca de Google. */
  coords: { lat: number; lon: number; fuente: string } | null;
  fuentes: Fuente[];
  /** Dudas para Álvaro: datos no encontrados, fuentes que se contradicen… */
  avisos: string[];
}

export interface Revision {
  ficha: Ficha | null;
  errores: string[];
  avisos: string[];
}

/** Google (prohibido) y agregadores que republican sus datos. */
const FORBIDDEN_HOST = /(^|\.)(google\.[a-z.]+|goo\.gl|g\.page|g\.co|googleapis\.com|googleusercontent\.com|gstatic\.com|business\.site|wanderlog\.com|wanderboat\.ai)$/i;

export function forbiddenSource(url: string): boolean {
  try {
    return FORBIDDEN_HOST.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

const isHttp = (s: string): boolean => {
  try {
    return /^https?:$/.test(new URL(s).protocol);
  } catch {
    return false;
  }
};

/** «913 00 26 31» → «+34 913 00 26 31»; respeta los que ya llevan prefijo. */
export function normalizePhone(raw: string): string | null {
  const s = raw.trim().replace(/^00/, '+').replace(/[.\-()]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!/^\+?[\d ]+$/.test(s)) return null;
  const digits = s.replace(/\D/g, '');
  if (s.startsWith('+')) return digits.length >= 10 && digits.length <= 15 ? s : null;
  if (digits.length === 11 && digits.startsWith('34')) return `+${s}`;
  return /^[6789]\d{8}$/.test(digits) ? `+34 ${s}` : null;
}

const KNOWN_KEYS = new Set([
  'name', 'ciudad', 'category', 'summary_es', 'description_es', 'name_ja', 'address_street', 'address_postcode', 'phone', 'website',
  'opening_hours', 'price_level', 'osm', 'coords', 'fuentes', 'avisos',
]);

export function revisar(input: unknown, categorias: readonly string[] = SUBCATEGORIAS): Revision {
  const errores: string[] = [];
  const avisos: string[] = [];
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return { ficha: null, errores: ['La ficha no es un objeto JSON.'], avisos };
  const o = input as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!KNOWN_KEYS.has(k)) errores.push(`Campo desconocido: «${k}».`);

  const str = (k: string, max: number, required = false): string | null => {
    const v = o[k];
    if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) {
      if (required) errores.push(`Falta ${k}.`);
      return null;
    }
    if (typeof v !== 'string') {
      errores.push(`${k} debe ser texto.`);
      return null;
    }
    const t = v.trim();
    if (t.length > max) errores.push(`${k}: ${t.length} caracteres (máximo ${max}).`);
    return t;
  };

  const ficha: Ficha = {
    name: str('name', 160, true) ?? '',
    ciudad: str('ciudad', 100, true) ?? '',
    category: str('category', 60, true) ?? '',
    summary_es: str('summary_es', 300, true) ?? '',
    description_es: str('description_es', 20_000, true) ?? '',
    name_ja: str('name_ja', 160),
    address_street: str('address_street', 200),
    address_postcode: str('address_postcode', 5),
    phone: str('phone', 30),
    website: str('website', 300),
    opening_hours: str('opening_hours', 300),
    price_level: null,
    osm: str('osm', 40),
    coords: null,
    fuentes: [],
    avisos: Array.isArray(o['avisos']) ? o['avisos'].filter((a): a is string => typeof a === 'string') : [],
  };

  if (ficha.category && !categorias.includes(ficha.category)) errores.push(`Subcategoría «${ficha.category}» desconocida. Válidas: ${categorias.join(', ')}.`);
  if (ficha.name_ja && !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ficha.name_ja)) errores.push('name_ja no contiene escritura japonesa.');
  if (ficha.address_postcode && !/^[0-5]\d{4}$/.test(ficha.address_postcode)) errores.push('address_postcode no es un código postal español.');
  if (ficha.website && !isHttp(ficha.website)) errores.push('website debe empezar por http:// o https://.');
  if (ficha.website && forbiddenSource(ficha.website)) errores.push('website no puede ser una página de Google.');
  if (ficha.osm && !/^(node|way|relation)\/\d+$/.test(ficha.osm)) errores.push('osm debe ser «node/123», «way/123» o «relation/123».');
  if (ficha.opening_hours && !formatOpeningHours(ficha.opening_hours)) {
    errores.push('opening_hours no está en formato OSM (ejemplo: Tu-Fr 11:30-14:30,17:30-20:00; Sa 11:30-17:00).');
  }
  if (ficha.phone) {
    const phone = normalizePhone(ficha.phone);
    if (phone) ficha.phone = phone;
    else errores.push(`Teléfono no válido: «${ficha.phone}».`);
  }
  const price = o['price_level'];
  if (price !== undefined && price !== null) {
    if (typeof price === 'number' && Number.isInteger(price) && price >= 1 && price <= 4) ficha.price_level = price;
    else errores.push('price_level debe ser 1, 2, 3 o 4.');
  }

  const c = o['coords'] as Record<string, unknown> | null | undefined;
  if (c !== undefined && c !== null) {
    const { lat, lon, fuente } = c;
    if (typeof lat !== 'number' || typeof lon !== 'number' || lat < 27 || lat > 44.5 || lon < -18.5 || lon > 4.6) errores.push('coords fuera de España o no válidas.');
    else if (typeof fuente !== 'string' || !fuente.trim()) errores.push('coords necesita «fuente».');
    else if (/google|goo\.gl/i.test(fuente)) errores.push('coords no puede salir de Google.');
    else ficha.coords = { lat, lon, fuente: fuente.trim() };
  }

  for (const f of Array.isArray(o['fuentes']) ? (o['fuentes'] as unknown[]) : []) {
    const { url, campos } = (f ?? {}) as Record<string, unknown>;
    if (typeof url !== 'string' || !isHttp(url)) errores.push('Cada fuente necesita una url http(s).');
    else if (forbiddenSource(url)) errores.push(`Fuente no permitida (Google o copia de sus datos): ${url}`);
    else ficha.fuentes.push({ url, campos: Array.isArray(campos) ? campos.filter((x): x is string => typeof x === 'string') : [] });
  }
  const covered = new Set(ficha.fuentes.flatMap((f) => f.campos));
  for (const k of covered) if (!(CON_FUENTE as readonly string[]).includes(k)) errores.push(`Campo de fuente desconocido: «${k}».`);
  for (const k of CON_FUENTE) {
    const filled = k === 'textos' ? Boolean(ficha.summary_es || ficha.description_es) : ficha[k] !== null;
    if (filled && !covered.has(k)) errores.push(`${k} no tiene fuente: indica de qué página sale o déjalo vacío.`);
  }

  if (ficha.summary_es.length > 200) avisos.push(`Resumen de ${ficha.summary_es.length} caracteres: Google suele cortarlo hacia los 160.`);
  if (ficha.description_es && ficha.description_es.length < 200) avisos.push('Descripción muy corta (menos de 200 caracteres).');
  for (const k of ['address_street', 'phone', 'website', 'opening_hours'] as const) if (!ficha[k]) avisos.push(`Sin ${k}.`);
  return { ficha, errores, avisos };
}

export interface Existente {
  id: string | null;
  name: string;
  slug: string;
  status: string;
  lon: number;
  lat: number;
  city: string | null;
}

export type Parecido = Existente & { distance: number };

/** Mismo nombre a menos de 50 m = duplicado (bloquea); a menos de 1 km = posible (avisa). */
export function duplicados(name: string, lon: number, lat: number, places: readonly Existente[]): { seguros: Parecido[]; posibles: Parecido[] } {
  const near = places
    .map((p) => ({ ...p, distance: distanceM(lon, lat, p.lon, p.lat) }))
    .filter((p) => p.distance < 1000 && sameName(name, p.name))
    .sort((a, b) => a.distance - b.distance);
  return { seguros: near.filter((p) => p.distance < 50), posibles: near.filter((p) => p.distance >= 50) };
}

/** Fichas con un nombre parecido en cualquier parte, las del municipio primero (antes de investigar). */
export function parecidos(name: string, city: string, places: readonly Existente[]): Existente[] {
  const inCity = (p: Existente) => p.city !== null && coreName(p.city) === coreName(city);
  return places.filter((p) => sameName(name, p.name)).sort((a, b) => Number(inCity(b)) - Number(inCity(a))).slice(0, 8);
}

/** Primer slug libre: nombre, nombre-ciudad, nombre-ciudad-2… */
export function slugLibre(base: string, city: string, taken: ReadonlySet<string>): string {
  const withCity = `${base}-${city}`;
  const options = [base, withCity, ...Array.from({ length: 20 }, (_, i) => `${withCity}-${i + 2}`)];
  const free = options.find((s) => s.length >= 2 && !taken.has(s));
  if (!free) throw new Error(`No queda ningún slug libre para «${base}».`);
  return free;
}
