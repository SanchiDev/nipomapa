import type { APIRoute } from 'astro';
import { publicClient } from '../lib/supabase';
import { cache } from '../lib/http';
import { loadCategories } from '../lib/categories';
import { MIN_PLACES, explorePath, loadProvinceCounts, type ProvinceCounts } from '../lib/explore';

export const prerender = false;

/** PostgREST corta en 1.000 filas por petición: se pagina. */
const PAGE = 1000;
/** Límite del protocolo sitemap por archivo. */
const MAX_URLS = 50_000;

interface SitemapRow {
  slug: string;
  updated_at: string;
}

const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function urlEntry(loc: string, lastmod?: string): string {
  const mod = lastmod ? `<lastmod>${lastmod.slice(0, 10)}</lastmod>` : '';
  return `<url><loc>${xmlEscape(loc)}</loc>${mod}</url>`;
}

/**
 * Sitemap de https://nipomapa.es: portada, formulario de sugerencias, /explorar con sus
 * páginas de provincia y de provincia + categoría (sólo las que tienen al menos
 * MIN_PLACES sitios, las mismas que responden 200) y todas las fichas publicadas.
 * Las cerradas definitivamente se omiten (sus fichas llevan noindex).
 */
export const GET: APIRoute = async ({ site }) => {
  const base = site ?? new URL('https://nipomapa.es');
  const db = publicClient();
  const rows: SitemapRow[] = [];

  for (let from = 0; from < MAX_URLS; from += PAGE) {
    const { data, error } = await db
      .from('places')
      .select('slug,updated_at')
      .eq('status', 'published')
      .neq('operational_status', 'permanently_closed')
      .order('slug')
      .range(from, Math.min(from + PAGE, MAX_URLS) - 1)
      .returns<SitemapRow[]>();
    if (error) {
      console.error('sitemap', error);
      return new Response('Sitemap no disponible', { status: 503, headers: { 'Cache-Control': cache.none } });
    }
    rows.push(...data);
    if (data.length < PAGE) break;
  }

  let explore: ProvinceCounts[] = [];
  try {
    explore = await loadProvinceCounts(db, await loadCategories(db));
  } catch (err) {
    // Sin /explorar este rato, pero el sitemap de las fichas sigue saliendo.
    console.error('sitemap /explorar', err);
  }
  const exploreUrls = explore
    .filter((p) => p.total >= MIN_PLACES)
    .flatMap((p) => [
      urlEntry(new URL(explorePath(p.province.slug), base).toString(), p.updatedAt ?? undefined),
      ...[...p.byCategory.entries()]
        .filter(([, n]) => n >= MIN_PLACES)
        .map(([slug]) => urlEntry(new URL(explorePath(p.province.slug, slug), base).toString(), p.updatedAt ?? undefined)),
    ]);

  const latest = rows.reduce<string | undefined>((max, r) => (!max || r.updated_at > max ? r.updated_at : max), undefined);
  const urls = [
    urlEntry(new URL('/', base).toString(), latest),
    urlEntry(new URL('/sugerir', base).toString()),
    ...(exploreUrls.length ? [urlEntry(new URL('/explorar', base).toString(), latest), ...exploreUrls] : []),
    ...rows.map((r) => urlEntry(new URL(`/sitio/${r.slug}`, base).toString(), r.updated_at)),
  ];

  const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  return new Response(body, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': cache.public(3600, 86400),
    },
  });
};
