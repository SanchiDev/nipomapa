/**
 * Datos comunes de /explorar/[provincia] y /explorar/[provincia]/[categoria].
 * Devuelve null si la página no debe existir (provincia o categoría desconocidas, o
 * menos de MIN_PLACES sitios): la página responde 404.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { loadCategories, type CategoryTree } from './categories';
import {
  MIN_PLACES,
  categoryIdsUnder,
  loadProvince,
  loadProvincePlaces,
  sortExplorePlaces,
  type ExplorePlace,
  type ProvinceRegion,
} from './explore';
import { breadcrumbJsonLd, searchLabelFor } from './seo';
import type { Category } from './types';

export interface ExplorePageData {
  province: ProvinceRegion;
  category: Category | null;
  places: ExplorePlace[];
  counts: Map<string, number>;
  provinceTotal: number;
  tree: CategoryTree;
  title: string;
  /** h1: «Restaurantes japoneses en Madrid» o «Japón en Madrid». */
  heading: string;
  description: string;
  path: string;
  jsonLd: Record<string, unknown>[];
}

export async function loadExplorePage(
  db: SupabaseClient,
  site: URL,
  provinceSlug: string,
  categorySlug: string | null,
): Promise<ExplorePageData | null> {
  const [province, tree] = await Promise.all([loadProvince(db, provinceSlug), loadCategories(db)]);
  if (!province) return null;
  const category = categorySlug ? tree.bySlug.get(categorySlug) ?? null : null;
  if (categorySlug && !category) return null;

  const all = await loadProvincePlaces(db, province.id);
  if (all.length < MIN_PLACES) return null;

  // Recuentos por categoría (cada sitio suma a la suya y a sus antepasados).
  const counts = new Map<string, number>();
  for (const p of all) {
    let c = tree.byId.get(p.primary_category_id);
    while (c) {
      counts.set(c.slug, (counts.get(c.slug) ?? 0) + 1);
      c = c.parent_id !== null ? tree.byId.get(c.parent_id) : undefined;
    }
  }

  const ids = category ? categoryIdsUnder(tree, category.slug) : null;
  const places = sortExplorePlaces(ids ? all.filter((p) => ids.has(p.primary_category_id)) : all);
  if (places.length < MIN_PLACES) return null;

  const path = category ? `/explorar/${province.slug}/${category.slug}` : `/explorar/${province.slug}`;
  const url = new URL(path, site).toString();
  const top = places.slice(0, 3).map((p) => p.name);
  const like = top.length ? `, como ${top.length > 1 ? `${top.slice(0, -1).join(', ')} y ${top[top.length - 1]}` : top[0]}` : '';
  // Las palabras que se buscan («Restaurantes japoneses en Madrid»), no el nombre corto del filtro.
  const label = category ? searchLabelFor(category) : null;
  const title = label
    ? `${label} en ${province.name}: ${places.length} sitios`
    : `Japón en ${province.name}: restaurantes, tiendas y cultura japonesa (${places.length} sitios)`;
  const description = label
    ? `${label} en ${province.name}: ${places.length} sitios${like}. Mapa interactivo y fichas con dirección, horario y cómo llegar.`
    : `${places.length} sitios japoneses en ${province.name}: restaurantes, tiendas, cultura y más${like}. Mapa interactivo y fichas con dirección y horario.`;

  const crumbs = [
    { name: 'NipoMapa', url: new URL('/', site).toString() },
    { name: 'Explorar', url: new URL('/explorar', site).toString() },
    { name: province.name, url: new URL(`/explorar/${province.slug}`, site).toString() },
    ...(category ? [{ name: category.name_es, url }] : []),
  ];
  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    '@id': `${url}#lista`,
    name: label ? `${label} en ${province.name}` : `Sitios japoneses en ${province.name}`,
    url,
    numberOfItems: places.length,
    itemListOrder: 'https://schema.org/ItemListUnordered',
    itemListElement: places.map((p, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: new URL(`/sitio/${p.slug}`, site).toString(),
      name: p.name,
    })),
  };

  return {
    province,
    category,
    places,
    counts,
    provinceTotal: all.length,
    tree,
    title,
    heading: label ? `${label} en ${province.name}` : `Japón en ${province.name}`,
    description: description.length > 200 ? `${description.slice(0, 199).trimEnd()}…` : description,
    path,
    jsonLd: [itemList, breadcrumbJsonLd(crumbs)],
  };
}
