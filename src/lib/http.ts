/** Cabeceras de caché para el edge de Cloudflare. */
export const cache = {
  /** Contenido público que cambia poco (fichas, mapa). */
  public: (sMaxAge = 3600, swr = 86400) => `public, max-age=300, s-maxage=${sMaxAge}, stale-while-revalidate=${swr}`,
  /**
   * Datos que se purgan al editar en /admin: el navegador pregunta siempre, y responde la caché
   * de Cloudflare (Cloudflare-CDN-Cache-Control, la pone Astro con las routeRules). La purga no
   * llega al navegador: con max-age o stale-while-revalidate seguiría enseñando la copia antigua.
   */
  revalidate: 'public, max-age=0, must-revalidate',
  none: 'private, no-store',
} as const;

export function json(data: unknown, init: ResponseInit & { cacheControl?: string } = {}): Response {
  const { cacheControl, headers, ...rest } = init;
  return new Response(JSON.stringify(data), {
    ...rest,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl ?? cache.none,
      ...headers,
    },
  });
}
