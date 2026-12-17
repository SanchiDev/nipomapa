/**
 * Filtros de calidad de datos para /admin.
 *
 * «Posibles fantasmas»: lugares publicados, sin verificar, que no tienen web, teléfono,
 * horario ni dirección de calle. Suelen ser nodos de OSM que sólo traían nombre y cocina
 * (como el de Talarn): un local cerrado hace años o mal situado. Al importarlos ahora se
 * descartan (lowConfidenceReason() en scripts/lib/osm-rules.ts); este filtro sirve para
 * localizar los que ya estaban publicados.
 *
 * «Vacío» es null: tanto la importación (fieldsFrom) como el formulario de /admin guardan
 * null cuando no hay valor, nunca una cadena vacía.
 */

/** Campos que, si alguno tiene valor, respaldan que el lugar existe. */
export const GHOST_EMPTY_FIELDS = ['website', 'phone', 'opening_hours', 'address_street'] as const;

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
  let q = (query as unknown as Filterable).eq('status', 'published').eq('is_verified', false);
  for (const field of GHOST_EMPTY_FIELDS) q = q.is(field, null);
  return q as unknown as T;
}
