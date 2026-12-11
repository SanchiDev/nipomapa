import { PUBLIC_R2_PUBLIC_BASE } from 'astro:env/client';

interface ImageOpts {
  width: number;
  quality?: number;
}

const base = PUBLIC_R2_PUBLIC_BASE.replace(/\/$/, '');
/**
 * Las transformaciones (/cdn-cgi/image) sólo existen en un dominio propio de una zona
 * de Cloudflare con Image Transformations activado; la URL r2.dev las no admite.
 */
const canTransform = !/\.r2\.dev$/i.test(new URL(base).hostname);

/** URL de una imagen de R2; con dominio propio, redimensionada y en AVIF/WebP automático. */
export function imageUrl(r2Key: string, { width, quality = 75 }: ImageOpts): string {
  const path = encodeURI(r2Key);
  if (!canTransform) return `${base}/${path}`;
  return `${base}/cdn-cgi/image/width=${width},quality=${quality},format=auto,fit=scale-down/${path}`;
}
