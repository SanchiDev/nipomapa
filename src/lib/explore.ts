/**
 * Páginas SEO /explorar: provincias (regions, IGN) × categorías con lugares publicados.
 *
 * Todo sale de PostgREST con la clave pública (RLS: sólo lo publicado), sin RPC nuevas.
 * Una combinación provincia(+categoría) sólo existe si tiene al menos MIN_PLACES sitios
 * abiertos o cerrados temporalmente (los cerrados definitivamente no cuentan): por debajo,
 * 404 y fuera del índice y del sitemap, para no publicar páginas pobres.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { CategoryTree } from './categories';
import type { Category, FeaturedType, PlaceOperational, Region } from './types';
import { lngLat } from './geo';

export const MIN_PLACES = 3;

/** PostgREST corta en 1.000 filas por petición: se pagina. */
const PAGE = 1000;

/** Sitio de un listado /explorar. */
export interface ExplorePlace {
  slug: string;
  name: string;
  summary_es: string | null;
  primary_category_id: number;
  is_verified: boolean;
  featured_type: FeaturedType | null;
  operational_status: PlaceOperational;
  updated_at: string;
  location: string | { type: 'Point'; coordinates: [number, number] } | null;
  municipality: { name: string; parent_id: number | null } | null;
}

/** Fila mínima para contar sitios por provincia y categoría (índice y sitemap). */
interface CountRow {
  primary_category_id: number;
  updated_at: string;
  municipality: { parent_id: number | null } | null;
}

export interface ProvinceRegion extends Region {
  /** Comunidad autónoma (para agrupar el índice). */
  community: string | null;
}

/** Recuentos de una provincia: total y por slug de categoría (cada rama suma sus subcategorías). */
export interface ProvinceCounts {
  province: ProvinceRegion;
  total: number;
  byCategory: Map<string, number>;
  /** Última actualización de sus sitios (lastmod del sitemap). */
  updatedAt: string | null;
}

async function paged<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await fetchPage(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

/** Provincias del IGN con el nombre de su comunidad autónoma. */
export async function loadProvinces(db: SupabaseClient): Promise<ProvinceRegion[]> {
  const { data, error } = await db
    .from('regions')
    .select('id,name,slug,parent_id,community:parent_id(name)')
    .eq('level', 'provincia')
    .order('name')
    .overrideTypes<(Region & { community: { name: string } | null })[], { merge: false }>();
  if (error) throw new Error(`Provincias: ${error.message}`);
  return (data ?? []).map(({ community, ...r }) => ({ ...r, community: community?.name ?? null }));
}

export async function loadProvince(db: SupabaseClient, slug: string): Promise<ProvinceRegion | null> {
  const { data, error } = await db
    .from('regions')
    .select('id,name,slug,parent_id,community:parent_id(name)')
    .eq('level', 'provincia')
    .eq('slug', slug)
    .maybeSingle<Region & { community: { name: string } | null }>();
  if (error) throw new Error(`Provincia: ${error.message}`);
  if (!data) return null;
  const { community, ...r } = data;
  return { ...r, community: community?.name ?? null };
}

/** Ids de una categoría y de todas sus descendientes. */
export function categoryIdsUnder(tree: CategoryTree, slug: string): Set<number> {
  const root = tree.bySlug.get(slug);
  if (!root) return new Set();
  const ids = new Set([root.id]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of tree.all) {
      if (c.parent_id !== null && ids.has(c.parent_id) && !ids.has(c.id)) {
        ids.add(c.id);
        grew = true;
      }
    }
  }
  return ids;
}

/** Slugs a los que cuenta un sitio: su categoría y todos sus antepasados. */
function countedSlugs(tree: CategoryTree, categoryId: number): string[] {
  const slugs: string[] = [];
  let c: Category | undefined = tree.byId.get(categoryId);
  while (c) {
    slugs.push(c.slug);
    c = c.parent_id !== null ? tree.byId.get(c.parent_id) : undefined;
  }
  return slugs;
}

/** Recuentos de todas las provincias con algún sitio (índice /explorar y sitemap). */
export async function loadProvinceCounts(db: SupabaseClient, tree: CategoryTree): Promise<ProvinceCounts[]> {
  const [provinces, rows] = await Promise.all([
    loadProvinces(db),
    paged<CountRow>((from, to) =>
      db
        .from('places')
        .select('primary_category_id,updated_at,municipality:regions!municipality_id!inner(parent_id)')
        .eq('status', 'published')
        .neq('operational_status', 'permanently_closed')
        .order('id')
        .range(from, to)
        .overrideTypes<CountRow[], { merge: false }>(),
    ),
  ]);
  const byId = new Map(provinces.map((p) => [p.id, { province: p, total: 0, byCategory: new Map<string, number>(), updatedAt: null as string | null }]));
  for (const row of rows) {
    const entry = row.municipality?.parent_id != null ? byId.get(row.municipality.parent_id) : undefined;
    if (!entry) continue;
    entry.total++;
    if (!entry.updatedAt || row.updated_at > entry.updatedAt) entry.updatedAt = row.updated_at;
    for (const slug of countedSlugs(tree, row.primary_category_id)) entry.byCategory.set(slug, (entry.byCategory.get(slug) ?? 0) + 1);
  }
  return [...byId.values()].filter((e) => e.total > 0);
}

/** Sitios publicados (no cerrados definitivamente) de una provincia. */
export async function loadProvincePlaces(db: SupabaseClient, provinceId: number): Promise<ExplorePlace[]> {
  return paged<ExplorePlace>((from, to) =>
    db
      .from('places')
      .select('slug,name,summary_es,primary_category_id,is_verified,featured_type,operational_status,updated_at,location,municipality:regions!municipality_id!inner(name,parent_id)')
      .eq('status', 'published')
      .neq('operational_status', 'permanently_closed')
      .eq('municipality.parent_id', provinceId)
      .order('id')
      .range(from, to)
      .overrideTypes<ExplorePlace[], { merge: false }>(),
  );
}

/** Cuántos sitios cuentan para una provincia (y, si se da, una categoría con sus descendientes). */
export async function countProvincePlaces(db: SupabaseClient, provinceId: number, categoryIds?: Set<number>): Promise<number> {
  let query = db
    .from('places')
    .select('id,municipality:regions!municipality_id!inner(parent_id)', { count: 'exact', head: true })
    .eq('status', 'published')
    .neq('operational_status', 'permanently_closed')
    .eq('municipality.parent_id', provinceId);
  if (categoryIds) query = query.in('primary_category_id', [...categoryIds]);
  const { count, error } = await query;
  if (error) throw new Error(error.message);
  return count ?? 0;
}

const collator = new Intl.Collator('es', { sensitivity: 'base' });

/** Destacados primero, luego verificados, luego el resto; dentro de cada grupo, por nombre. */
export function sortExplorePlaces(places: ExplorePlace[]): ExplorePlace[] {
  const rank = (p: ExplorePlace): number =>
    (p.featured_type ? 0 : 2) + (p.is_verified ? 0 : 1) + (p.operational_status === 'open' ? 0 : 4);
  return [...places].sort((a, b) => rank(a) - rank(b) || collator.compare(a.name, b.name));
}

/** Caja [[oeste, sur], [este, norte]] de los sitios, con margen; null si no hay coordenadas. */
export function placesBounds(places: ExplorePlace[]): [[number, number], [number, number]] | null {
  const points = places.map((p) => lngLat(p.location)).filter((c): c is [number, number] => c !== null);
  if (!points.length) return null;
  let [w, s] = points[0]!;
  let [e, n] = points[0]!;
  for (const [lng, lat] of points) {
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  // Un solo punto o sitios muy juntos: un mínimo de ~10 km de lado.
  const pad = (a: number, b: number): [number, number] => (b - a < 0.1 ? [(a + b) / 2 - 0.05, (a + b) / 2 + 0.05] : [a, b]);
  [w, e] = pad(w, e);
  [s, n] = pad(s, n);
  return [[w, s], [e, n]];
}

/** «12 de gastronomía, 5 de cultura y tradición y 3 de instituciones». */
export function describeCounts(parts: { name: string; count: number }[]): string {
  const items = parts.filter((p) => p.count > 0).map((p) => `${p.count} de ${p.name.toLowerCase()}`);
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} y ${items[items.length - 1]}`;
}

export const explorePath = (province: string, category?: string | null): string =>
  category ? `/explorar/${province}/${category}` : `/explorar/${province}`;
