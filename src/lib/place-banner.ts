/**
 * Cabeceras ilustradas para lugares sin foto: SVG vectorial ligero, sin
 * dependencias ni DOM (funciona en SSR, en Workers y en el navegador).
 *
 * Composición (viewBox 640×288, recorte centrado; lo esencial queda entre
 * y=40 y y=248 para que no se corte en móviles muy apaisados):
 *   - fondo en degradado del color de la rama;
 *   - patrón tradicional (wagara) que se desvanece hacia la ilustración;
 *   - un disco tenue tipo ensō detrás del motivo;
 *   - ilustración lineal en crema según rama y subcategoría;
 *   - sello (hanko) con el kanji de la rama y el nombre de la categoría.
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
  /** Sufijo único para los ids internos (patrón, degradados). */
  uid?: string;
}

const CREAM = '#FBF8F2';

type Wagara = 'seigaiha' | 'asanoha' | 'shippo' | 'kikko' | 'ichimatsu';
type Motif =
  | 'ramen' | 'sushi' | 'matcha' | 'bento' | 'izakaya' | 'dango'
  | 'manga' | 'books' | 'market' | 'craft' | 'karaoke' | 'noren'
  | 'torii' | 'scroll' | 'sensu' | 'mizuhiki' | 'dojo'
  | 'bamboo' | 'toro' | 'crane';

const WAGARA_BY_ROOT: Record<string, Wagara> = {
  gastronomia: 'seigaiha',
  tiendas: 'ichimatsu',
  cultura: 'shippo',
  naturaleza: 'asanoha',
  instituciones: 'kikko',
};

/** Una ilustración propia por subcategoría (las 18 de la taxonomía). */
const MOTIF_BY_SUB: Record<string, Motif> = {
  'restaurantes-japoneses': 'bento',
  ramen: 'ramen',
  sushi: 'sushi',
  izakayas: 'izakaya',
  'cafeterias-matcha': 'matcha',
  'pastelerias-japonesas': 'dango',
  'manga-anime': 'manga',
  librerias: 'books',
  'supermercados-asiaticos': 'market',
  'ceramica-papeleria': 'craft',
  karaoke: 'karaoke',
  museos: 'scroll',
  'centros-culturales': 'sensu',
  asociaciones: 'mizuhiki',
  'artes-marciales': 'dojo',
  'jardines-japoneses': 'toro',
  parques: 'bamboo',
  'embajada-consulados': 'crane',
};

const MOTIF_BY_ROOT: Record<string, Motif> = {
  gastronomia: 'ramen',
  tiendas: 'noren',
  cultura: 'torii',
  naturaleza: 'bamboo',
  instituciones: 'crane',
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

// --- Patrones wagara ---------------------------------------------------------

function wagara(kind: Wagara, id: string): string {
  const stroke = `fill="none" stroke="${CREAM}" stroke-width="1.2"`;
  switch (kind) {
    case 'seigaiha': {
      // Olas concéntricas en filas desplazadas.
      const arcs = (x: number, y: number): string =>
        [20, 14, 8].map((r) => `M${x - r} ${y}a${r} ${r} 0 0 1 ${r * 2} 0`).join('');
      return `<pattern id="${id}" width="40" height="20" patternUnits="userSpaceOnUse"><path ${stroke} d="${arcs(0, 20)}${arcs(40, 20)}${arcs(20, 10)}"/></pattern>`;
    }
    case 'asanoha': {
      // Hoja de cáñamo: rejilla triangular con radios al centro de cada triángulo.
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
      return `<pattern id="${id}" width="40" height="${r1(2 * h)}" patternUnits="userSpaceOnUse"><path ${stroke} stroke-width="0.9" d="${d}"/></pattern>`;
    }
    case 'shippo':
      // Siete tesoros: círculos entrelazados.
      return `<pattern id="${id}" width="40" height="40" patternUnits="userSpaceOnUse"><g ${stroke}>${[
        [0, 0], [40, 0], [0, 40], [40, 40], [20, 20],
      ].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="20"/>`).join('')}</g></pattern>`;
    case 'kikko':
      // Caparazón de tortuga: hexágonos.
      return `<pattern id="${id}" width="60" height="34.64" patternUnits="userSpaceOnUse"><path ${stroke} d="M0 17.32L10 0H30L40 17.32L30 34.64H10ZM40 17.32H60"/></pattern>`;
    case 'ichimatsu':
      // Damero ichimatsu.
      return `<pattern id="${id}" width="28" height="28" patternUnits="userSpaceOnUse"><g fill="${CREAM}" fill-opacity="0.55"><rect width="14" height="14"/><rect x="14" y="14" width="14" height="14"/></g></pattern>`;
  }
}

// --- Motivos (caja local 200×200, trazo crema) --------------------------------

/** Flor de cerezo: 5 pétalos ovalados con la muesca característica. */
function sakura(cx: number, cy: number, r: number): string {
  let out = '';
  for (let k = 0; k < 5; k++) {
    const rot = k * 72;
    out +=
      `<g transform="translate(${cx} ${cy}) rotate(${rot})">` +
      `<path d="M0 0C${r1(-r * 0.55)} ${r1(-r * 0.3)} ${r1(-r * 0.5)} ${r1(-r * 0.95)} ${r1(-r * 0.12)} ${r1(-r)}L0 ${r1(-r * 0.82)}L${r1(r * 0.12)} ${r1(-r)}C${r1(r * 0.5)} ${r1(-r * 0.95)} ${r1(r * 0.55)} ${r1(-r * 0.3)} 0 0Z"/>` +
      `</g>`;
  }
  return out;
}

/** Destello de 4 puntas (estilo manga). */
function sparkle(x: number, y: number, r: number): string {
  return `<path d="M${x} ${y - r}Q${x} ${y} ${x + r} ${y}Q${x} ${y} ${x} ${y + r}Q${x} ${y} ${x - r} ${y}Q${x} ${y} ${x} ${y - r}Z" fill="${CREAM}" fill-opacity="0.5" stroke-width="2"/>`;
}

/** Hoja de momiji: estrella de 7 puntas con tallo. */
function momiji(cx: number, cy: number, r: number, rot: number): string {
  const pts: string[] = [];
  const lobes = 7;
  for (let i = 0; i < lobes * 2; i++) {
    const a = rot + (i * Math.PI) / lobes - Math.PI / 2;
    const rr = i % 2 === 0 ? (i === 0 ? r : i === 2 || i === 12 ? r * 0.92 : r * 0.7) : r * 0.38;
    pts.push(`${r1(cx + rr * Math.cos(a))} ${r1(cy + rr * Math.sin(a))}`);
  }
  const sa = rot + Math.PI / 2;
  return `<path d="M${pts.join('L')}Z"/><path d="M${r1(cx)} ${r1(cy)}L${r1(cx + r * 0.9 * Math.cos(sa))} ${r1(cy + r * 0.9 * Math.sin(sa))}"/>`;
}

function leaf(x: number, y: number, len: number, angle: number): string {
  return `<path transform="translate(${x} ${y}) rotate(${angle})" d="M0 0Q${len * 0.4} ${-len * 0.16} ${len} 0Q${len * 0.4} ${len * 0.16} 0 0Z" fill="${CREAM}" fill-opacity="0.18"/>`;
}

function motif(kind: Motif): string {
  const soft = `fill="${CREAM}" fill-opacity="0.16"`;
  switch (kind) {
    case 'ramen':
      return [
        // vapor
        '<path d="M70 66c-9-10 9-17 0-28s9-18 0-28M100 62c-9-10 9-17 0-28s9-18 0-28M130 66c-9-10 9-17 0-28" stroke-width="2.5" opacity="0.8"/>',
        // palillos
        '<path d="M120 26L160 100M136 22L170 96"/>',
        // fideos y naruto
        '<path d="M44 98q10-12 20 0t20 0t20 0t20 0" stroke-width="2.5"/>',
        '<circle cx="138" cy="91" r="10"/><path d="M138 91m-4 0a4 4 0 1 1 4 4" stroke-width="2"/>',
        // cuenco
        `<path d="M14 100H186" /><path d="M18 100Q100 196 182 100" ${soft}/><path d="M42 122Q100 156 158 122" stroke-width="2" opacity="0.7"/>`,
        '<path d="M78 146L82 160H118L122 146"/>',
      ].join('');
    case 'sushi':
      return [
        // geta
        `<rect x="12" y="128" width="176" height="14" rx="3" ${soft}/><path d="M38 142v14M162 142v14"/>`,
        // nigiri 1 (salmón con vetas)
        `<rect x="24" y="98" width="68" height="30" rx="14" ${soft}/>`,
        '<path d="M20 104Q56 70 98 96Q60 104 20 104Z"/><path d="M40 94l8 8M54 88l8 9M68 86l8 9" stroke-width="2"/>',
        // nigiri 2 con nori
        `<rect x="108" y="98" width="68" height="30" rx="14" ${soft}/>`,
        '<path d="M104 104Q140 72 182 96Q144 104 104 104Z"/><path d="M134 88V128H150V86" fill="' + CREAM + '" fill-opacity="0.35"/>',
        // palillos
        '<path d="M30 40L176 60M34 52L178 68" stroke-width="2.5"/>',
      ].join('');
    case 'matcha':
      return [
        '<path d="M66 66c-8-9 8-15 0-24s8-16 0-24M96 62c-8-9 8-15 0-24" stroke-width="2.5" opacity="0.8"/>',
        // chawan
        `<ellipse cx="88" cy="104" rx="66" ry="10"/><path d="M22 104C24 166 152 166 154 104" ${soft}/>`,
        '<path d="M44 132Q88 150 132 132" stroke-width="2" opacity="0.7"/><path d="M68 160L72 172H104L108 160"/>',
        // chasen
        '<path d="M180 30V92" stroke-width="5"/>',
        `<path d="M166 92Q180 152 194 92Z" ${soft}/><path d="M172 94Q180 136 188 94M176 94Q180 130 184 94" stroke-width="1.6"/>`,
      ].join('');
    case 'bento':
      return [
        // palillos
        '<path d="M30 46L182 30M34 58L184 42" stroke-width="2.5"/>',
        // caja de bento con compartimentos
        `<rect x="18" y="70" width="164" height="104" rx="8" ${soft}/><path d="M100 70V174M100 122H182"/>`,
        // arroz con umeboshi y sésamo
        `<circle cx="58" cy="122" r="11" fill="${CREAM}" fill-opacity="0.45"/><path d="M34 92l4 2M76 94l4-2M36 150l4-2M78 152l4 2" stroke-width="2"/>`,
        // tamagoyaki
        '<rect x="114" y="84" width="54" height="24" rx="4"/><path d="M130 84v24M146 84v24" stroke-width="2"/>',
        // hoja y gamba
        '<path d="M112 160Q140 126 170 136Q150 164 112 160Z"/><path d="M118 156L160 140" stroke-width="1.8"/>',
      ].join('');
    case 'izakaya':
      return [
        // chōchin colgado
        '<path d="M58 6V28"/><rect x="38" y="28" width="40" height="9" rx="2"/>',
        `<ellipse cx="58" cy="86" rx="34" ry="48" ${soft}/>`,
        '<path d="M28 64Q58 70 88 64M25 86H91M28 108Q58 102 88 108" stroke-width="2"/>',
        '<rect x="38" y="134" width="40" height="9" rx="2"/><path d="M58 143v22M52 165h12" stroke-width="2.5"/>',
        // brochetas de yakitori
        '<path d="M108 182L182 52M132 188L198 70" stroke-width="2.5"/>',
        `<g fill="${CREAM}" fill-opacity="0.22">${[0.3, 0.45, 0.6].map((t) => `<circle cx="${r1(108 + 74 * t)}" cy="${r1(182 - 130 * t)}" r="11"/>`).join('')}${[0.35, 0.5, 0.65].map((t) => `<circle cx="${r1(132 + 66 * t)}" cy="${r1(188 - 118 * t)}" r="10"/>`).join('')}</g>`,
      ].join('');
    case 'dango':
      return [
        // dango en brocheta
        '<path d="M22 184L124 24" stroke-width="2.5"/>',
        `<g fill="${CREAM}" fill-opacity="0.22">${[0.42, 0.6, 0.78].map((t) => `<circle cx="${r1(22 + 102 * t)}" cy="${r1(184 - 160 * t)}" r="16"/>`).join('')}</g>`,
        // daifuku sobre plato
        '<ellipse cx="150" cy="168" rx="44" ry="9"/>',
        `<path d="M116 164Q150 112 184 164Z" ${soft}/><path d="M138 132q12-8 24 0" stroke-width="2" opacity="0.7"/>`,
        // hoja de sakura decorativa
        '<path d="M160 64Q176 40 194 50Q182 74 160 64Z"/>',
      ].join('');
    case 'manga':
      return [
        // líneas de acción
        '<path d="M66 14l10 24M100 6v26M134 14l-10 24" stroke-width="2.2" opacity="0.8"/>',
        // tomo abierto
        `<path d="M100 54Q60 40 16 50V164Q60 154 100 168Z" ${soft}/><path d="M100 54Q140 40 184 50V164Q140 154 100 168Z" ${soft}/>`,
        // viñetas
        '<path d="M28 64L90 68V104L28 100ZM28 110L56 112V150L28 152ZM62 112L90 114V156L62 152Z" stroke-width="2"/>',
        // bocadillo y destellos
        `<ellipse cx="142" cy="88" rx="30" ry="19"/><path d="M128 104L120 120L140 106"/><path d="M142 80v8" stroke-width="4"/><circle cx="142" cy="96" r="2" fill="${CREAM}"/>`,
        sparkle(126, 140, 9),
        sparkle(164, 132, 6),
      ].join('');
    case 'books':
      return [
        // pila de libros con marcapáginas
        `<rect x="30" y="140" width="136" height="24" rx="2" ${soft}/><path d="M146 140v24M40 152h90" stroke-width="2"/>`,
        `<rect x="42" y="116" width="124" height="24" rx="2"/><path d="M150 116v24M52 128h80" stroke-width="2"/>`,
        `<rect x="24" y="92" width="130" height="24" rx="2" ${soft}/><path d="M136 92v24M34 104h86" stroke-width="2"/>`,
        `<path d="M112 92V112L120 104L128 112V92" fill="${CREAM}" fill-opacity="0.4" stroke-width="2"/>`,
        // libro abierto encima
        `<path d="M90 86Q66 70 36 76V40Q66 34 90 50ZM90 86Q114 70 144 76V40Q114 34 90 50Z" ${soft}/>`,
        '<path d="M46 52Q66 48 80 56M46 62Q66 58 80 66M100 56Q114 48 134 52M100 66Q114 58 134 62" stroke-width="1.6"/>',
      ].join('');
    case 'market':
      return [
        // noren a la entrada
        '<path d="M8 26H192" stroke-width="5"/>',
        `<path d="M18 30h50v70H18ZM75 30h50v70H75ZM132 30h50v70h-50Z" ${soft}/>`,
        '<circle cx="100" cy="58" r="11"/><path d="M93 58h14" stroke-width="2"/>',
        // cesta
        `<path d="M20 132H106L96 178H30Z" ${soft}/><path d="M36 132Q63 98 90 132M38 148H90M42 162H86M50 132l-4 46M63 132v46M76 132l4 46" stroke-width="1.8"/>`,
        // onigiri con nori
        `<path d="M150 112Q158 100 166 112L190 160Q194 170 182 170H134Q122 170 126 160Z" ${soft}/>`,
        `<rect x="143" y="144" width="30" height="26" rx="2" fill="${CREAM}" fill-opacity="0.4"/>`,
      ].join('');
    case 'craft':
      return [
        // kyūsu (tetera de asa lateral)
        `<ellipse cx="86" cy="128" rx="52" ry="40" ${soft}/>`,
        '<ellipse cx="86" cy="88" rx="26" ry="7"/><circle cx="86" cy="78" r="5"/>',
        '<path d="M134 120L166 98L170 104L138 134"/><path d="M36 124L8 106" stroke-width="9"/>',
        '<path d="M48 136Q86 154 124 136" stroke-width="2" opacity="0.7"/>',
        // pincel fude y papel
        '<path d="M176 22L186 136" stroke-width="6"/>',
        `<path d="M181 136Q186 168 192 136Z" fill="${CREAM}" fill-opacity="0.6"/>`,
        '<path d="M140 176q20-10 40 0t16 0" stroke-width="2.2" opacity="0.8"/>',
      ].join('');
    case 'karaoke':
      return [
        // ondas de sonido
        '<path d="M30 40q-12 18 0 36M16 30q-20 28 0 56" stroke-width="2.2" opacity="0.8"/>',
        // micrófono con soporte
        `<rect x="56" y="18" width="48" height="70" rx="24" ${soft}/>`,
        '<path d="M58 44h44M58 56h44M58 68h44" stroke-width="1.8"/>',
        '<path d="M42 72Q42 116 80 116Q118 116 118 72M80 116V160M52 164H108"/>',
        // notas musicales
        `<g fill="${CREAM}" fill-opacity="0.85"><ellipse cx="142" cy="110" rx="10" ry="7" transform="rotate(-20 142 110)"/><ellipse cx="160" cy="160" rx="10" ry="7" transform="rotate(-20 160 160)"/><ellipse cx="186" cy="150" rx="10" ry="7" transform="rotate(-20 186 150)"/></g>`,
        '<path d="M151 106V58Q172 66 170 86M169 156V104M195 146V94"/><path d="M169 104L195 94" stroke-width="6"/>',
      ].join('');
    case 'noren':
      return [
        // tejadillo y vigas
        `<path d="M6 58L100 26L194 58Z" ${soft}/><path d="M18 58H182"/>`,
        '<path d="M28 58V180M172 58V180M8 180H192"/>',
        // noren de 3 paños con mon
        `<path d="M36 62h40v58H36ZM80 62h40v58H80ZM124 62h40v58h-40Z" ${soft}/>`,
        '<circle cx="100" cy="88" r="10"/><path d="M100 78v20M90 88h20" stroke-width="2"/>',
        // chōchin
        '<path d="M186 58v10"/>',
        `<ellipse cx="186" cy="92" rx="13" ry="22" ${soft}/><path d="M174 84h24M174 100h24M180 70h12M180 114h12" stroke-width="2"/>`,
      ].join('');
    case 'torii':
      return [
        `<path d="M6 38Q100 54 194 38L188 54Q100 66 12 54Z" ${soft}/>`,
        '<path d="M28 80H172" stroke-width="7"/>',
        '<path d="M54 56L48 182M146 56L152 182" stroke-width="9"/>',
        '<path d="M100 60V80" stroke-width="5"/>',
        '<path d="M14 184H186" stroke-width="2.5"/>',
        // sol poniente
        '<circle cx="100" cy="128" r="22" stroke-width="2" opacity="0.7"/>',
      ].join('');
    case 'scroll':
      return [
        // kakejiku con monte Fuji y sol
        '<path d="M70 20L100 4L130 20"/><path d="M48 20H152" stroke-width="7"/>',
        `<rect x="58" y="24" width="84" height="142" ${soft}/>`,
        '<rect x="67" y="34" width="66" height="112" stroke-width="2"/>',
        `<path d="M74 128L100 82L126 128" /><path d="M91 98L100 82L109 98Q104 94 100 99Q96 94 91 98Z" fill="${CREAM}" fill-opacity="0.5" stroke-width="2"/>`,
        `<circle cx="118" cy="56" r="8" fill="${CREAM}" fill-opacity="0.35"/>`,
        '<path d="M46 168H154" stroke-width="7"/><circle cx="44" cy="168" r="5"/><circle cx="156" cy="168" r="5"/>',
      ].join('');
    case 'mizuhiki':
      return [
        // nudo awaji-musubi (vínculo, unión)
        '<g stroke-width="2.6">',
        ...[0, 6].map((d) => `<ellipse cx="70" cy="108" rx="${40 - d}" ry="${24 - d / 2}" transform="rotate(-28 70 108)"/><ellipse cx="130" cy="108" rx="${40 - d}" ry="${24 - d / 2}" transform="rotate(28 130 108)"/><ellipse cx="100" cy="70" rx="${22 - d / 2}" ry="${34 - d}"/>`),
        '</g>',
        '<path d="M86 124L56 184M94 126L68 186M114 124L144 184M106 126L132 186" stroke-width="2.6"/>',
        `<circle cx="100" cy="100" r="6" fill="${CREAM}"/>`,
      ].join('');
    case 'sensu': {
      const cx = 100;
      const cy = 176;
      const R = 116;
      const r = 40;
      const a0 = (205 * Math.PI) / 180;
      const a1 = (335 * Math.PI) / 180;
      const p = (rad: number, a: number): string => `${r1(cx + rad * Math.cos(a))} ${r1(cy + rad * Math.sin(a))}`;
      let ribs = '';
      for (let i = 0; i <= 10; i++) {
        const a = a0 + ((a1 - a0) * i) / 10;
        ribs += `M${p(r * 0.2, a)}L${p(R, a)}`;
      }
      return [
        `<path d="M${p(r, a0)}L${p(R, a0)}A${R} ${R} 0 0 1 ${p(R, a1)}L${p(r, a1)}A${r} ${r} 0 0 0 ${p(r, a0)}Z" ${soft}/>`,
        `<path d="${ribs}" stroke-width="1.6" opacity="0.85"/>`,
        `<path d="M${p(R - 22, a0)}A${R - 22} ${R - 22} 0 0 1 ${p(R - 22, a1)}" stroke-width="2"/>`,
        `<circle cx="${cx}" cy="${cy}" r="5" fill="${CREAM}"/>`,
        // ola en el abanico
        `<path d="M${p(80, 4.0)}Q100 92 ${p(80, 5.3)}" stroke-width="2" opacity="0.8"/>`,
      ].join('');
    }
    case 'dojo':
      return [
        // katana
        '<path d="M58 36Q124 20 192 24" stroke-width="4"/><path d="M18 44L54 38" stroke-width="8"/>',
        '<ellipse cx="57" cy="37" rx="4" ry="12" transform="rotate(-10 57 37)"/>',
        // obi con nudo
        `<path d="M8 88H192V110H8Z" ${soft}/>`,
        `<rect x="80" y="80" width="40" height="36" rx="8" fill="${CREAM}" fill-opacity="0.3"/>`,
        '<path d="M90 114L68 176L88 180L106 116M112 114L132 176L152 170L122 114"/>',
        '<path d="M72 164l18 4M136 162l16-5" stroke-width="2"/>',
      ].join('');
    case 'bamboo': {
      let stalks = '';
      for (const [x, top] of [[56, 6], [100, 22], [144, 0]] as const) {
        for (let y = top; y < 190; y += 42) {
          const h = Math.min(38, 194 - y);
          stalks += `<rect x="${x - 7}" y="${y}" width="14" height="${h}" rx="5" fill="${CREAM}" fill-opacity="0.14"/>`;
        }
      }
      return [
        stalks,
        '<g stroke-width="2">',
        leaf(63, 50, 48, -28),
        leaf(63, 52, 40, 10),
        leaf(107, 108, 46, -160),
        leaf(107, 110, 40, 160),
        leaf(151, 84, 50, -24),
        leaf(151, 86, 42, 14),
        '</g>',
      ].join('');
    }
    case 'toro':
      return [
        // tōrō de piedra
        `<path d="M34 72L82 44L130 72Z" ${soft}/><path d="M28 74Q82 62 136 74"/><circle cx="82" cy="36" r="7"/>`,
        '<rect x="56" y="76" width="52" height="38" rx="2"/>',
        `<rect x="70" y="84" width="24" height="22" fill="${CREAM}" fill-opacity="0.35"/>`,
        `<rect x="46" y="114" width="72" height="12" rx="2" ${soft}/>`,
        '<rect x="68" y="126" width="28" height="44"/>',
        `<rect x="40" y="170" width="84" height="12" rx="3" ${soft}/>`,
        // momiji
        `<g stroke-width="2.2" fill="${CREAM}" fill-opacity="0.2">${momiji(164, 54, 24, 0.3)}${momiji(176, 132, 16, -0.4)}${momiji(146, 176, 12, 0.9)}</g>`,
      ].join('');
    case 'crane':
      return [
        // grulla de origami
        `<path d="M86 104L116 26L126 102Z" ${soft}/>`,
        '<path d="M56 122L100 96L146 122L102 142Z"/>',
        '<path d="M64 118L32 60L74 112"/><path d="M32 60L20 70L36 68"/>',
        `<path d="M134 116L174 56L150 126Z" ${soft}/>`,
        '<path d="M100 96L102 142" stroke-width="2"/>',
        // flor de cerezo estilizada
        `<g fill="${CREAM}" fill-opacity="0.2" stroke-width="2">${sakura(40, 162, 24)}</g>`,
        '<circle cx="40" cy="164" r="3" fill="' + CREAM + '"/>',
        // línea de horizonte formal
        '<path d="M86 172H192M110 182H192" stroke-width="2" opacity="0.7"/>',
      ].join('');
  }
}

/** Sello vertical con el kanji (1-2 caracteres) en la esquina superior izquierda. */
function seal(kanji: string): string {
  const chars = [...kanji].slice(0, 2);
  const size = 40;
  const h = 18 + chars.length * size;
  const text = chars
    .map((c, i) => `<text x="58" y="${52 + size * 0.82 + i * size}" text-anchor="middle">${esc(c)}</text>`)
    .join('');
  return (
    `<g aria-hidden="true">` +
    `<rect x="30" y="44" width="56" height="${h}" rx="6" fill="${CREAM}" fill-opacity="0.12" stroke="${CREAM}" stroke-opacity="0.85" stroke-width="2"/>` +
    `<rect x="35" y="49" width="46" height="${h - 10}" rx="3" fill="none" stroke="${CREAM}" stroke-opacity="0.4" stroke-width="1"/>` +
    `<g fill="${CREAM}" font-size="${size - 4}" font-family="'Hiragino Mincho ProN','Yu Mincho','Noto Serif JP',serif">${text}</g>` +
    `</g>`
  );
}

/** Devuelve el SVG completo de la cabecera (string seguro para innerHTML / set:html). */
export function placeBannerSvg(input: BannerInput): string {
  const id = (input.uid ?? `${input.root}-${input.sub}`).replace(/[^a-z0-9-]/gi, '').slice(0, 40) || 'b';
  const pat = WAGARA_BY_ROOT[input.root] ?? 'seigaiha';
  const kind = MOTIF_BY_SUB[input.sub] ?? MOTIF_BY_ROOT[input.root] ?? 'torii';
  const from = input.color;
  const to = shade(input.color, 0.45);
  const label = input.label ? esc(input.label.toUpperCase()) : '';

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 288" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label || 'Ilustración de la categoría'}" class="block h-full w-full">` +
    `<defs>` +
    `<linearGradient id="g-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient>` +
    `<linearGradient id="f-${id}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0.9"/><stop offset="0.55" stop-color="#fff" stop-opacity="0.45"/><stop offset="1" stop-color="#fff" stop-opacity="0.15"/></linearGradient>` +
    `<mask id="m-${id}"><rect width="640" height="288" fill="url(#f-${id})"/></mask>` +
    wagara(pat, `p-${id}`) +
    `</defs>` +
    `<rect width="640" height="288" fill="url(#g-${id})"/>` +
    `<rect width="640" height="288" fill="url(#p-${id})" opacity="0.28" mask="url(#m-${id})"/>` +
    `<circle cx="476" cy="144" r="122" fill="${CREAM}" fill-opacity="0.08"/>` +
    `<circle cx="476" cy="144" r="122" fill="none" stroke="${CREAM}" stroke-opacity="0.18" stroke-width="1.5" stroke-dasharray="560 200" transform="rotate(-70 476 144)"/>` +
    `<g transform="translate(376 44)" fill="none" stroke="${CREAM}" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.92">${motif(kind)}</g>` +
    (input.kanji ? seal(input.kanji) : '') +
    (label
      ? `<text x="32" y="238" fill="${CREAM}" fill-opacity="0.92" font-size="15" font-weight="600" letter-spacing="3.5" font-family="system-ui,-apple-system,'Segoe UI',Roboto,sans-serif">${label}</text>`
      : '') +
    `</svg>`
  );
}
