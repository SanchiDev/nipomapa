/**
 * Genera los WebP de Carto-chan (public/carto-chan/web/<pose>-<ancho>.webp) a partir
 * de los PNG originales de brand/carto-chan/ (que no se tocan). Los PNG viven fuera de
 * public/ para no publicarlos ni subirlos en cada despliegue.
 *
 *   npm run carto:webp
 *
 * Todas las poses (normales y neko) comparten el MISMO recorte cuadrado: la unión de
 * las siluetas de todas, con un margen de 16 px del original. Así el personaje no
 * salta ni cambia de tamaño al pasar de una pose a otra (ni al ponerse las orejas).
 * Si se regeneran, sube el ?v= de CartoChan.astro para saltarse la caché.
 *
 * La pose de reposo (resting, sentada, la que pone al cerrar el bocadillo con la ×) usa el
 * mismo recorte pero no entra en su cálculo: cabe dentro, y así añadirla no movía las demás.
 */
import sharp from 'sharp';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** PNG originales (entrada) y WebP para la web (salida). */
const DIR = fileURLToPath(new URL('../brand/carto-chan/', import.meta.url));
const OUT = fileURLToPath(new URL('../public/carto-chan/web/', import.meta.url));
const POSES = ['neutral', 'happy', 'pointing', 'thinking'];
const withNeko = (list) => [...list, ...list.map((p) => `${p}_neko`)].filter((n) => existsSync(`${DIR}${n}.png`));
/** Poses que deciden el recorte común. */
const NAMES = withNeko(POSES);
/** Poses que se generan con ese recorte sin influir en él. */
const EXTRA = withNeko(['resting']);
const WIDTHS = [96, 192, 288, 384];
/** Píxeles con alfa por debajo de esto cuentan como vacío (halos de antialias). */
const ALPHA_MIN = 8;
const MARGIN = 16;

/** Caja de la silueta (alfa > ALPHA_MIN) de un PNG. */
async function silhouette(file) {
  const { data, info } = await sharp(file).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
  let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if ((data[y * info.width + x] ?? 0) <= ALPHA_MIN) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return { x0, y0, x1, y1, width: info.width, height: info.height };
}

const boxes = await Promise.all(NAMES.map((n) => silhouette(`${DIR}${n}.png`)));
const x0 = Math.min(...boxes.map((b) => b.x0));
const y0 = Math.min(...boxes.map((b) => b.y0));
const x1 = Math.max(...boxes.map((b) => b.x1));
const y1 = Math.max(...boxes.map((b) => b.y1));
const W = Math.min(...boxes.map((b) => b.width));
const H = Math.min(...boxes.map((b) => b.height));
const side = Math.min(W, H, Math.max(x1 - x0, y1 - y0) + 2 * MARGIN);
const clamp = (v, max) => Math.max(0, Math.min(max - side, Math.round(v)));
const crop = { left: clamp((x0 + x1) / 2 - side / 2, W), top: clamp(y0 - MARGIN, H), width: side, height: side };
console.log(`Recorte común (${NAMES.length} poses):`, crop);

for (const name of [...NAMES, ...EXTRA]) {
  for (const w of WIDTHS) {
    await sharp(`${DIR}${name}.png`)
      .extract(crop)
      .resize(w, w)
      .webp({ quality: 86, alphaQuality: 100, effort: 6 })
      .toFile(`${OUT}${name}-${w}.webp`);
  }
  console.log(`✓ ${name}`);
}
