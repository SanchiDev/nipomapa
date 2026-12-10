import { PUBLIC_R2_PUBLIC_BASE } from 'astro:env/client';

interface ImageOpts {
  width: number;
  quality?: number;
}

/** URL de una imagen de R2 con transformación de Cloudflare (formato automático AVIF/WebP). */
export function imageUrl(r2Key: string, { width, quality = 75 }: ImageOpts): string {
  const base = PUBLIC_R2_PUBLIC_BASE.replace(/\/$/, '');
  return `${base}/cdn-cgi/image/width=${width},quality=${quality},format=auto,fit=scale-down/${encodeURI(r2Key)}`;
}
