import type { SupabaseClient } from '@supabase/supabase-js';
import type { Category } from './types';

export interface CategoryTree {
  all: Category[];
  roots: Category[];
  bySlug: Map<string, Category>;
  byId: Map<number, Category>;
  /** slug de subcategoría → slug de su raíz (las raíces apuntan a sí mismas). */
  rootSlugOf: Record<string, string>;
}

export async function loadCategories(db: SupabaseClient): Promise<CategoryTree> {
  const { data, error } = await db
    .from('categories')
    .select('id,parent_id,slug,name_es,name_ja,color,icon,sort_order')
    .order('sort_order')
    .overrideTypes<Category[], { merge: false }>();
  if (error) throw new Error(`No se pudieron cargar las categorías: ${error.message}`);
  const all = data ?? [];
  const byId = new Map(all.map((c) => [c.id, c]));
  const bySlug = new Map(all.map((c) => [c.slug, c]));
  const rootSlugOf: Record<string, string> = {};
  for (const c of all) {
    let root = c;
    while (root.parent_id !== null) {
      const parent = byId.get(root.parent_id);
      if (!parent) break;
      root = parent;
    }
    rootSlugOf[c.slug] = root.slug;
  }
  return { all, roots: all.filter((c) => c.parent_id === null), bySlug, byId, rootSlugOf };
}

/**
 * Emoji de cada categoría principal (barra de filtros).
 * Provisional en código hasta aprobar la columna categories.emoji.
 */
export const ROOT_EMOJI: Record<string, string> = {
  gastronomia: '🍜',
  tiendas: '🛍️',
  cultura: '⛩️',
  'artes-marciales': '🥋',
  naturaleza: '🌸',
  oficial: '🏛️',
};

export function rootEmoji(slug: string): string {
  return ROOT_EMOJI[slug] ?? '📍';
}
