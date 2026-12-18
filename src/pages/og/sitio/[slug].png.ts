import type { APIRoute } from 'astro';
import { env, waitUntil } from 'cloudflare:workers';
import resvgWasm from '@resvg/resvg-wasm/index_bg.wasm?module';
import { publicClient } from '../../../lib/supabase';
import { loadPlaceShare } from '../../../lib/og-place';
import { initOgRenderer, renderOgCard } from '../../../lib/og-render';

export const prerender = false;

/** Tarjeta general de NipoMapa: mientras la del sitio no exista o si algo falla. */
const FALLBACK = '/og-image.png?v=2';

/**
 * Tarjeta Open Graph de un sitio (1200×630 PNG) para WhatsApp, Telegram, X…
 *
 * Generarla cuesta ~0,5 s de CPU, así que se hace una sola vez por versión de los datos
 * y se guarda en R2 (og/sitio/<slug>-<huella>.png). Con el plan gratuito de Workers (10 ms
 * de CPU) el Worker no llega a dibujarla: las genera y sube `npm run og:generar`
 * (scripts/generar-og.ts) desde el PC. Si aún no existe, se responde con la tarjeta general
 * y se intenta en segundo plano (waitUntil), que sólo termina con el plan de pago.
 * La ficha rápida pide esta URL al abrirse y al pulsar «Compartir», para adelantarse.
 */
export const GET: APIRoute = async ({ params, url, cache }) => {
  // La redirección a la tarjeta general NO se guarda en la caché de Cloudflare: si no, la
  // routeRule de astro.config.mjs (2 días) la seguiría sirviendo aunque `npm run og:generar`
  // ya hubiera subido la del sitio (y la ficha rápida la pide con HEAD al abrirse).
  const fallback = (): Response => {
    cache.set(false);
    return new Response(null, { status: 302, headers: { Location: new URL(FALLBACK, url).toString(), 'Cache-Control': 'public, max-age=60' } });
  };

  const slug = params['slug'];
  if (!slug) return fallback();
  let share;
  try {
    share = await loadPlaceShare(publicClient(), slug);
  } catch (err) {
    console.error('[og] No se pudo cargar el sitio', slug, err);
    return fallback();
  }
  if (!share) return fallback();

  const bucket = env.IMAGES;
  const key = `og/sitio/${share.slug}-${share.version}.png`;
  const stored = await bucket?.get(key).catch(() => null);
  if (stored) {
    return new Response(stored.body, {
      headers: {
        'Content-Type': 'image/png',
        // La URL de las metaetiquetas lleva ?v=<huella>: con otra huella es otra URL.
        'Cache-Control': 'public, max-age=86400, s-maxage=604800, stale-while-revalidate=604800',
      },
    });
  }

  waitUntil(
    (async () => {
      await initOgRenderer(resvgWasm);
      const png = await renderOgCard(share.card);
      await bucket?.put(key, png, { httpMetadata: { contentType: 'image/png', cacheControl: 'public, max-age=31536000, immutable' } });
    })().catch((err: unknown) => console.error('[og] No se pudo generar la tarjeta', key, err)),
  );
  return fallback();
};

/** La ficha rápida la «calienta» con HEAD (sin descargar la imagen). */
export const HEAD: APIRoute = (context) => GET(context);
