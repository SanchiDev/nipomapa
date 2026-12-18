/**
 * Rasteriza la tarjeta Open Graph (SVG → PNG) con resvg en WebAssembly.
 * Funciona en el Worker de Cloudflare y en Node. Las fuentes van incrustadas
 * (og-fonts.ts); si el nombre o la ilustración llevan kanji o kana, se pide a Google
 * Fonts un subconjunto de Noto Serif JP con sólo esos caracteres (`text=`). Si falla,
 * se dibuja sin ellos (nunca con cuadros vacíos).
 */
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { SANS_500, SANS_500_EXT, SANS_600, SERIF_600, SERIF_600_EXT } from './og-fonts.ts';
import { OG_FONT_SANS, OG_FONT_SERIF, OG_WIDTH, ogCardSvg, type OgCardInput } from './og-card.ts';

let ready: Promise<void> | null = null;

/** Inicializa resvg una vez por isolate. `wasm`: el módulo ya compilado (Worker) o sus bytes (Node). */
export function initOgRenderer(wasm: WebAssembly.Module | BufferSource | Promise<WebAssembly.Module | BufferSource>): Promise<void> {
  ready ??= Promise.resolve(wasm).then((w) => initWasm(w)).catch((err: unknown) => {
    // initWasm lanza si ya estaba inicializado (p. ej. recarga en caliente en dev).
    if (err instanceof Error && /already initialized/i.test(err.message)) return;
    ready = null;
    throw err;
  });
  return ready;
}

const b64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
let baseFonts: Uint8Array[] | null = null;
const fonts = (): Uint8Array[] => (baseFonts ??= [SERIF_600, SERIF_600_EXT, SANS_500, SANS_500_EXT, SANS_600].map(b64));

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff66-\uff9f]/g;

/** Subconjunto TTF de Noto Serif JP con sólo `chars` (o null si no se pudo). */
async function cjkFont(chars: string): Promise<Uint8Array | null> {
  try {
    const css = await fetch(
      `https://fonts.googleapis.com/css2?family=Noto+Serif+JP:wght@600&text=${encodeURIComponent(chars)}`,
      // Sin User-Agent de navegador moderno, Google Fonts sirve TrueType (resvg no lee woff2).
      { headers: { 'User-Agent': 'NipoMapa-OG/1.0' }, signal: AbortSignal.timeout(2500) },
    ).then((r) => (r.ok ? r.text() : ''));
    const url = /url\((https:[^)]+)\)/.exec(css)?.[1];
    if (!url) return null;
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

/** PNG de la tarjeta de un sitio. */
export async function renderOgCard(input: OgCardInput): Promise<Uint8Array> {
  if (!ready) throw new Error('initOgRenderer() no se ha llamado');
  await ready;
  const buffers = [...fonts()];
  let svg = ogCardSvg(input);
  // Kanji y kana del nombre o de la ilustración (p. ej. el rollo 武道 del dojo).
  const cjk = [...new Set(svg.match(CJK) ?? [])].join('');
  if (cjk) {
    const font = await cjkFont(cjk);
    if (font) buffers.push(font);
    // Sin fuente japonesa saldrían cuadros vacíos: mejor sin esos caracteres.
    else svg = ogCardSvg({ ...input, name: input.name.replace(CJK, '').replace(/\s+/g, ' ').trim() || input.name }).replace(CJK, '');
  }
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: OG_WIDTH },
    font: {
      fontBuffers: buffers,
      loadSystemFonts: false,
      defaultFontFamily: OG_FONT_SANS,
      serifFamily: OG_FONT_SERIF,
      sansSerifFamily: OG_FONT_SANS,
    },
  });
  const png = resvg.render().asPng();
  resvg.free();
  return png;
}
