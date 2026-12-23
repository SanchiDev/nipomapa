// @ts-check
import { defineConfig, envField } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import { cacheCloudflare } from '@astrojs/cloudflare/cache';
import tailwindcss from '@tailwindcss/vite';

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Todo lo que lista sitios. Igual que LISTINGS_TAG de src/lib/edge-cache.ts. */
const LISTADOS = ['listados'];

// Astro 7 + Cloudflare Workers (static assets). "Híbrido" = output 'static'
// por defecto y `export const prerender = false` en las páginas dinámicas.
export default defineConfig({
  site: 'https://nipomapa.es',
  output: 'static',
  trailingSlash: 'never',
  // No usamos Astro.session (la sesión de /admin es la cookie de Supabase): sin esto el
  // adaptador añade un binding KV «SESSION» que wrangler aprovisionaría en cada deploy.
  session: false,
  // Caché de Cloudflare delante del Worker (Workers Cache): Google y las visitas repetidas no
  // llegan a Supabase. Sólo se cachea lo que tiene regla aquí (o cache.set en la página): el
  // resto sale con «no-store» (/admin, /sugerir, /api/sugerencias…). Al publicar o
  // editar en /admin se purgan la ficha y todo lo etiquetado con LISTADOS (src/lib/edge-cache.ts).
  // El mapa dura poco además por los cambios que no pasan por /admin (scripts, SQL): sin purga,
  // tardan como mucho maxAge + swr en verse.
  // Cada despliegue empieza con la caché vacía (la versión del Worker forma parte de la clave).
  cache: { provider: cacheCloudflare() },
  routeRules: {
    '/': { maxAge: 6 * HOUR, swr: DAY, tags: LISTADOS },
    '/api/map.geojson': { maxAge: 10 * MINUTE, swr: 10 * MINUTE, tags: LISTADOS },
    '/api/sitio/[slug].json': { maxAge: 12 * HOUR, swr: DAY },
    '/sitio/[slug]': { maxAge: 12 * HOUR, swr: DAY },
    '/explorar': { maxAge: 6 * HOUR, swr: DAY, tags: LISTADOS },
    '/explorar/[provincia]': { maxAge: 6 * HOUR, swr: DAY, tags: LISTADOS },
    '/explorar/[provincia]/[categoria]': { maxAge: 6 * HOUR, swr: DAY, tags: LISTADOS },
    '/sitemap.xml': { maxAge: 6 * HOUR, swr: DAY, tags: LISTADOS },
    '/og/sitio/[slug].png': { maxAge: 2 * DAY, swr: 7 * DAY },
  },
  adapter: cloudflare({
    // Las imágenes viven en R2 y se transforman con /cdn-cgi/image en el front.
    imageService: 'passthrough',
  }),
  env: {
    schema: {
      PUBLIC_SUPABASE_URL: envField.string({ context: 'client', access: 'public', url: true }),
      PUBLIC_SUPABASE_ANON_KEY: envField.string({ context: 'client', access: 'public' }),
      PUBLIC_R2_PUBLIC_BASE: envField.string({ context: 'client', access: 'public', url: true, default: 'https://img.nipomapa.es' }),
      PUBLIC_TURNSTILE_SITE_KEY: envField.string({ context: 'client', access: 'public' }),
      SUPABASE_SERVICE_ROLE_KEY: envField.string({ context: 'server', access: 'secret' }),
      TURNSTILE_SECRET_KEY: envField.string({ context: 'server', access: 'secret' }),
      IP_HASH_SALT: envField.string({ context: 'server', access: 'secret' }),
    },
  },
  vite: {
    plugins: [tailwindcss()],
    // MapLibre 6 carga su web worker con una URL relativa a import.meta.url;
    // el pre-bundling de Vite rompe esa ruta en desarrollo (mapa en negro).
    optimizeDeps: { exclude: ['maplibre-gl'] },
  },
});
