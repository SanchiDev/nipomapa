/**
 * Cabeceras ilustradas para lugares sin foto: SVG vectorial ligero, sin
 * dependencias ni DOM (funciona en SSR, en Workers y en el navegador).
 *
 * Estilo «estampa japonesa»: escenas con capas, contorno en tinta sumi cálida,
 * rellenos en crema washi con sombreado, sombra suave proyectada y un único
 * acento cálido (bermellón o dorado) en el detalle focal.
 *
 * Composición (viewBox 640×288, recorte centrado; lo esencial queda entre
 * y=40 y y=248. La ficha rápida móvil da a la cabecera la proporción 640×224
 * (quick-card.ts, HEAD_SIZE), así que esa franja nunca se corta):
 *   - fondo en degradado del color de la rama;
 *   - patrón tradicional (wagara) que se desvanece hacia la ilustración;
 *   - un disco de luz tenue detrás de la escena;
 *   - escena ilustrada (caja local 200×200) según subcategoría;
 *   - sello hanko de tinta bermellón sobre un recorte de washi, con el kanji de la rama;
 *   - nombre de la categoría.
 *
 * Todo texto variable se escapa: el resultado es seguro para innerHTML / set:html.
 */

export interface BannerInput {
  /** Slug de la rama principal (gastronomia, tiendas, cultura, naturaleza, instituciones). */
  root: string;
  /** Slug de la subcategoría (o el de la rama si no hay). */
  sub: string;
  /** Color de la rama, #RRGGBB. */
  color: string;
  /** Kanji de la rama (1-2 caracteres), opcional. */
  kanji?: string | null;
  /** Texto pequeño inferior (nombre de la categoría). */
  label?: string | null;
  /** Sufijo único para los ids internos (patrón, degradados, filtros). */
  uid?: string;
}

// --- Paleta de estampa -------------------------------------------------------

/** Crema washi (rellenos principales) y sus sombras. */
const W = '#F6F1E7';
const W2 = '#E6DAC3';
const W3 = '#CDBB9B';
/** Tinta sumi cálida para contornos. */
const INK = '#2B2420';
/** Acentos cálidos. */
const SHU = '#D8432B'; // bermellón
const SHU2 = '#A93222';
const GOLD = '#D9A53F';
/** Tonos naturales puntuales, siempre apagados. */
const WOOD = '#C08A55';
const WOOD2 = '#8E5E37';
const NORI = '#2F3A33';
const AI = '#34466B'; // índigo
const MATCHA = '#86A94E';
const STONE = '#B5AD9C';
const STONE2 = '#8C8473';

type Wagara = 'seigaiha' | 'asanoha' | 'shippo' | 'kikko' | 'ichimatsu';
type Motif =
  | 'chochin' | 'ramen' | 'sushi' | 'izakaya' | 'matcha'
  | 'manga' | 'konbini' | 'books' | 'craft' | 'karaoke'
  | 'dojo' | 'sensu' | 'toro' | 'bridge' | 'kiku';

const WAGARA_BY_ROOT: Record<string, Wagara> = {
  gastronomia: 'seigaiha',
  tiendas: 'ichimatsu',
  cultura: 'shippo',
  naturaleza: 'asanoha',
  instituciones: 'kikko',
};

/** Una ilustración propia por subcategoría (incluye slugs antiguos ya fusionados). */
const MOTIF_BY_SUB: Record<string, Motif> = {
  'restaurantes-japoneses': 'chochin',
  ramen: 'ramen',
  sushi: 'sushi',
  izakayas: 'izakaya',
  'cafeterias-matcha': 'matcha',
  'pastelerias-japonesas': 'matcha',
  'manga-anime': 'manga',
  librerias: 'books',
  'supermercados-asiaticos': 'konbini',
  'ceramica-papeleria': 'craft',
  'artesania-japonesa': 'craft',
  karaoke: 'karaoke',
  'centros-culturales': 'sensu',
  museos: 'sensu',
  asociaciones: 'sensu',
  'artes-marciales': 'dojo',
  'jardines-japoneses': 'toro',
  parques: 'bridge',
  'embajada-consulados': 'kiku',
};

const MOTIF_BY_ROOT: Record<string, Motif> = {
  gastronomia: 'chochin',
  tiendas: 'konbini',
  cultura: 'sensu',
  naturaleza: 'toro',
  instituciones: 'kiku',
};

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);

const r1 = (n: number): string => (Math.round(n * 10) / 10).toString();

/** Oscurece un #RRGGBB mezclándolo con tinta. */
function shade(hex: string, amount: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m?.[1]) return '#1c1c1c';
  const n = parseInt(m[1], 16);
  const mix = (c: number, ink: number): number => Math.round(c * (1 - amount) + ink * amount);
  const [r, g, b] = [mix((n >> 16) & 255, 0x1c), mix((n >> 8) & 255, 0x1c), mix(n & 255, 0x1c)];
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
}

/** Atributo de relleno (con o sin trazo de tinta). */
const f = (c: string): string => `fill="${c}"`;
const NS = 'stroke="none"';

// --- Patrones wagara ---------------------------------------------------------

function wagara(kind: Wagara, id: string): string {
  const stroke = `fill="none" stroke="${W}" stroke-width="1.2"`;
  switch (kind) {
    case 'seigaiha': {
      const arcs = (x: number, y: number): string =>
        [20, 14, 8].map((r) => `M${x - r} ${y}a${r} ${r} 0 0 1 ${r * 2} 0`).join('');
      return `<pattern id="${id}" width="40" height="20" patternUnits="userSpaceOnUse"><path ${stroke} d="${arcs(0, 20)}${arcs(40, 20)}${arcs(20, 10)}"/></pattern>`;
    }
    case 'asanoha': {
      const h = 34.64;
      const tris: [number, number][][] = [
        [[0, 0], [40, 0], [20, h]],
        [[0, 0], [20, h], [-20, h]],
        [[40, 0], [60, h], [20, h]],
        [[20, h], [0, 2 * h], [40, 2 * h]],
        [[-20, h], [0, 2 * h], [20, h]],
        [[20, h], [60, h], [40, 2 * h]],
      ];
      const d = tris
        .map((t) => {
          const cx = (t[0]![0] + t[1]![0] + t[2]![0]) / 3;
          const cy = (t[0]![1] + t[1]![1] + t[2]![1]) / 3;
          const edges = `M${t.map(([x, y]) => `${r1(x)} ${r1(y)}`).join('L')}Z`;
          const spokes = t.map(([x, y]) => `M${r1(x)} ${r1(y)}L${r1(cx)} ${r1(cy)}`).join('');
          return edges + spokes;
        })
        .join('');
      return `<pattern id="${id}" width="40" height="${r1(2 * h)}" patternUnits="userSpaceOnUse"><path fill="none" stroke="${W}" stroke-width="0.9" d="${d}"/></pattern>`;
    }
    case 'shippo':
      return `<pattern id="${id}" width="40" height="40" patternUnits="userSpaceOnUse"><g ${stroke}>${[
        [0, 0], [40, 0], [0, 40], [40, 40], [20, 20],
      ].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="20"/>`).join('')}</g></pattern>`;
    case 'kikko':
      return `<pattern id="${id}" width="60" height="34.64" patternUnits="userSpaceOnUse"><path ${stroke} d="M0 17.32L10 0H30L40 17.32L30 34.64H10ZM40 17.32H60"/></pattern>`;
    case 'ichimatsu':
      return `<pattern id="${id}" width="28" height="28" patternUnits="userSpaceOnUse"><g fill="${W}" fill-opacity="0.55"><rect width="14" height="14"/><rect x="14" y="14" width="14" height="14"/></g></pattern>`;
  }
}

// --- Piezas reutilizables ----------------------------------------------------

/** Sombra de suelo bajo la escena. */
const ground = (cx: number, cy: number, rx: number, ry = 8): string =>
  `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${INK}" fill-opacity="0.22" ${NS}/>`;

/** Vapor ondulante en crema. */
const steam = (xs: number[], y: number): string =>
  `<path d="${xs.map((x) => `M${x} ${y}c-8-9 8-14 0-23s8-15 0-24`).join('')}" fill="none" stroke="${W}" stroke-width="3" opacity="0.85"/>`;

/** Destello de 4 puntas (manga, karaoke). */
const sparkle = (x: number, y: number, r: number, c: string): string =>
  `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${c}" stroke-width="1.6"/>`;

/** Palillo/varilla gruesa: contorno de tinta + color encima. */
const stick = (d: string, c: string, w = 4): string =>
  `<path d="${d}" fill="none" stroke-width="${w + 3}"/><path d="${d}" fill="none" stroke="${c}" stroke-width="${w}"/>`;

/** Arcos seigaiha en una banda (cuenco del ramen, abanico). */
function seigaihaRow(x0: number, x1: number, y: number, r: number, c: string): string {
  let d = '';
  for (let x = x0; x <= x1; x += r * 2) d += `M${x - r} ${y}a${r} ${r} 0 0 1 ${r * 2} 0m${-r * 0.45} 0a${r * 0.55} ${r * 0.55} 0 0 0 ${-r * 1.1} 0`;
  return `<path d="${d}" fill="none" stroke="${c}" stroke-width="2"/>`;
}

/** Hoja de momiji: estrella de 7 puntas. */
function momiji(cx: number, cy: number, r: number, rot: number, c: string): string {
  const pts: string[] = [];
  for (let i = 0; i < 14; i++) {
    const a = rot + (i * Math.PI) / 7 - Math.PI / 2;
    const rr = i % 2 === 0 ? (i === 0 ? r : i === 2 || i === 12 ? r * 0.9 : r * 0.68) : r * 0.36;
    pts.push(`${r1(cx + rr * Math.cos(a))} ${r1(cy + rr * Math.sin(a))}`);
  }
  return `<path d="M${pts.join('L')}Z" fill="${c}" stroke-width="1.8"/>`;
}

/** Flor de cerezo (5 pétalos con muesca). */
function sakura(cx: number, cy: number, r: number, rot = 0): string {
  let d = '';
  for (let k = 0; k < 5; k++) {
    const a = rot + (k * 2 * Math.PI) / 5;
    const p = (x: number, y: number): string =>
      `${r1(cx + x * Math.cos(a) - y * Math.sin(a))} ${r1(cy + x * Math.sin(a) + y * Math.cos(a))}`;
    d += `M${p(0, 0)}C${p(-r * 0.6, -r * 0.3)} ${p(-r * 0.5, -r)} ${p(-r * 0.14, -r)}L${p(0, -r * 0.8)}L${p(r * 0.14, -r)}C${p(r * 0.5, -r)} ${p(r * 0.6, -r * 0.3)} ${p(0, 0)}Z`;
  }
  return `<path d="${d}" fill="#F4C3CC" stroke-width="1.4"/><circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(r * 0.18)}" fill="${SHU}" ${NS}/>`;
}

/** Ids internos de cada banner (degradados y patrones de las escenas). */
interface Ids {
  glow: string;
  dots: string;
}

// --- Escenas (caja local 200×200, contorno en tinta) ---------------------------

function motif(kind: Motif, ids: Ids): string {
  switch (kind) {
    case 'chochin':
      // Farolillo chōchin encendido junto a una cortina noren sobre la entrada.
      return [
        ground(108, 184, 92),
        // halo del farol
        `<circle cx="44" cy="96" r="58" fill="#FFD98A" fill-opacity="0.22" ${NS}/>`,
        // vara del noren
        `<rect x="66" y="22" width="132" height="9" rx="4.5" ${f(WOOD2)}/>`,
        // entrada con shōji
        `<rect x="80" y="104" width="108" height="76" ${f(W2)}/>`,
        `<path d="M98 104v76M116 104v76M134 104v76M152 104v76M170 104v76M80 128h108M80 154h108" stroke-width="1.4" opacity="0.7"/>`,
        `<path d="M70 180H198" stroke-width="3.5"/>`,
        // noren: dos paños índigo con mon
        `<path d="M78 31H133V110Q120 116 106 110T78 110Z" ${f(AI)}/>`,
        `<path d="M135 31H190V110Q176 116 162 110T135 110Z" ${f(AI)}/>`,
        `<circle cx="134" cy="66" r="17" ${f(W)} stroke-width="2"/>`,
        seigaihaRow(127, 141, 74, 7, SHU),
        `<path d="M134 49V83" stroke="${AI}" stroke-width="2.5"/>`,
        // chōchin
        `<path d="M44 14V40" stroke-width="2.5"/>`,
        `<rect x="28" y="38" width="32" height="10" rx="2" ${f(INK)}/>`,
        `<ellipse cx="44" cy="96" rx="32" ry="48" fill="url(#${ids.glow})"/>`,
        `<path d="M16 72Q44 78 72 72M12.5 96H75.5M16 120Q44 114 72 120M24 54Q44 58 64 54M24 138Q44 134 64 138" fill="none" stroke="${SHU2}" stroke-width="1.8"/>`,
        `<path d="M44 74V118M36 82h16M38 96h12M36 110h16" stroke="${INK}" stroke-width="3" opacity="0.8"/>`,
        `<rect x="28" y="142" width="32" height="10" rx="2" ${f(INK)}/>`,
        `<path d="M44 152v16" stroke="${SHU}" stroke-width="4"/>`,
      ].join('');

    case 'ramen':
      // Cuenco artesanal con ondas seigaiha, fideos, narutomaki, ajitama, nori y vapor.
      return [
        ground(100, 180, 78),
        steam([62, 96, 130], 50),
        // nori de pie, al fondo
        `<path d="M138 60L164 54L168 92L142 96Z" ${f(NORI)}/>`,
        // caldo y fideos
        `<ellipse cx="100" cy="94" rx="86" ry="15" fill="#D9A55A"/>`,
        `<path d="M30 96q9-8 18 0t18 0t18 0M44 102q9-7 18 0t18 0t18 0t18 0M96 92q9-7 18 0" fill="none" stroke="${W}" stroke-width="3.2"/>`,
        // naruto
        `<circle cx="66" cy="88" r="14" ${f(W)} stroke-width="2.4"/>`,
        `<path d="M66 88m-5 0a5 5 0 1 1 5 5a9 9 0 0 1-9-9" fill="none" stroke="#E2667A" stroke-width="2.6"/>`,
        // ajitama (huevo marinado)
        `<ellipse cx="114" cy="90" rx="18" ry="12" ${f(W)} stroke-width="2.4"/>`,
        `<ellipse cx="114" cy="91" rx="9" ry="6.5" fill="#E8902F" ${NS}/>`,
        `<ellipse cx="111" cy="89" rx="3" ry="2" fill="#FFE2A8" ${NS}/>`,
        // cebolleta
        `<g ${f(MATCHA)} stroke-width="1.4"><circle cx="90" cy="100" r="3.5"/><circle cx="140" cy="100" r="3.5"/><circle cx="48" cy="92" r="3"/></g>`,
        // cuenco
        `<path d="M14 94Q20 166 100 166Q180 166 186 94Q160 112 100 110Q40 112 14 94Z" ${f(W)}/>`,
        `<path d="M22 124Q46 162 100 163Q154 162 178 124Q150 150 100 151Q50 150 22 124Z" ${f(W2)} ${NS}/>`,
        `<path d="M28 116Q100 132 172 116" fill="none" stroke="${SHU}" stroke-width="2.4"/>`,
        seigaihaRow(46, 154, 140, 9, SHU),
        `<path d="M72 164L76 178H124L128 164" ${f(W2)}/>`,
        `<path d="M14 94Q100 114 186 94" fill="none" stroke-width="3"/>`,
        // palillos
        stick('M126 30L180 104M142 26L190 98', WOOD, 4),
      ].join('');

    case 'sushi':
      // Bandeja geta de madera con nigiri de salmón y tamago y maki; hashi lacados.
      return [
        ground(100, 182, 88),
        // hashi lacados sobre hashioki
        stick('M24 46L182 32M26 58L184 46', SHU, 4.5),
        `<path d="M168 36l14-1M170 48l14-1" stroke="${GOLD}" stroke-width="4.5"/>`,
        `<rect x="160" y="50" width="22" height="9" rx="4.5" ${f(W2)}/>`,
        // geta
        `<rect x="32" y="138" width="16" height="30" ${f(WOOD2)}/><rect x="152" y="138" width="16" height="30" ${f(WOOD2)}/>`,
        `<rect x="10" y="122" width="180" height="20" rx="3" ${f(WOOD)}/>`,
        `<path d="M22 130h60M98 134h80M40 136h30" stroke="${WOOD2}" stroke-width="1.6"/>`,
        // nigiri de salmón
        `<rect x="20" y="96" width="62" height="28" rx="13" ${f(W)}/>`,
        `<path d="M26 118q8 4 16 0M50 120q8 3 16 0" fill="none" stroke="${W3}" stroke-width="1.8"/>`,
        `<path d="M14 102C24 78 72 74 90 96C70 106 36 108 14 102Z" fill="#F08A5D"/>`,
        `<path d="M30 92l9 10M46 86l9 13M62 84l8 13" stroke="${W}" stroke-width="2.6"/>`,
        // nigiri de tamago con cinta de nori
        `<rect x="92" y="98" width="58" height="26" rx="12" ${f(W)}/>`,
        `<rect x="88" y="84" width="66" height="20" rx="5" fill="#F2C35A"/>`,
        `<path d="M94 92h54" stroke="#D9A33A" stroke-width="1.6"/>`,
        `<rect x="114" y="82" width="14" height="42" ${f(NORI)} stroke-width="2"/>`,
        // maki
        `<circle cx="170" cy="104" r="17" ${f(NORI)}/>`,
        `<circle cx="170" cy="104" r="12" ${f(W)} stroke-width="1.6"/>`,
        `<circle cx="167" cy="102" r="5" fill="${SHU}" ${NS}/><circle cx="174" cy="107" r="3.5" fill="${MATCHA}" ${NS}/>`,
      ].join('');

    case 'izakaya':
      // Tokkuri de sake, ochoko y brochetas de yakitori; farol rojo al fondo.
      return [
        ground(104, 182, 90),
        // farolillo al fondo
        `<circle cx="160" cy="44" r="34" fill="#FFD98A" fill-opacity="0.2" ${NS}/>`,
        `<path d="M160 0V14" stroke-width="2.4"/><rect x="149" y="12" width="22" height="7" rx="2" ${f(INK)}/>`,
        `<ellipse cx="160" cy="44" rx="22" ry="27" fill="url(#${ids.glow})"/>`,
        `<path d="M140 34h40M139 48h42M143 60h34" stroke="${SHU2}" stroke-width="1.6"/>`,
        `<rect x="149" y="69" width="22" height="7" rx="2" ${f(INK)}/>`,
        // tokkuri
        `<path d="M50 46h20v14Q70 70 80 84Q96 104 92 140Q88 170 60 170Q32 170 28 140Q24 104 40 84Q50 70 50 60Z" ${f(W)}/>`,
        `<path d="M30 132Q34 168 60 168Q86 168 90 132Q78 150 60 150Q42 150 30 132Z" ${f(W2)} ${NS}/>`,
        `<path d="M33 104Q60 114 87 104L90 122Q60 132 30 122Z" ${f(AI)} stroke-width="2"/>`,
        seigaihaRow(42, 80, 121, 6, W),
        `<rect x="47" y="40" width="26" height="8" rx="3" ${f(W2)}/>`,
        `<path d="M52 66h16" stroke="${SHU}" stroke-width="3"/>`,
        // ochoko
        `<path d="M98 146h30l-4 22h-22Z" ${f(W)}/><ellipse cx="113" cy="146" rx="15" ry="4" fill="${W2}" stroke-width="2"/>`,
        // plato y yakitori
        `<path d="M108 172h86l-6 8h-74Z" ${f(W2)}/>`,
        stick('M118 168L196 112', WOOD, 3),
        stick('M132 172L198 128', WOOD, 3),
        `<g fill="#A8622E" stroke-width="2.2">${[0.2, 0.38, 0.56].map((t) => `<rect x="${r1(118 + 78 * t - 10)}" y="${r1(168 - 56 * t - 9)}" width="20" height="18" rx="7"/>`).join('')}${[0.22, 0.42, 0.62].map((t) => `<rect x="${r1(132 + 66 * t - 9)}" y="${r1(172 - 44 * t - 8)}" width="18" height="16" rx="6"/>`).join('')}</g>`,
        `<path d="M128 156l6 3M144 146l6 3M160 136l6 3" stroke="${GOLD}" stroke-width="2"/>`,
      ].join('');

    case 'matcha':
      // Chawan con espuma de matcha, chasen de bambú y brocheta de hanami dango.
      return [
        ground(100, 182, 88),
        // hanami dango, detrás del cuenco
        stick('M10 92L86 8', WOOD, 3),
        `<circle cx="70" cy="26" r="14" fill="#F2A7B6"/><circle cx="52" cy="46" r="14" ${f(W)}/><circle cx="34" cy="66" r="14" fill="#9DC06A"/>`,
        `<path d="M65 20a6 6 0 0 1 7-1M47 40a6 6 0 0 1 7-1M29 60a6 6 0 0 1 7-1" stroke="${W}" stroke-width="2" ${f('none')}/>`,
        // chawan
        `<path d="M20 92Q22 166 92 168Q162 166 164 92Z" fill="#E4D5BA"/>`,
        `<path d="M22 92Q40 104 56 100Q60 120 66 100Q92 108 112 100Q118 126 124 100Q146 106 164 92Z" fill="#7A5A44" stroke-width="2"/>`,
        `<path d="M30 134Q40 162 92 165Q144 162 154 134Q132 154 92 154Q52 154 30 134Z" fill="${W3}" ${NS} opacity="0.7"/>`,
        `<path d="M66 166L70 180H114L118 166" ${f(W2)}/>`,
        // espuma de matcha
        `<ellipse cx="92" cy="92" rx="72" ry="13" fill="#E4D5BA"/>`,
        `<ellipse cx="92" cy="93" rx="64" ry="9.5" fill="${MATCHA}" stroke-width="2"/>`,
        `<path d="M58 93q10-5 20 0t20 0t20 0" fill="none" stroke="#C3DA8C" stroke-width="2.4"/>`,
        // chasen
        `<rect x="171" y="22" width="12" height="52" rx="3" fill="#E2C48A"/>`,
        `<path d="M171 40h12M171 56h12" stroke="${WOOD2}" stroke-width="1.6"/>`,
        `<path d="M162 74Q177 150 192 74Z" fill="#EAD7A8"/>`,
        `<path d="M167 76Q177 132 187 76M172 76Q177 120 182 76M177 76V128" fill="none" stroke="${WOOD2}" stroke-width="1.4"/>`,
        `<path d="M164 76Q177 82 190 76" fill="none" stroke="${SHU}" stroke-width="3"/>`,
      ].join('');

    case 'manga': {
      // Tres tomos en abanico con tramas screentone, onomatopeya y destellos.
      const tomo = (x: number, y: number, rot: number, spine: string, art: string): string =>
        `<g transform="translate(${x} ${y}) rotate(${rot})">` +
        `<rect x="-32" y="-48" width="64" height="96" rx="3" ${f(W)}/>` +
        `<rect x="-32" y="-48" width="11" height="96" rx="2" fill="${spine}"/>` +
        art +
        `</g>`;
      return [
        ground(100, 184, 86),
        // líneas de acción
        `<path d="M100 6V24M62 16l9 16M138 16l-9 16M30 46l16 8M170 46l-16 8" stroke="${W}" stroke-width="3" opacity="0.8"/>`,
        tomo(52, 120, -14, AI,
          `<rect x="-17" y="-40" width="42" height="12" fill="${INK}" ${NS}/><rect x="-17" y="-22" width="42" height="56" fill="url(#${ids.dots})" stroke-width="1.6"/><path d="M-17 34L25 -6V34Z" ${f(W)} stroke-width="1.6"/>`),
        tomo(148, 120, 13, GOLD,
          `<rect x="-17" y="-40" width="42" height="12" fill="${INK}" ${NS}/><circle cx="4" cy="6" r="20" fill="url(#${ids.dots})" stroke-width="1.6"/><path d="M-12 30h30" stroke-width="2"/>`),
        tomo(100, 112, 0, SHU,
          `<rect x="-17" y="-40" width="42" height="14" fill="${SHU}" ${NS}/><path d="M-12 -33h10M3 -33h14" stroke="${W}" stroke-width="3"/><rect x="-17" y="-20" width="42" height="58" fill="url(#${ids.dots})" stroke-width="1.6"/><path d="M-17 38L4 -20L25 38Z" ${f(W)} stroke-width="1.6"/><path d="M4 -4L-3 14H6L0 30" fill="none" stroke="${SHU}" stroke-width="3"/>`),
        // bocadillo de onomatopeya
        `<path d="M150 18l6 10l11-5l-1 12l12 3l-9 8l7 9l-12 1l0 12l-10-7l-7 10l-4-12l-12 3l4-11l-11-6l11-5l-4-11l12 3Z" ${f(W)} stroke-width="2.4"/>`,
        `<path d="M156 34v12" stroke-width="4.5"/><circle cx="156" cy="53" r="2.6" ${f(INK)} ${NS}/>`,
        sparkle(26, 92, 10, GOLD),
        sparkle(180, 96, 8, W),
        sparkle(44, 30, 6, W),
      ].join('');
    }

    case 'konbini':
      // Fachada de tienda tradicional con kanban, noren corto, farolillos y estantes.
      return [
        ground(100, 184, 94),
        // tejadillo
        `<path d="M2 58Q100 34 198 58L192 70H8Z" ${f(INK)}/>`,
        `<path d="M14 64Q100 46 186 64" stroke="${STONE2}" stroke-width="1.6" fill="none"/>`,
        // kanban
        `<rect x="44" y="40" width="112" height="20" rx="2" ${f(WOOD2)}/>`,
        `<path d="M58 50h20M90 50h20M122 50h20" stroke="${GOLD}" stroke-width="4"/>`,
        // fachada
        `<rect x="14" y="70" width="172" height="106" ${f(W)}/>`,
        `<rect x="14" y="70" width="172" height="10" ${f(W3)} stroke-width="2"/>`,
        // escaparate con estantes
        `<rect x="34" y="88" width="132" height="78" ${f(W2)}/>`,
        `<path d="M34 122h132M34 148h132" stroke-width="2"/>`,
        `<g stroke-width="1.6">` +
          `<rect x="40" y="106" width="12" height="16" fill="${SHU}"/><rect x="55" y="110" width="14" height="12" fill="${GOLD}"/><rect x="72" y="104" width="10" height="18" fill="${MATCHA}"/>` +
          `<rect x="118" y="106" width="12" height="16" fill="${AI}"/><rect x="133" y="104" width="10" height="18" fill="${SHU}"/><rect x="146" y="108" width="14" height="14" fill="${W}"/>` +
          `<rect x="40" y="132" width="16" height="16" fill="${NORI}"/><rect x="59" y="134" width="12" height="14" fill="${W}"/><rect x="74" y="130" width="10" height="18" fill="${GOLD}"/>` +
          `<rect x="116" y="132" width="14" height="16" fill="${MATCHA}"/><rect x="133" y="134" width="12" height="14" fill="${SHU}"/><rect x="148" y="130" width="12" height="18" fill="${W}"/>` +
          `<path d="M88 148l10-16l10 16Z" fill="${W}"/><rect x="92" y="140" width="12" height="8" fill="${NORI}"/>` +
        `</g>`,
        // noren corto
        `<path d="M34 80h132v18q-8 4-16 0q-9 4-17 0q-8 4-16 0q-8 4-17 0q-8 4-16 0q-8 4-17 0q-8 4-16 0q-8 4-17 0Z" ${f(AI)} stroke-width="2"/>`,
        `<path d="M67 80v18M100 80v18M133 80v18" stroke="${W}" stroke-width="1.6"/>`,
        // farolillos
        ...[22, 178].map((x) => `<path d="M${x} 66v8" stroke-width="2"/><ellipse cx="${x}" cy="90" rx="10" ry="15" fill="url(#${ids.glow})"/><path d="M${x - 9} 84h18M${x - 9} 96h18" stroke="${SHU2}" stroke-width="1.4"/>`),
        `<rect x="8" y="174" width="184" height="8" rx="2" ${f(W3)}/>`,
      ].join('');

    case 'books':
      // Pila de libros cosidos a la japonesa (wahon) con fude y marcapáginas.
      return [
        ground(100, 182, 84),
        // libro inferior
        `<rect x="22" y="146" width="150" height="26" rx="2" ${f(W2)}/>`,
        `<rect x="22" y="146" width="150" height="6" fill="${W}" stroke-width="2"/>`,
        `<path d="M34 152v20M46 152v20M58 152v20" stroke-width="1.6"/>`,
        // libro índigo
        `<rect x="34" y="118" width="140" height="28" rx="2" ${f(AI)}/>`,
        `<path d="M46 118v28M58 118v28M70 118v28" stroke="${W}" stroke-width="1.8"/>`,
        `<rect x="128" y="124" width="12" height="16" ${f(W)} stroke-width="1.6"/>`,
        // libro superior con daisen (etiqueta del título)
        `<rect x="16" y="92" width="146" height="26" rx="2" ${f(W)}/>`,
        `<rect x="16" y="92" width="146" height="5" fill="${W3}" stroke-width="2"/>`,
        `<path d="M28 97v21M40 97v21M52 97v21" stroke-width="1.6"/>`,
        `<rect x="104" y="100" width="40" height="12" ${f(W2)} stroke-width="1.8"/>`,
        `<path d="M110 106h28" stroke-width="1.8"/>`,
        // cinta del marcapáginas
        `<path d="M86 118v26l7-6l7 6v-26" fill="${SHU}" stroke-width="2"/>`,
        // fude apoyado
        `<g transform="rotate(-38 120 60)">${stick('M60 60H160', '#9B6A3E', 6)}<path d="M160 56Q182 60 160 64Z" ${f(INK)} stroke-width="2"/><rect x="58" y="55" width="10" height="10" rx="2" ${f(GOLD)} stroke-width="2"/></g>`,
        // pétalo de sakura
        sakura(178, 98, 11, 0.3),
      ].join('');

    case 'craft':
      // Kyūsu y yunomi de cerámica junto a un regalo con nudo mizuhiki.
      return [
        ground(100, 182, 90),
        // regalo envuelto (detrás)
        `<rect x="118" y="78" width="70" height="66" rx="3" ${f(W)}/>`,
        `<path d="M118 100h70M153 78v66" stroke="${SHU}" stroke-width="5"/>`,
        `<path d="M153 100c-14-16-30-6-18 4c6 5 14 0 18-4c4 4 12 9 18 4c12-10-4-20-18-4Z" fill="none" stroke="${GOLD}" stroke-width="3"/>`,
        `<path d="M153 100l-10 22M153 100l10 22" stroke="${GOLD}" stroke-width="2.6"/>`,
        // kyūsu
        `<path d="M24 120L4 102" stroke-width="12"/><path d="M24 120L4 102" stroke="${WOOD2}" stroke-width="7"/>`,
        `<path d="M118 126L150 104L154 110L124 140" ${f(STONE)}/>`,
        `<ellipse cx="74" cy="132" rx="52" ry="40" ${f(STONE)}/>`,
        `<path d="M28 146Q40 170 74 172Q108 170 120 146Q100 160 74 160Q48 160 28 146Z" ${f(STONE2)} ${NS}/>`,
        `<path d="M24 124Q74 140 124 124" fill="none" stroke="${W}" stroke-width="2.4" opacity="0.8"/>`,
        `<ellipse cx="74" cy="94" rx="27" ry="8" ${f(STONE2)}/><circle cx="74" cy="84" r="6" fill="${SHU}"/>`,
        // yunomi
        `<path d="M134 146h40l-4 30h-32Z" ${f(W2)}/>`,
        `<path d="M136 160h36" stroke="${AI}" stroke-width="5"/>`,
        `<ellipse cx="154" cy="146" rx="20" ry="5" fill="${MATCHA}" stroke-width="2"/>`,
        steam([150, 164], 132),
      ].join('');

    case 'karaoke':
      // Micrófono de mano con notas doradas, ondas y destellos de neón.
      return [
        ground(96, 184, 70),
        // ondas
        `<path d="M44 40q-16 24 0 48M28 30q-26 34 0 68M150 40q16 24 0 48M166 30q26 34 0 68" fill="none" stroke="${W}" stroke-width="3" opacity="0.75"/>`,
        // cable
        `<path d="M96 168Q96 186 130 182T176 176" fill="none" stroke-width="3.5"/>`,
        // mango
        `<path d="M82 92h28l-6 80h-16Z" ${f(INK)}/>`,
        `<rect x="80" y="112" width="32" height="10" rx="3" fill="${SHU}"/>`,
        `<path d="M92 132v24" stroke="${W3}" stroke-width="2"/>`,
        // cabeza con rejilla
        `<circle cx="96" cy="62" r="34" ${f(W2)}/>`,
        `<circle cx="96" cy="62" r="34" fill="url(#${ids.dots})" ${NS} opacity="0.7"/>`,
        `<path d="M64 52Q96 64 128 52M62 66Q96 78 130 66" fill="none" stroke-width="1.8"/>`,
        `<path d="M66 92Q96 104 126 92" ${f(GOLD)} stroke-width="2.4"/>`,
        `<path d="M78 40a24 24 0 0 1 16-8" fill="none" stroke="${W}" stroke-width="4"/>`,
        // notas
        `<g ${f(GOLD)} stroke-width="2"><ellipse cx="150" cy="138" rx="10" ry="7.5" transform="rotate(-20 150 138)"/><ellipse cx="176" cy="128" rx="10" ry="7.5" transform="rotate(-20 176 128)"/><ellipse cx="34" cy="150" rx="9" ry="7" transform="rotate(-20 34 150)"/></g>`,
        `<path d="M159 134V96L185 88V124M43 146V112Q56 116 56 128" fill="none" stroke-width="3"/>`,
        `<path d="M159 98L185 90" stroke-width="7"/>`,
        sparkle(150, 20, 9, W),
        sparkle(36, 112, 6, GOLD),
      ].join('');

    case 'dojo':
      // Kakemono caligráfico con sello y katana sobre su soporte.
      return [
        ground(108, 184, 90),
        // kakemono
        `<path d="M24 18L44 4L64 18" fill="none" stroke-width="2.2"/>`,
        `<rect x="10" y="16" width="68" height="8" rx="4" ${f(WOOD2)}/>`,
        `<rect x="16" y="24" width="56" height="128" ${f(W3)}/>`,
        `<rect x="22" y="34" width="44" height="104" ${f(W)} stroke-width="1.8"/>`,
        `<g fill="${INK}" ${NS} font-size="30" font-weight="700" text-anchor="middle" font-family="'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP','Noto Serif CJK JP',serif"><text x="44" y="72">武</text><text x="44" y="108">道</text></g>`,
        `<rect x="48" y="116" width="11" height="11" fill="${SHU}" ${NS}/>`,
        `<rect x="8" y="152" width="72" height="9" rx="4.5" ${f(WOOD2)}/>`,
        // katana-kake con katana y wakizashi
        `<rect x="92" y="170" width="106" height="10" rx="2" ${f(WOOD2)}/>`,
        `<path d="M108 170V96h14v74M170 170V96h14v74" ${f(WOOD)}/>`,
        ...([[86, 108, 0], [100, 140, 12]] as const).map(([x0, y0, cut]) =>
          `<path d="M${x0} ${y0}Q150 ${y0 - 10} 200 ${y0 - 6}" fill="none" stroke-width="10"/>` +
          `<path d="M${x0 + 38 - cut} ${y0 - 5}Q164 ${y0 - 10} 200 ${y0 - 6}" fill="none" stroke="#3B2B26" stroke-width="6"/>` +
          `<path d="M${x0} ${y0}L${x0 + 34 - cut} ${y0 - 4.5}" fill="none" stroke="${W2}" stroke-width="6"/>` +
          `<path d="M${x0 + 8} ${y0 - 4}l4 6M${x0 + 16} ${y0 - 5}l4 6M${x0 + 24 - cut / 2} ${y0 - 6}l4 6" stroke-width="1.4"/>` +
          `<ellipse cx="${x0 + 36 - cut}" cy="${y0 - 4.5}" rx="3.5" ry="10" ${f(GOLD)} stroke-width="2"/>` +
          `<path d="M194 ${y0 - 6}h6" stroke="${GOLD}" stroke-width="5"/>`),
        `<path d="M108 120h14M170 120h14M108 150h14M170 150h14" stroke-width="2"/>`,
      ].join('');

    case 'sensu': {
      // Abanico sensu desplegado con olas y sol dorado, y grulla de origami bermellón.
      const cx = 96;
      const cy = 170;
      const R = 112;
      const r = 34;
      const a0 = (210 * Math.PI) / 180;
      const a1 = (330 * Math.PI) / 180;
      const n = 12;
      const p = (rad: number, a: number): string => `${r1(cx + rad * Math.cos(a))} ${r1(cy + rad * Math.sin(a))}`;
      let segs = '';
      for (let i = 0; i < n; i++) {
        const s = a0 + ((a1 - a0) * i) / n;
        const e = a0 + ((a1 - a0) * (i + 1)) / n;
        segs += `<path d="M${p(r, s)}L${p(R, s)}A${R} ${R} 0 0 1 ${p(R, e)}L${p(r, e)}A${r} ${r} 0 0 0 ${p(r, s)}Z" fill="${i % 2 ? W2 : W}" stroke-width="1.4"/>`;
      }
      return [
        ground(100, 184, 84),
        `<path d="M${p(0, a0)}L${p(r, a0)}M${p(0, a1)}L${p(r, a1)}" stroke="${WOOD2}" stroke-width="6"/>`,
        segs,
        `<path d="M${p(R, a0)}A${R} ${R} 0 0 1 ${p(R, a1)}" fill="none" stroke-width="3"/>`,
        `<circle cx="120" cy="96" r="17" fill="${GOLD}" stroke-width="2"/>`,
        `<path d="M${p(64, 3.9)}Q66 104 90 110T${p(68, 5.3)}M${p(84, 3.75)}Q60 88 88 92T${p(90, 5.25)}" fill="none" stroke="${AI}" stroke-width="3"/>`,
        `<circle cx="${cx}" cy="${cy}" r="5" fill="${GOLD}" stroke-width="2"/>`,
        // grulla
        `<g transform="translate(118 112)">` +
          `<path d="M20 48L42 36L66 48L44 62Z" fill="${SHU}"/>` +
          `<path d="M38 38L50 0L56 40Z" fill="${SHU2}"/>` +
          `<path d="M46 38L72 6L62 46Z" fill="${SHU}"/>` +
          `<path d="M24 46L6 14L2 22L10 20L32 44Z" fill="${SHU}"/>` +
          `<path d="M62 46L82 30L70 52Z" fill="${SHU2}"/>` +
          `<path d="M42 36L44 62" stroke-width="1.6"/>` +
        `</g>`,
      ].join('');
    }

    case 'toro':
      // Linterna de piedra tōrō encendida, rama de momiji y arena rastrillada.
      return [
        // arena con ondas de jardín zen
        `<ellipse cx="100" cy="174" rx="98" ry="20" ${f(W2)} stroke-width="2"/>`,
        `<g fill="none" stroke="${W3}" stroke-width="2">${[16, 26, 36].map((k) => `<ellipse cx="156" cy="172" rx="${k + 8}" ry="${k / 3 + 3}"/>`).join('')}<path d="M8 176Q60 168 112 178M16 184Q60 178 104 186"/></g>`,
        `<path d="M142 172Q144 156 158 154Q172 156 170 172Z" ${f(STONE2)}/>`,
        `<path d="M148 166Q152 158 160 158" fill="none" stroke="${STONE}" stroke-width="2"/>`,
        // tōrō
        ground(60, 176, 34, 5),
        `<rect x="34" y="160" width="52" height="12" rx="3" ${f(STONE2)}/>`,
        `<rect x="48" y="118" width="24" height="42" ${f(STONE)}/>`,
        `<rect x="30" y="106" width="60" height="12" rx="2" ${f(STONE)}/>`,
        `<rect x="40" y="72" width="40" height="34" ${f(STONE)}/>`,
        `<rect x="49" y="80" width="22" height="18" fill="#FFCF6E"/>`,
        `<circle cx="60" cy="89" r="16" fill="#FFD98A" fill-opacity="0.28" ${NS}/>`,
        `<path d="M14 72Q60 60 106 72L100 64Q60 36 20 64Z" ${f(STONE)}/>`,
        `<path d="M22 70Q60 60 98 70" fill="none" stroke="${STONE2}" stroke-width="2"/>`,
        `<circle cx="60" cy="42" r="7" ${f(STONE)}/>`,
        // rama de momiji
        `<path d="M200 6Q160 14 136 40T96 50M164 18Q170 40 160 60M140 36Q124 22 120 10" fill="none" stroke="${WOOD2}" stroke-width="3.5"/>`,
        momiji(98, 52, 13, -0.6, SHU),
        momiji(160, 64, 14, 0.2, SHU),
        momiji(120, 10, 11, 0.8, GOLD),
        momiji(186, 36, 12, 0.4, SHU2),
        momiji(138, 46, 9, -0.2, GOLD),
        momiji(124, 120, 8, 0.9, SHU),
      ].join('');

    case 'bridge':
      // Puente taiko-bashi bermellón sobre el estanque y rama de sakura.
      return [
        ground(100, 186, 96, 6),
        // agua
        `<path d="M2 146Q100 132 198 146V176Q100 190 2 176Z" fill="#A9C8C6"/>`,
        `<path d="M20 160q12-5 24 0t24 0M110 168q12-5 24 0t24 0M60 176q10-4 20 0" fill="none" stroke="${W}" stroke-width="2.4"/>`,
        // orillas
        `<path d="M0 150Q22 132 48 142Q40 166 52 182Q20 188 0 180Z" fill="${W2}"/><path d="M200 150Q178 132 152 142Q160 166 148 182Q180 188 200 180Z" fill="${W2}"/>`,
        // puente
        `<path d="M14 142Q100 54 186 142" fill="none" stroke-width="14"/>`,
        `<path d="M14 142Q100 54 186 142" fill="none" stroke="${SHU}" stroke-width="9"/>`,
        `<path d="M24 120Q100 46 176 120" fill="none" stroke-width="2.5"/>`,
        `<path d="M24 120Q100 46 176 120" fill="none" stroke="${SHU}" stroke-width="3"/>`,
        `<g stroke-width="2.4">${[0.2, 0.35, 0.5, 0.65, 0.8].map((t) => {
          const x = 14 + 172 * t;
          const yb = 142 - 176 * t * (1 - t);
          const u = (x - 24) / 152;
          const yt = 120 - 148 * u * (1 - u);
          return `<path d="M${r1(x)} ${r1(yb - 5)}V${r1(yt)}"/>`;
        }).join('')}</g>`,
        `<path d="M40 128v22M160 128v22" stroke-width="7"/><path d="M40 128v22M160 128v22" stroke="${SHU2}" stroke-width="3"/>`,
        // reflejo
        `<path d="M40 164Q100 150 160 164" fill="none" stroke="${SHU}" stroke-width="3" opacity="0.45"/>`,
        // rama de sakura
        `<path d="M0 10Q40 12 70 30T120 36M38 16Q48 36 44 54M84 32Q96 18 110 14" fill="none" stroke="${WOOD2}" stroke-width="3.5"/>`,
        sakura(44, 56, 11, 0.2),
        sakura(72, 32, 12, 0.7),
        sakura(110, 14, 10, 0.1),
        sakura(122, 38, 9, 1.1),
        sakura(16, 12, 9, 0.5),
      ].join('');

    case 'kiku': {
      // Emblema floral de crisantemo sobre placa oficial, con cordón bermellón.
      const petals = (rad: number, off: number, c: string): string => {
        let d = '';
        for (let i = 0; i < 16; i++) {
          const a = ((i + off) * Math.PI) / 8;
          const tip = (k: number, s: number): string =>
            `${r1(100 + k * Math.cos(a) - s * Math.sin(a))} ${r1(88 + k * Math.sin(a) + s * Math.cos(a))}`;
          d += `M${tip(14, -4)}L${tip(rad - 6, -8)}Q${tip(rad + 2, 0)} ${tip(rad - 6, 8)}L${tip(14, 4)}Z`;
        }
        return `<path d="${d}" fill="${c}" stroke-width="1.8"/>`;
      };
      return [
        ground(100, 184, 70),
        // cordón con borla
        `<path d="M100 160Q96 170 100 178" fill="none" stroke="${SHU}" stroke-width="4"/>`,
        `<circle cx="100" cy="166" r="5" ${f(SHU)} stroke-width="2"/>`,
        `<path d="M93 178h14l3 10h-20Z" ${f(SHU)} stroke-width="2"/>`,
        // placa
        `<circle cx="100" cy="88" r="76" ${f(W)}/>`,
        `<circle cx="100" cy="88" r="68" fill="${W2}" stroke-width="1.6"/>`,
        `<circle cx="100" cy="88" r="76" fill="none" stroke="${GOLD}" stroke-width="2" stroke-dasharray="2 5" opacity="0.9"/>`,
        petals(54, 0.5, '#B9862E'),
        petals(56, 0, GOLD),
        `<circle cx="100" cy="88" r="15" fill="${GOLD}" stroke-width="2.2"/>`,
        `<circle cx="100" cy="88" r="8" fill="none" stroke="#B9862E" stroke-width="2"/>`,
      ].join('');
    }
  }
}

// --- Sello hanko ---------------------------------------------------------------

/** Pseudoaleatorio estable a partir de un texto (para bordes irregulares reproducibles). */
function rng(seed: string): () => number {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Rectángulo con bordes irregulares, como la piedra de un sello o el washi rasgado. */
function roughRect(x: number, y: number, w: number, h: number, jitter: number, rand: () => number): string {
  const pts: string[] = [];
  const edge = (x0: number, y0: number, x1: number, y1: number): void => {
    const steps = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / 7));
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const j = (rand() - 0.5) * 2 * jitter;
      const nx = y1 - y0 ? Math.sign(y1 - y0) : 0;
      const ny = x1 - x0 ? -Math.sign(x1 - x0) : 0;
      pts.push(`${r1(x0 + (x1 - x0) * t + nx * j)} ${r1(y0 + (y1 - y0) * t + ny * j)}`);
    }
  };
  edge(x, y, x + w, y);
  edge(x + w, y, x + w, y + h);
  edge(x + w, y + h, x, y + h);
  edge(x, y + h, x, y);
  return `M${pts.join('L')}Z`;
}

/**
 * Sello de tinta bermellón (shubun: kanji en blanco) estampado sobre un recorte
 * de washi, algo girado, con desgaste de tinta. 1-2 caracteres en vertical.
 */
function seal(kanji: string, id: string): string {
  const chars = [...kanji].slice(0, 2);
  const rand = rng(kanji);
  const size = 34;
  const w = 50;
  const h = 14 + chars.length * size;
  const x = 34;
  const y = 54;
  const text = chars
    .map((c, i) => `<text x="${x + w / 2}" y="${y + 7 + size * 0.84 + i * size}" text-anchor="middle">${esc(c)}</text>`)
    .join('');
  return (
    `<g aria-hidden="true" transform="rotate(-3 ${x + w / 2} ${y + h / 2})">` +
    `<path d="${roughRect(x - 7, y - 7, w + 14, h + 14, 1.3, rand)}" fill="${W}" fill-opacity="0.94" filter="url(#sh-${id})"/>` +
    `<g filter="url(#ink-${id})">` +
    `<path d="${roughRect(x, y, w, h, 0.9, rand)}" fill="${SHU}"/>` +
    `<path d="${roughRect(x + 4, y + 4, w - 8, h - 8, 0.6, rand)}" fill="none" stroke="${W}" stroke-width="1.6"/>` +
    `<g fill="${W}" font-size="${size - 3}" font-weight="700" font-family="'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP','Noto Serif CJK JP',serif">${text}</g>` +
    `</g>` +
    `</g>`
  );
}

/** Devuelve el SVG completo de la cabecera (string seguro para innerHTML / set:html). */
export function placeBannerSvg(input: BannerInput): string {
  const id = (input.uid ?? `${input.root}-${input.sub}`).replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'b';
  const pat = WAGARA_BY_ROOT[input.root] ?? 'seigaiha';
  const kind = MOTIF_BY_SUB[input.sub] ?? MOTIF_BY_ROOT[input.root] ?? 'sensu';
  const from = input.color;
  const to = shade(input.color, 0.45);
  const label = input.label ? esc(input.label.toUpperCase()) : '';
  const ids: Ids = { glow: `l-${id}`, dots: `d-${id}` };

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 288" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label || 'Ilustración de la categoría'}" class="nm-banner block h-full w-full">` +
    `<defs>` +
    `<linearGradient id="g-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>` +
    `<linearGradient id="f-${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="0.55" stop-color="#fff" stop-opacity="0.4"/><stop offset="1" stop-color="#fff" stop-opacity="0.1"/></linearGradient>` +
    `<mask id="m-${id}"><rect width="640" height="288" fill="url(#f-${id})"/></mask>` +
    `<radialGradient id="${ids.glow}" cx="0.45" cy="0.4" r="0.65"><stop offset="0" stop-color="#FFF1C9"/><stop offset="0.45" stop-color="#F7A55A"/><stop offset="1" stop-color="${SHU}"/></radialGradient>` +
    `<pattern id="${ids.dots}" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><rect width="5" height="5" fill="${W}"/><circle cx="2.5" cy="2.5" r="1.25" fill="${INK}"/></pattern>` +
    `<filter id="s-${id}" x="-10%" y="-10%" width="120%" height="125%"><feDropShadow dx="0" dy="4" stdDeviation="3.5" flood-color="#1A0F08" flood-opacity="0.3"/></filter>` +
    `<filter id="sh-${id}" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="1" dy="2" stdDeviation="1.5" flood-color="#1A0F08" flood-opacity="0.25"/></filter>` +
    // Desgaste de tinta: ruido que vacía motas del sello y ondula levemente su borde.
    `<filter id="ink-${id}" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="7" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="1.4" result="d"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -11 7.6" result="a"/><feComposite in="d" in2="a" operator="in"/></filter>` +
    wagara(pat, `p-${id}`) +
    `</defs>` +
    `<rect width="640" height="288" fill="url(#g-${id})"/>` +
    `<rect width="640" height="288" fill="url(#p-${id})" opacity="0.26" mask="url(#m-${id})"/>` +
    `<circle cx="476" cy="144" r="126" fill="${W}" fill-opacity="0.1"/>` +
    `<circle cx="476" cy="144" r="126" fill="none" stroke="${W}" stroke-opacity="0.2" stroke-width="1.5" stroke-dasharray="560 200" transform="rotate(-70 476 144)"/>` +
    `<g transform="translate(376 44)" filter="url(#s-${id})" stroke="${INK}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${motif(kind, ids)}</g>` +
    (input.kanji ? seal(input.kanji, id) : '') +
    (label
      ? `<path d="M34 216h28" stroke="${W}" stroke-opacity="0.7" stroke-width="2" stroke-linecap="round"/>` +
        `<text x="32" y="240" fill="${W}" fill-opacity="0.95" font-size="15" font-weight="600" letter-spacing="3.5" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">${label}</text>`
      : '') +
    `</svg>`
  );
}
