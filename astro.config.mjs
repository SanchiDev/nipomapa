// @ts-check
import { defineConfig, envField } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import tailwindcss from '@tailwindcss/vite';

// Astro 7 + Cloudflare Workers (static assets). "Híbrido" = output 'static'
// por defecto y `export const prerender = false` en las páginas dinámicas.
export default defineConfig({
  site: 'https://nipomapa.es',
  output: 'static',
  trailingSlash: 'never',
  // No usamos Astro.session (la sesión de /admin es la cookie de Supabase): sin esto el
  // adaptador añade un binding KV «SESSION» que wrangler aprovisionaría en cada deploy.
  session: false,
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
