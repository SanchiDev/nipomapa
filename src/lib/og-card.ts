/**
 * Tarjeta Open Graph de un sitio (1200×630): la que ven WhatsApp, Telegram, X…
 * al compartir /?sitio=<slug> o /sitio/<slug>. SVG puro, sin DOM: se rasteriza a PNG
 * en el Worker (og-render.ts) y en Node.
 *
 * Misma identidad que /og-image.png: papel crema con trama seigaiha sutil, sello 図,
 * tipografía serif editorial y franja inferior bermellón. A la derecha, la cabecera
 * ilustrada de la categoría (place-banner.ts), recortada para que se vea su escena.
 */
import { placeBannerSvg } from './place-banner.ts';
import { SANS_600_ADVANCE, SERIF_600_ADVANCE } from './og-fonts.ts';

export interface OgCardInput {
  name: string;
  /** Nombre de la categoría («Ramen», «Patrimonio»…). */
  category: string;
  /** Slugs de la rama y de la subcategoría (escena de la cabecera ilustrada). */
  root: string;
  sub: string;
  /** Color de la rama, #RRGGBB. */
  color: string;
  /** «Coria del Río · Sevilla», «Madrid»… */
  where: string | null;
  verified?: boolean;
  closed?: boolean;
}

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

const CREAM = '#FAF7F2';
const SUMI = '#1C1C1C';
const NEZUMI = '#6B6B6B';
const BENI = '#C8102E';
const MATCHA = '#3A7D44';

export const OG_FONT_SERIF = 'Noto Serif';
export const OG_FONT_SANS = 'Noto Sans';

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

type Advance = { chars: string; em: number[] };
const tables = new Map<Advance, Map<string, number>>();
function table(a: Advance): Map<string, number> {
  let t = tables.get(a);
  if (!t) {
    t = new Map();
    const chars = [...a.chars];
    chars.forEach((c, i) => t!.set(c, (a.em[i] ?? 600) / 1000));
    tables.set(a, t);
  }
  return t;
}

/** Ancho aproximado de un texto (px). Glifos ajenos al subconjunto latino (CJK…): 1 em. */
export function textWidth(text: string, size: number, font: Advance, letterSpacing = 0): number {
  const t = table(font);
  let w = 0;
  for (const c of text) w += (t.get(c) ?? (/[\u3000-\u9fff\uff00-\uffef]/.test(c) ? 1 : 0.6)) * size + letterSpacing;
  return w;
}

/** Parte en líneas que caben en maxWidth; la última se recorta con «…» si sobra texto. */
function wrap(text: string, size: number, maxWidth: number, maxLines: number): { lines: string[]; fits: boolean } {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  let i = 0;
  for (; i < words.length; i++) {
    const word = words[i]!;
    const next = line ? `${line} ${word}` : word;
    if (textWidth(next, size, SERIF_600_ADVANCE) <= maxWidth) {
      line = next;
      continue;
    }
    if (!line) {
      // Palabra suelta más ancha que la línea: se corta.
      let cut = '';
      for (const c of word) {
        if (textWidth(cut + c, size, SERIF_600_ADVANCE) > maxWidth) break;
        cut += c;
      }
      lines.push(cut);
      words[i] = word.slice(cut.length);
      i--;
    } else {
      lines.push(line);
      line = '';
      i--;
    }
    if (lines.length === maxLines) break;
  }
  if (lines.length < maxLines && line) {
    lines.push(line);
    line = '';
  }
  const fits = i >= words.length && !line;
  if (!fits && lines.length) {
    let last = lines[lines.length - 1]!;
    while (last && textWidth(`${last}…`, size, SERIF_600_ADVANCE) > maxWidth) last = last.slice(0, -1).trimEnd();
    lines[lines.length - 1] = `${last}…`;
  }
  return { lines, fits };
}

/** Sello 図 (src/assets/hanko.svg) en una caja de 64×64. */
const HANKO =
  '<path fill="#C8102E" d="M9.5 4.2C17 3.4 26 3.9 33 3.6c7.4-.3 14.6.1 21.4.7 3.3.3 5.4 2.4 5.6 5.7.5 7.6.1 15.4.4 22.6.3 7.2.2 14.3-.4 21.6-.3 3.4-2.5 5.4-5.9 5.6-7.3.5-14.8.1-21.6.4-7.5.3-14.6.2-22-.5-3.2-.3-5.2-2.4-5.4-5.6-.4-7.3 0-14.4-.3-21.7-.3-7.4-.1-14.8.5-22.2.3-3.2 2.1-5.1 4.2-5.4Z"/>' +
  '<g fill="none" stroke="#FBF8F2" stroke-linecap="round" stroke-linejoin="round"><path stroke-width="5.6" d="M14.6 14.4c-.2 12.2.2 24.2 0 36.4"/><path stroke-width="5.6" d="M14.6 14.2c11.4.3 22.6-.2 33.6 0 .9 0 1.6.7 1.6 1.6-.2 11.2.2 22.4 0 33.6"/><path stroke-width="5" d="M17.6 49.6c10.2-.3 20.4.2 30.6-.2"/></g>' +
  '<g fill="#FBF8F2"><path d="M39.16 19.28L38.64 20.85 38.07 22.35 37.42 23.84 36.68 25.32 35.85 26.79 34.94 28.26 33.92 29.71 32.82 31.16 31.62 32.60 30.32 34.03 28.93 35.45 27.43 36.86 25.84 38.26 24.16 39.64 22.37 41.01 20.46 42.38A1.70 1.70 0 0 0 22.34 45.22L24.39 43.96 26.37 42.67 28.26 41.34 30.07 39.99 31.78 38.60 33.40 37.18 34.94 35.73 36.38 34.24 37.73 32.72 38.99 31.16 40.15 29.56 41.22 27.93 42.19 26.26 43.05 24.56 43.82 22.82 44.44 21.12A2.80 2.80 0 0 0 39.16 19.28Z"/><path d="M23.89 28.98L24.95 30.03 26.01 31.09 27.07 32.16 28.14 33.23 29.21 34.29 30.29 35.36 31.37 36.42 32.46 37.48 33.55 38.54 34.66 39.60 35.76 40.66 36.88 41.71 38.00 42.77 39.13 43.82 40.27 44.86 41.41 45.90A3.20 3.20 0 0 0 45.39 40.90L44.14 40.03 42.90 39.17 41.67 38.29 40.45 37.41 39.23 36.52 38.03 35.63 36.83 34.73 35.64 33.82 34.46 32.90 33.29 31.97 32.13 31.04 30.99 30.10 29.85 29.15 28.72 28.19 27.61 27.21 26.51 26.22A1.90 1.90 0 0 0 23.89 28.98Z"/><path d="M20.51 21.46L20.69 21.67 20.85 21.87 21.00 22.09 21.15 22.32 21.30 22.55 21.45 22.80 21.60 23.05 21.74 23.31 21.89 23.58 22.03 23.86 22.17 24.15 22.31 24.45 22.45 24.75 22.59 25.06 22.73 25.38 22.88 25.72A2.50 2.50 0 0 0 27.12 23.08L26.87 22.78 26.61 22.47 26.35 22.17 26.09 21.88 25.83 21.59 25.57 21.32 25.31 21.05 25.06 20.79 24.80 20.53 24.55 20.28 24.30 20.04 24.05 19.81 23.80 19.58 23.55 19.36 23.31 19.14 23.09 18.94A1.80 1.80 0 0 0 20.51 21.46Z"/><path d="M27.71 20.46L27.88 20.66 28.03 20.86 28.18 21.07 28.32 21.29 28.46 21.52 28.59 21.76 28.72 22.01 28.85 22.26 28.98 22.52 29.10 22.80 29.23 23.07 29.35 23.36 29.46 23.66 29.58 23.96 29.69 24.27 29.81 24.60A2.50 2.50 0 0 0 34.19 22.20L33.96 21.89 33.72 21.57 33.47 21.27 33.23 20.96 32.98 20.67 32.74 20.39 32.49 20.11 32.25 19.84 32.00 19.58 31.75 19.32 31.50 19.07 31.26 18.83 31.01 18.60 30.76 18.37 30.51 18.15 30.29 17.94A1.80 1.80 0 0 0 27.71 20.46Z"/></g>';

/** Trama seigaiha (olas concéntricas) para el papel. */
function seigaiha(id: string): string {
  const arcs = (cx: number, cy: number) => [28, 21.8, 15.7, 9.5].map((r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`).join('');
  return (
    `<pattern id="${id}" width="56" height="28" patternUnits="userSpaceOnUse">` +
    `<g fill="${CREAM}" stroke="#8A7350" stroke-opacity="0.16" stroke-width="1.2">${arcs(28, 28)}${arcs(0, 14)}${arcs(56, 14)}${arcs(28, 0)}</g>` +
    `</pattern>`
  );
}

export function ogCardSvg(input: OgCardInput): string {
  const X = 72;
  const TEXT_W = 548;

  // Nombre: el tamaño mayor que quepa en 3 líneas (si no, 3 líneas con «…»).
  let size = 68;
  let name = wrap(input.name, size, TEXT_W, 3);
  for (const s of [60, 54, 48, 44]) {
    if (name.fits && name.lines.length <= 2) break;
    const next = wrap(input.name, s, TEXT_W, 3);
    size = s;
    name = next;
    if (next.fits && next.lines.length <= 2) break;
  }
  const lineH = Math.round(size * 1.12);

  // Bloque vertical centrado entre la cabecera (sello) y el pie.
  const catY = 0;
  const nameTop = catY + 30;
  const nameBlock = name.lines.length * lineH;
  const whereY = nameTop + nameBlock + 26;
  const blockH = whereY + (input.where ? 14 : -26);
  const top = 176 + Math.max(0, (360 - blockH) / 2);

  const category = esc(input.category.toUpperCase());
  const catW = textWidth(input.category.toUpperCase(), 21, SANS_600_ADVANCE, 2.5);
  const chips: string[] = [];
  let chipX = X + 30 + catW + 18;
  const chip = (label: string, color: string, bg: string, check = false): void => {
    const icon = check ? 22 : 0;
    const w = Math.round(textWidth(label, 18, SANS_600_ADVANCE) + 30 + icon);
    chips.push(
      `<rect x="${chipX}" y="${top + catY - 22}" width="${w}" height="32" rx="16" fill="${bg}"/>` +
        (check
          ? `<path d="M${chipX + 15} ${top + catY - 6.5}l4.5 4.5 8.5-9" fill="none" stroke="${color}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`
          : '') +
        `<text x="${chipX + 15 + icon}" y="${top + catY}" font-family="${OG_FONT_SANS}" font-weight="600" font-size="18" fill="${color}">${esc(label)}</text>`,
    );
    chipX += w + 10;
  };
  if (input.closed) chip('Cerrado', BENI, '#F6DADD');
  else if (input.verified) chip('Verificado', MATCHA, '#E2EEDF', true);

  const nameSvg = name.lines
    .map((l, i) => `<text x="${X - 3}" y="${top + nameTop + size * 0.92 + i * lineH}">${esc(l)}</text>`)
    .join('');

  const where = input.where
    ? `<g transform="translate(${X} ${top + whereY + 6})" fill="none" stroke="${NEZUMI}" stroke-width="2.4" stroke-linejoin="round"><path d="M12 25s-8-6.9-8-13.4a8 8 0 0 1 16 0C20 18.1 12 25 12 25z"/><circle cx="12" cy="11.6" r="2.8"/></g>` +
      `<text x="${X + 36}" y="${top + whereY + 28}" font-family="${OG_FONT_SANS}" font-weight="500" font-size="29" fill="#3D3D3D">${esc(input.where)}</text>`
    : '';

  // Cabecera ilustrada: anclada a la derecha (xMax) para que la escena (x 376-576) quede entera.
  const banner = placeBannerSvg({ root: input.root, sub: input.sub, color: input.color, uid: 'og' })
    .replace(/^<svg[^>]*>/, '<svg x="668" y="56" width="476" height="504" viewBox="0 0 640 288" preserveAspectRatio="xMaxYMid slice">');

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${OG_WIDTH}" height="${OG_HEIGHT}" viewBox="0 0 ${OG_WIDTH} ${OG_HEIGHT}">` +
    `<defs>${seigaiha('wv')}` +
    `<linearGradient id="fade" x1="0" x2="1"><stop offset="0.35" stop-color="#fff" stop-opacity="0"/><stop offset="0.85" stop-color="#fff" stop-opacity="1"/></linearGradient>` +
    `<mask id="fm"><rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#fade)"/></mask>` +
    `<clipPath id="card"><rect x="668" y="56" width="476" height="504" rx="22"/></clipPath>` +
    `<filter id="cs" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#3C2814" flood-opacity="0.22"/></filter>` +
    `</defs>` +
    `<rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="${CREAM}"/>` +
    `<rect width="${OG_WIDTH}" height="${OG_HEIGHT}" fill="url(#wv)" mask="url(#fm)"/>` +
    // Marca
    `<g transform="translate(${X} 56) scale(1.125)">${HANKO}</g>` +
    `<text x="${X + 88}" y="104" font-family="${OG_FONT_SERIF}" font-weight="600" font-size="34" fill="${SUMI}">NipoMapa</text>` +
    // Categoría
    `<circle cx="${X + 9}" cy="${top + catY - 7}" r="9" fill="${esc(input.color)}"/>` +
    `<text x="${X + 30}" y="${top + catY}" font-family="${OG_FONT_SANS}" font-weight="600" font-size="21" letter-spacing="2.5" fill="${NEZUMI}">${category}</text>` +
    chips.join('') +
    // Nombre
    `<g font-family="${OG_FONT_SERIF}" font-weight="600" font-size="${size}" fill="${SUMI}">${nameSvg}</g>` +
    where +
    // Pie
    `<text x="${X}" y="572" font-family="${OG_FONT_SANS}" font-weight="500" font-size="22" letter-spacing="3" fill="${NEZUMI}">NIPOMAPA.ES</text>` +
    // Tarjeta ilustrada
    `<rect x="668" y="56" width="476" height="504" rx="22" fill="${input.color}" filter="url(#cs)"/>` +
    `<g clip-path="url(#card)">${banner}</g>` +
    `<rect x="668.5" y="56.5" width="475" height="503" rx="21.5" fill="none" stroke="#1C1C1C" stroke-opacity="0.12"/>` +
    `<rect y="${OG_HEIGHT - 14}" width="${OG_WIDTH}" height="14" fill="${BENI}"/>` +
    `</svg>`
  );
}
