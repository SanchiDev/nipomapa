/**
 * Filtros de calidad de datos para /admin.
 *
 * «Posibles fantasmas»: lugares publicados, sin verificar, sin ningún dato de contacto
 * ni dirección (web, teléfono, correo, redes, horario, Wikidata ni calle). Suelen ser
 * nodos de OSM que sólo traían nombre y cocina (como el de Talarn): un local cerrado
 * hace años o mal situado. Al importarlos ahora se descartan (lowConfidenceReason() en
 * scripts/lib/osm-rules.ts); npm run auditar:calidad completa los que OSM sí respalda,
 * y este filtro sirve para revisar el resto.
 *
 * «Vacío» es null: tanto la importación (fieldsFrom) como el formulario de /admin
 * guardan null cuando no hay valor, nunca una cadena vacía. social es '{}' si no hay redes.
 *
 * Sin imports a propósito: también lo usa scripts/auditar-calidad.ts (Node).
 */

/** Campos que, si alguno tiene valor, respaldan que el lugar existe. */
export const GHOST_EMPTY_FIELDS = ['website', 'phone', 'email', 'opening_hours', 'address_street', 'wikidata_qid'] as const;

/**
 * Lo mínimo de un filtro de PostgREST que hace falta aquí (consulta o update). No es
 * genérico a propósito: inferir el tipo del builder de supabase-js desborda a TypeScript
 * («Type instantiation is excessively deep»).
 */
interface Filterable {
  eq(column: string, value: string | boolean): Filterable;
  is(column: string, value: null): Filterable;
}

/** Aplica el filtro «posibles fantasmas» a una consulta o update sobre places. */
export function ghostFilter<T extends { eq: unknown; is: unknown }>(query: T): T {
  let q = (query as unknown as Filterable).eq('status', 'published').eq('is_verified', false).eq('social', '{}');
  for (const field of GHOST_EMPTY_FIELDS) q = q.is(field, null);
  return q as unknown as T;
}

/** Ramas donde más abundan los fantasmas (locales que cierran y nadie borra en OSM). */
const RISKY_ROOTS = new Set(['gastronomia', 'tiendas']);
/** Municipio «pequeño»: como mucho este número de sitios publicados en NipoMapa. */
export const SMALL_MUNICIPALITY_MAX = 2;
/** Palabras que, solas como nombre, no identifican un local concreto. */
const GENERIC_WORDS = new Set(
  [
    'sushi', 'ramen', 'japon', 'japones', 'japonesa', 'japan', 'japanese', 'tokio', 'tokyo', 'kyoto', 'osaka', 'nippon',
    'wok', 'asia', 'asiatico', 'oriental', 'udon', 'izakaya', 'manga', 'anime', 'otaku', 'comics', 'sakura', 'zen', 'restaurante', 'bar', 'cafe',
  ],
);

const plain = (s: string): string => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Palabras del nombre (letras y cifras), sin tildes ni signos. */
export const nameWords = (name: string): string[] => plain(name).split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export interface SuspicionInput {
  name: string;
  /** Slug de la rama (gastronomia, tiendas, cultura…). */
  rootSlug: string | null;
  /** Sitios publicados en su municipio, o null si no tiene municipio asignado. */
  municipalityPlaces: number | null;
  webDead?: boolean;
  osmMissing?: boolean;
}

/**
 * Puntuación para ordenar «Posibles fantasmas» (más alta = más sospechoso) y los motivos
 * que se muestran en la fila. Arriba del todo: gastronomía o tiendas en un municipio con
 * muy pocos sitios o con un nombre genérico de una palabra («Sushi», «Tokio»).
 */
export function suspicion(i: SuspicionInput): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const risky = i.rootSlug !== null && RISKY_ROOTS.has(i.rootSlug);
  const small = i.municipalityPlaces !== null && i.municipalityPlaces <= SMALL_MUNICIPALITY_MAX;
  const words = nameWords(i.name);
  const oneWord = words.length === 1;
  const generic = oneWord && GENERIC_WORDS.has(words[0] as string);
  if (i.osmMissing) {
    score += 20;
    reasons.push('Borrado en OSM');
  }
  if (i.webDead) {
    score += 15;
    reasons.push('Web caída');
  }
  if (risky && (small || oneWord)) score += 10;
  if (risky) score += 2;
  if (small) {
    score += 3;
    reasons.push('Municipio con pocos sitios');
  }
  if (oneWord) {
    score += generic ? 4 : 2;
    reasons.push(generic ? 'Nombre genérico' : 'Nombre de una palabra');
  }
  return { score, reasons };
}
