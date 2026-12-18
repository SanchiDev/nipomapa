/**
 * Texto de la ficha /sitio/[slug] armado sólo con datos reales del sitio (categoría,
 * municipio, horario, precio, verificación, cuántos hay como él en su municipio y qué
 * tiene cerca). Sin IA y sin inventar: si falta un dato, su frase no aparece.
 *
 * Para que 2.000 fichas no se lean iguales, varias frases tienen dos redacciones y cada
 * ficha elige siempre la misma (según su slug): el texto no cambia entre visitas.
 *
 * También «Cerca de aquí»: los sitios más próximos de la misma provincia, calculados en
 * el Worker con la lista que ya se carga para los enlaces a /explorar (sin RPC nueva).
 */
import type { CategoryTree } from './categories';
import type { ExplorePlace } from './explore';
import { lngLat } from './geo';
import { weeklyHours } from './opening-hours';
import type { Category, Place, Region } from './types';

interface Noun {
  /** Singular sin artículo: «restaurante japonés». */
  sg: string;
  /** Plural: «restaurantes japoneses». */
  pl: string;
  fem?: true;
}

const NOUNS: Record<string, Noun> = {
  gastronomia: { sg: 'sitio de comida japonesa', pl: 'sitios de comida japonesa' },
  'restaurantes-japoneses': { sg: 'restaurante japonés', pl: 'restaurantes japoneses' },
  ramen: { sg: 'local de ramen y fideos', pl: 'locales de ramen y fideos' },
  sushi: { sg: 'restaurante de sushi', pl: 'restaurantes de sushi' },
  izakayas: { sg: 'izakaya', pl: 'izakayas', fem: true },
  'cafeterias-matcha': { sg: 'cafetería de matcha y dulces', pl: 'cafeterías de matcha y dulces', fem: true },
  'pastelerias-japonesas': { sg: 'pastelería japonesa', pl: 'pastelerías japonesas', fem: true },
  karaoke: { sg: 'karaoke', pl: 'karaokes' },
  tiendas: { sg: 'tienda de temática japonesa', pl: 'tiendas de temática japonesa', fem: true },
  'manga-anime': { sg: 'tienda de manga y anime', pl: 'tiendas de manga y anime', fem: true },
  'supermercados-asiaticos': { sg: 'supermercado asiático', pl: 'supermercados asiáticos' },
  librerias: { sg: 'librería', pl: 'librerías', fem: true },
  'ceramica-papeleria': { sg: 'tienda de cerámica, papelería y regalos', pl: 'tiendas de cerámica, papelería y regalos', fem: true },
  'artesania-japonesa': { sg: 'tienda de artesanía y regalos', pl: 'tiendas de artesanía y regalos', fem: true },
  cultura: { sg: 'espacio de cultura japonesa', pl: 'espacios de cultura japonesa' },
  'artes-marciales': { sg: 'dojo de artes marciales', pl: 'dojos de artes marciales' },
  'centros-culturales': { sg: 'espacio de cultura japonesa', pl: 'espacios de cultura japonesa' },
  museos: { sg: 'museo o colección', pl: 'museos y colecciones' },
  asociaciones: { sg: 'asociación', pl: 'asociaciones', fem: true },
  naturaleza: { sg: 'espacio verde de inspiración japonesa', pl: 'espacios verdes de inspiración japonesa' },
  'jardines-japoneses': { sg: 'jardín japonés', pl: 'jardines japoneses' },
  parques: { sg: 'parque', pl: 'parques' },
  instituciones: { sg: 'sede diplomática de Japón', pl: 'sedes diplomáticas de Japón', fem: true },
  oficial: { sg: 'sede diplomática de Japón', pl: 'sedes diplomáticas de Japón', fem: true },
  'embajada-consulados': { sg: 'sede diplomática de Japón', pl: 'sedes diplomáticas de Japón', fem: true },
  organismos: { sg: 'organismo relacionado con Japón', pl: 'organismos relacionados con Japón' },
};
const FALLBACK_NOUN: Noun = { sg: 'sitio relacionado con Japón', pl: 'sitios relacionados con Japón' };

export function nounFor(category: Category, root: Category): Noun {
  return NOUNS[category.slug] ?? NOUNS[root.slug] ?? FALLBACK_NOUN;
}

const DAY_PL = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábados', 'domingos'];
const PRICE = ['económico', 'moderado', 'alto', 'muy alto'];

/** Hash estable del slug: elige siempre la misma redacción para la misma ficha. */
function pick(slug: string, salt: string, options: number): number {
  let h = 2166136261;
  for (const ch of `${salt}:${slug}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0) % options;
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function listNames(names: string[]): string {
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} y ${names[names.length - 1]}` : (names[0] ?? '');
}

/** «a 350 m», «a 1,2 km», «a 35 km». */
export function formatDistance(m: number): string {
  if (m < 1000) return `a ${Math.max(10, Math.round(m / 10) * 10)} m`;
  if (m < 10_000) return `a ${(m / 1000).toFixed(1).replace('.', ',')} km`;
  return `a ${Math.round(m / 1000)} km`;
}

function haversine([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(a));
}

export interface NearbyPlace {
  slug: string;
  name: string;
  category: string;
  town: string | null;
  meters: number;
}

/** Radio de «Cerca de aquí»; más allá, el bloque pasa a «Más sitios en <provincia>». */
export const NEARBY_RADIUS_M = 3000;
const NEARBY_MAX = 6;
const FALLBACK_MAX = 4;

/**
 * Sitios de la provincia ordenados por distancia (sin el propio). `near` = hay alguno a
 * menos de NEARBY_RADIUS_M: sólo esos (hasta 6); si no, los 4 más próximos de la provincia.
 */
export function nearbyPlaces(
  self: { slug: string; location: Place['location'] },
  pool: ExplorePlace[],
  tree: CategoryTree,
): { near: boolean; places: NearbyPlace[] } {
  const origin = lngLat(self.location);
  if (!origin) return { near: false, places: [] };
  const sorted = pool
    .filter((p) => p.slug !== self.slug)
    .map((p) => {
      const at = lngLat(p.location);
      return at
        ? {
            slug: p.slug,
            name: p.name,
            category: tree.byId.get(p.primary_category_id)?.name_es ?? 'Sitio',
            town: p.municipality?.name ?? null,
            meters: haversine(origin, at),
          }
        : null;
    })
    .filter((p): p is NearbyPlace => p !== null)
    .sort((a, b) => a.meters - b.meters);
  const close = sorted.filter((p) => p.meters <= NEARBY_RADIUS_M).slice(0, NEARBY_MAX);
  return close.length ? { near: true, places: close } : { near: false, places: sorted.slice(0, FALLBACK_MAX) };
}

interface PlaceTextInput {
  place: Place;
  category: Category;
  root: Category;
  municipality: Region | null;
  province: Region | null;
  /** Sitios abiertos de la provincia (los de /explorar), o null si no se cargaron. */
  provincePlaces: ExplorePlace[] | null;
  /** Ids de su categoría y descendientes (para contar los «como él» del municipio). */
  categoryIds: Set<number>;
  nearby: NearbyPlace[];
  /** El horario viene de OpenStreetMap (se dice al citarlo si no está verificado). */
  hoursFromOsm: boolean;
}

/** Hora y días en una frase: «abre todos los días salvo los lunes, a mediodía y por la noche». */
function hoursPhrase(raw: string | null, gastro: boolean): string | null {
  const w = weeklyHours(raw);
  if (!w) return null;
  if (w.always) return 'abre las 24 horas, todos los días';
  const open = w.openDays.map((on, i) => (on ? i : -1)).filter((i) => i >= 0);
  const closed = w.openDays.map((on, i) => (on ? -1 : i)).filter((i) => i >= 0);
  let days: string;
  if (open.length === 7) days = 'abre todos los días';
  else if (open.length === 6) days = `abre todos los días salvo los ${DAY_PL[closed[0]!]}`;
  else if (open.length === 5 && closed.join() === '5,6') days = 'abre de lunes a viernes';
  else if (open.join() === '5,6') days = 'abre solo los fines de semana';
  else if (open.length === 1) days = `abre solo los ${DAY_PL[open[0]!]}`;
  else days = `abre ${open.length} días a la semana`;
  let when = '';
  if (gastro) {
    if (w.lunch && w.dinner) when = ', a mediodía y por la noche';
    else if (w.lunch) when = ', solo a mediodía';
    else if (w.dinner) when = ', solo por la noche';
  } else if (w.morning) when = ', desde por la mañana';
  const late = w.late ? ' y cierra pasada la medianoche' : '';
  return `${days}${when}${late}`;
}

export interface PlaceText {
  /** Frases en orden; se pintan como un párrafo. */
  sentences: string[];
  /** Meta description (≤ 160 caracteres) cuando no hay summary_es. */
  description: string;
}

export function placeText({ place, category, root, municipality, province, provincePlaces, categoryIds, nearby, hoursFromOsm }: PlaceTextInput): PlaceText {
  const noun = nounFor(category, root);
  const art = noun.fem ? 'una' : 'un';
  const closed = place.operational_status === 'permanently_closed';
  const gastro = root.slug === 'gastronomia';
  const where = municipality
    ? province && province.name !== municipality.name
      ? `${municipality.name} (${province.name})`
      : municipality.name
    : province?.name ?? null;

  const sentences: string[] = [];

  // Qué es y dónde.
  if (closed) {
    sentences.push(`${place.name} era ${art} ${noun.sg}${where ? ` en ${where}` : ''} y figura como cerrado definitivamente.`);
  } else if (where && pick(place.slug, 'que', 2) === 1) {
    sentences.push(`En ${where} se encuentra ${place.name}, ${art} ${noun.sg}.`);
  } else {
    sentences.push(`${place.name} es ${art} ${noun.sg}${where ? ` en ${where}` : ''}.`);
  }
  if (place.name_ja) sentences.push(`Su nombre en japonés es ${place.name_ja}.`);
  if (place.operational_status === 'temporarily_closed') sentences.push('Ahora mismo figura como cerrado temporalmente.');

  if (!closed) {
    // Horario.
    const hours = hoursPhrase(place.opening_hours, gastro);
    if (hours) {
      const source = hoursFromOsm && !place.is_verified ? 'según el horario publicado en OpenStreetMap' : 'según su horario';
      sentences.push(pick(place.slug, 'horario', 2) === 1 ? `${capitalize(source)}, ${hours}.` : `${capitalize(hours)}, ${source}.`);
    }

    // Precio (sólo gastronomía, donde se suele buscar).
    if (gastro && place.price_level && place.price_level >= 1 && place.price_level <= 4) {
      sentences.push(`Su precio es ${PRICE[place.price_level - 1]} (${'€'.repeat(place.price_level)}).`);
    }

    // Cuántos como él hay en su municipio (lo que más ayuda en búsquedas locales).
    if (municipality && provincePlaces) {
      const same = provincePlaces.filter((p) => p.municipality?.name === municipality.name && categoryIds.has(p.primary_category_id)).length;
      if (same === 1) {
        sentences.push(`Es ${noun.fem ? 'la única' : 'el único'} ${noun.sg} de ${municipality.name} en NipoMapa.`);
      } else if (same > 1) {
        sentences.push(
          pick(place.slug, 'cuantos', 2) === 1
            ? `NipoMapa recoge ${same} ${noun.pl} en ${municipality.name}, y este es ${noun.fem ? 'una de ellas' : 'uno de ellos'}.`
            : `Es ${noun.fem ? 'una de las' : 'uno de los'} ${same} ${noun.pl} que recoge NipoMapa en ${municipality.name}.`,
        );
      }
    }

    // Lo más cercano a pie.
    const walk = nearby.filter((n) => n.meters <= 500);
    if (walk.length) {
      const names = listNames(walk.slice(0, 2).map((n) => n.name));
      sentences.push(
        walk.length === 1
          ? `A menos de 500 metros está ${names}.`
          : `A menos de 500 metros hay otros ${walk.length} sitios japoneses, como ${names}.`,
      );
    }
  }

  if (place.is_verified) {
    const when = place.verified_at ? new Date(place.verified_at).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' }) : null;
    sentences.push(`El equipo de NipoMapa ha comprobado sus datos${when ? ` (${when})` : ''}.`);
  }

  // Meta description: frases enteras mientras quepan en ~158 caracteres.
  const extra = 'Dirección, horario y cómo llegar.';
  let description = sentences[0] ?? `${place.name} en NipoMapa.`;
  for (const s of [...sentences.slice(1), extra]) {
    if (description.length + 1 + s.length > 158) continue;
    description += ` ${s}`;
  }
  if (description.length > 160) description = `${description.slice(0, 159).trimEnd()}…`;

  return { sentences, description };
}
