/**
 * Reglas puras de npm run descubrir: qué páginas de /explorar están a un sitio de abrirse
 * y qué fichas hay ya en una zona. Sin red ni base de datos: se prueba en huecos.test.ts.
 */
import { MIN_PLACES } from '../../src/lib/explore.ts';
import { PROVINCES } from '../../src/lib/provinces.ts';
import { coreName, sameName } from './dedupe.ts';
import { normName } from './osm.ts';

export interface Sitio {
  id: string | null;
  name: string;
  slug: string;
  status: string;
  operational: string;
  province: string | null;
  city: string | null;
  street: string | null;
  /** Rama («gastronomia») y subcategoría («ramen»). */
  root: string;
  category: string;
}

export interface Hueco {
  province: string;
  /** null = la página de la provincia. */
  category: string | null;
  nivel: 'provincia' | 'rama' | 'subcategoria';
  /** Sitios que cuentan hoy para esa página. */
  actuales: Sitio[];
  /** Pendientes que, al publicarse, ya la abrirían. */
  pendientes: Sitio[];
}

/** Lo que cuenta /explorar (loadProvinceCounts): publicado y no cerrado definitivamente. */
export const cuenta = (s: Sitio): boolean => s.status === 'published' && s.operational !== 'permanently_closed';

const NIVELES = ['provincia', 'rama', 'subcategoria'] as const;

/** Páginas de /explorar a las que les falta exactamente un sitio, de más general a más concreta. */
export function huecos(sitios: readonly Sitio[]): Hueco[] {
  const pages = new Map<string, Hueco>();
  const totals = new Map<string, number>();
  for (const s of sitios) {
    if (!s.province) continue;
    const pending = s.status === 'pending' && s.operational !== 'permanently_closed';
    if (!cuenta(s) && !pending) continue;
    if (!pending) totals.set(s.province, (totals.get(s.province) ?? 0) + 1);
    for (const [nivel, category] of [['provincia', null], ['rama', s.root], ['subcategoria', s.category]] as const) {
      if (nivel === 'subcategoria' && s.category === s.root) continue;
      const key = `${s.province}|${category ?? ''}`;
      const page = pages.get(key) ?? { province: s.province, category, nivel, actuales: [], pendientes: [] };
      (pending ? page.pendientes : page.actuales).push(s);
      pages.set(key, page);
    }
  }
  return [...pages.values()]
    // Una categoría no tiene página si con ese sitio la provincia sigue sin llegar al mínimo.
    .filter((h) => h.actuales.length === MIN_PLACES - 1 && (totals.get(h.province) ?? 0) >= MIN_PLACES - 1)
    .sort((a, b) =>
      NIVELES.indexOf(a.nivel) - NIVELES.indexOf(b.nivel)
      || a.province.localeCompare(b.province, 'es')
      || (a.category ?? '').localeCompare(b.category ?? '', 'es'));
}

/** «Orense» → también «Ourense»; un municipio se queda como está. */
function nombresDeZona(zona: string): Set<string> {
  const wanted = normName(zona);
  const names = Object.values(PROVINCES).find((ns) => ns.some((n) => normName(n) === wanted)) ?? [];
  return new Set([wanted, ...names.map(normName)]);
}

/** Fichas en cualquier estado de una provincia o municipio, opcionalmente de una rama o subcategoría. */
export function deZona(zona: string, sitios: readonly Sitio[], tema: string | null = null): Sitio[] {
  const names = nombresDeZona(zona);
  // Municipios bilingües: «Pamplona/Iruña» vale por cualquiera de los dos nombres.
  const is = (v: string | null) => v !== null && [v, ...v.split(/[/-]/)].some((n) => names.has(normName(n)));
  return sitios
    .filter((s) => (is(s.province) || is(s.city)) && (!tema || s.root === tema || s.category === tema))
    .sort((a, b) => a.category.localeCompare(b.category, 'es') || a.name.localeCompare(b.name, 'es'));
}

/**
 * Fichas que pueden ser el mismo sitio. En su provincia (o sin provincia asignada) basta un nombre
 * parecido, por si es una errata; fuera, solo el mismo nombre completo (otras sedes), porque
 * «Kiro Sushi» se parece a cualquier «Sushi Bar». Si no hay fichas en esa ciudad no se sabe su
 * provincia (zona = false) y se compara con todas, para no perder un duplicado en silencio.
 */
export function cruzar(name: string, city: string, sitios: readonly Sitio[]): { zona: boolean; aqui: Sitio[]; fuera: Sitio[] } {
  const wanted = coreName(name);
  const provinces = new Set(deZona(city, sitios).map((s) => s.province));
  const zona = provinces.size > 0;
  const aqui: Sitio[] = [];
  const fuera: Sitio[] = [];
  for (const s of sitios) {
    if (!zona || s.province === null || provinces.has(s.province)) {
      if (sameName(name, s.name)) aqui.push(s);
    } else if (` ${coreName(s.name)} `.includes(` ${wanted} `)) fuera.push(s);
  }
  return { zona, aqui, fuera };
}

const ESTADOS: Record<string, string> = { published: 'publicado', pending: 'pendiente', draft: 'borrador', archived: 'archivado' };

/** «publicado», «archivado», «publicado, cerrado definitivamente»… */
export function estado(s: Sitio): string {
  const base = ESTADOS[s.status] ?? s.status;
  if (s.operational === 'permanently_closed') return `${base}, cerrado definitivamente`;
  return s.operational === 'temporarily_closed' ? `${base}, cerrado temporalmente` : base;
}
