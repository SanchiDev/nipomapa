/**
 * API de cliente de Carto-chan. Las frases viven en src/data/cartoChanMessages.ts;
 * aquí sólo se disparan eventos que escucha el componente CartoChan.astro.
 */
import {
  CATEGORY_ALIASES,
  CATEGORY_MESSAGES,
  EDGE_MESSAGES,
  JAPAN_BACK,
  JAPAN_MESSAGES,
  NEAR_ME_FAR,
  NEAR_ME_FOUND,
  NEARBY_EMPTY,
  NEARBY_FOUND,
  NEARBY_SAME,
  PLACE_MESSAGES,
  PLACE_REACTIONS,
  SURPRISE_MESSAGES,
  placeReactionGroup,
  type CartoContext,
  type CartoTip,
} from '../data/cartoChanMessages';

export type { CartoContext, CartoPose, CartoTip } from '../data/cartoChanMessages';
export { CONTEXT_MESSAGES, PLACE_MESSAGES } from '../data/cartoChanMessages';

/** Slug actual de una categoría (los antiguos de la base pasan por CATEGORY_ALIASES). */
const currentSlug = (slug: string): string => CATEGORY_ALIASES[slug] ?? slug;

/** Consejo de contexto (una vez por visita). */
export function cartoSay(context: CartoContext): void {
  document.dispatchEvent(new CustomEvent<CartoContext>('carto:say', { detail: context }));
}

/** Bienvenida al cargar el mapa (una vez por visita, de WELCOME_MESSAGES). */
export function cartoWelcome(): void {
  document.dispatchEvent(new CustomEvent('carto:welcome'));
}

/**
 * Vuelta a «Todos» en los filtros: frase general de la baraja con pose neutral (no
 * reabre el bocadillo si se cerró con la ×).
 */
export function cartoAllCategories(): void {
  document.dispatchEvent(new CustomEvent('carto:all'));
}

/** Logo 図: reabre el bocadillo (aunque se cerrara con la ×) con un saludo nuevo. */
export function cartoGreet(): void {
  document.dispatchEvent(new CustomEvent('carto:greet'));
}

/**
 * Sale del aviso de «sin resultados» (búsqueda o filtro vacío), si es lo que
 * está mostrando, con una frase alegre o de bienvenida; si no, no hace nada.
 */
export function cartoRecover(): void {
  document.dispatchEvent(new CustomEvent('carto:recover'));
}

/** Mensaje libre (se muestra siempre que Carto-chan no esté silenciada). */
export function cartoTip(tip: CartoTip): void {
  document.dispatchEvent(new CustomEvent<CartoTip>('carto:tip', { detail: tip }));
}

/** Última frase dicha de cada categoría (para no repetirla dos veces seguidas). */
const lastCategoryTip = new Map<string, CartoTip>();

/**
 * El usuario elige una categoría en los filtros: comentario de CATEGORY_MESSAGES
 * (rama o subcategoría con lista propia), sin repetir el último de esa categoría.
 * Devuelve false si la categoría no tiene frases.
 */
export function cartoCategory(slug: string): boolean {
  const list = CATEGORY_MESSAGES[currentSlug(slug)];
  if (!list || list.length === 0) return false;
  const pool = list.filter((t) => t !== lastCategoryTip.get(slug));
  const tip = pool[Math.floor(Math.random() * pool.length)] ?? list[0];
  if (!tip) return false;
  lastCategoryTip.set(slug, tip);
  cartoTip(tip);
  return true;
}

/*
 * Easter egg del borde, en tiempo real: map.ts avisa cuando el centro del mapa sale
 * de España (cartoEdgeEnter) y cuando vuelve a entrar (cartoEdgeLeave). Sin margen de
 * tiempo ni límite de veces: cada salida es un aviso. Al entrar, Carto-chan dice una
 * frase de EDGE_MESSAGES (sin repetir la anterior); al volver, si sigue diciéndola,
 * recupera su baraja habitual. No con la ficha rápida abierta; tampoco silenciada con
 * la × ni con la lista de cercanos a la vista (eso lo decide CartoChan.astro).
 */
export const CARTO_EDGE_EVENT = 'carto:edge';
export const CARTO_EDGE_LEAVE_EVENT = 'carto:edge-leave';
let lastEdgeTip: CartoTip | undefined;

export interface CartoEdgeDetail {
  tip: CartoTip;
}

/** ¿Está abierta la ficha rápida? */
export function cartoQuickOpen(): boolean {
  if (openPlace) return true;
  const quick = document.getElementById('quick');
  return !!quick && !quick.hidden && quick.getAttribute('aria-hidden') !== 'true';
}

/** El centro del mapa acaba de salir de España: frase aleatoria del borde. */
export function cartoEdgeEnter(): void {
  const pool = EDGE_MESSAGES.filter((t) => t !== lastEdgeTip);
  const tip = pool[Math.floor(Math.random() * pool.length)];
  if (!tip) return;
  lastEdgeTip = tip;
  document.dispatchEvent(new CustomEvent<CartoEdgeDetail>(CARTO_EDGE_EVENT, { detail: { tip } }));
}

/** El mapa vuelve a estar sobre España: Carto-chan suelta la frase del borde si la sigue diciendo. */
export function cartoEdgeLeave(): void {
  document.dispatchEvent(new CustomEvent(CARTO_EDGE_LEAVE_EVENT));
}

/*
 * Easter egg de Japón: map.ts avisa al llegar al Japón real (cartoJapanEnter, solo con
 * gesto del usuario y sin ficha abierta) y al volver (cartoJapanLeave). Solo texto: al
 * soltar, el mapa regresa solo a España.
 */
export const CARTO_JAPAN_EVENT = 'carto:japan';
export const CARTO_JAPAN_LEAVE_EVENT = 'carto:japan-leave';
let lastJapanTip: CartoTip | undefined;

export function cartoJapanEnter(): void {
  const pool = JAPAN_MESSAGES.filter((t) => t !== lastJapanTip);
  const tip = pool[Math.floor(Math.random() * pool.length)];
  if (!tip) return;
  lastJapanTip = tip;
  document.dispatchEvent(new CustomEvent<CartoTip>(CARTO_JAPAN_EVENT, { detail: tip }));
}

/** Salió de Japón: si Carto-chan seguía con la frase de Japón, celebra la vuelta. */
export function cartoJapanLeave(): void {
  document.dispatchEvent(new CustomEvent<CartoTip>(CARTO_JAPAN_LEAVE_EVENT, { detail: JAPAN_BACK }));
}

/** Comentario sobre el sitio abierto en la ficha rápida (se olvida al cerrarla). */
function cartoPlaceTip(tip: CartoTip): void {
  document.dispatchEvent(new CustomEvent<CartoTip>('carto:place', { detail: tip }));
}

/**
 * Se cerró la ficha rápida: si Carto-chan sigue comentando ese sitio, vuelve a
 * su estado por defecto con otra frase (alegre o neutral) de la baraja general.
 * Si entretanto dijo otra cosa (p. ej. «sin resultados»), no la pisa.
 */
export function cartoForgetPlace(): void {
  openPlace = null;
  setNeko(false);
  document.dispatchEvent(new CustomEvent('carto:place-closed'));
}

/* ------------------------------------------------------------------------- *
 * Modo neko: con la ficha de un sitio de NEKO_CATEGORY abierta, Carto-chan usa
 * sus poses con orejas de gato (<pose>_neko). Se decide aquí, en el flujo de
 * carto:place-open / carto:place-closed, así que vale para cualquier forma de
 * abrir la ficha (pin, buscador, cercanos, «¡Sorpréndeme!», ?sitio=…).
 * ------------------------------------------------------------------------- */

/** Subcategoría que activa el modo neko (Manga y anime). */
export const NEKO_CATEGORY = 'manga-anime';
/** Lo escucha CartoChan.astro (detail: true = orejas puestas). */
export const CARTO_NEKO_EVENT = 'carto:neko';

/** Sitio abierto en la ficha rápida (category undefined = aún no se sabe). */
let openPlace: { slug: string; category: string | undefined } | null = null;
let neko = false;

function setNeko(on: boolean): void {
  if (on === neko) return;
  neko = on;
  document.dispatchEvent(new CustomEvent<boolean>(CARTO_NEKO_EVENT, { detail: on }));
}

/** ¿Está activo el modo neko? (para el componente si arranca con la ficha ya abierta). */
export const cartoNekoActive = (): boolean => neko;
/** Slug del sitio abierto en la ficha rápida (null = ninguno). */
export const cartoOpenSlug = (): string | null => openPlace?.slug ?? null;

/**
 * Ya se sabe la subcategoría del sitio abierto (p. ej. al llegar su ficha de la API).
 * `null` = no se pudo saber (error al cargar): sin orejas.
 */
export function cartoPlaceCategory(slug: string, category: string | null): void {
  if (openPlace?.slug !== slug) return;
  openPlace.category = category ?? '';
  setNeko(category === NEKO_CATEGORY);
}

/*
 * Barajas de reacciones al abrir un sitio, una por tipo (restaurante, matcha…):
 * reacciones de PLACE_REACTIONS + el consejo de la subcategoría, sin repetir
 * hasta agotarlas y sin empezar una vuelta con la última frase de la anterior.
 */
const placeDecks = new Map<string, { queue: CartoTip[]; last: CartoTip | undefined }>();

function nextPlaceTip(rawCategory: string, rawRoot: string): CartoTip | undefined {
  const categorySlug = currentSlug(rawCategory);
  const rootSlug = currentSlug(rawRoot);
  const group = placeReactionGroup(categorySlug, rootSlug);
  const ownTip = PLACE_MESSAGES[categorySlug] ?? PLACE_MESSAGES[rootSlug];
  const pool = [...(group ? PLACE_REACTIONS[group] : []), ...(ownTip ? [ownTip] : [])];
  if (pool.length === 0) return undefined;
  // Una baraja por grupo y subcategoría: cada una tiene su propio consejo.
  const key = `${group ?? rootSlug}:${categorySlug}`;
  const deck = placeDecks.get(key) ?? { queue: [], last: undefined };
  placeDecks.set(key, deck);
  if (deck.queue.length === 0) {
    deck.queue = [...pool];
    for (let i = deck.queue.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck.queue[i], deck.queue[j]] = [deck.queue[j] as CartoTip, deck.queue[i] as CartoTip];
    }
    if (deck.queue.length > 1 && deck.queue[deck.queue.length - 1] === deck.last) deck.queue.unshift(deck.queue.pop() as CartoTip);
  }
  deck.last = deck.queue.pop();
  return deck.last;
}

/** Reacción al abrir un sitio: variada según su tipo y sin repetir seguidas. */
export function cartoReactToPlace(categorySlug: string, rootSlug: string, name = ''): void {
  const tip = nextPlaceTip(categorySlug, rootSlug);
  if (!tip) return;
  const text = name ? tip.text.replaceAll('{nombre}', name) : tip.text.replaceAll(' en {nombre}', '').replaceAll('{nombre}', 'este sitio');
  cartoPlaceTip({ pose: tip.pose, text });
}

/** Presentación de un sitio elegido con «¡Sorpréndeme!» (pose pointing). */
export function cartoPresent(name: string, categorySlug: string, rootSlug: string): void {
  const intro = SURPRISE_MESSAGES[Math.floor(Math.random() * SURPRISE_MESSAGES.length)] ?? '¡{nombre}!';
  const extra = (PLACE_MESSAGES[currentSlug(categorySlug)] ?? PLACE_MESSAGES[currentSlug(rootSlug)])?.text;
  cartoPlaceTip({ pose: 'pointing', text: [intro.replace('{nombre}', name), extra].filter(Boolean).join(' ') });
}

/** Lo emite el botón «¡Sorpréndeme!»; la página del mapa elige el sitio. */
export const CARTO_SURPRISE_EVENT = 'carto:surprise';

/* ------------------------------------------------------------------------- *
 * «¿Qué más hay cerca?»
 * Flujo: CartoChan.astro sabe qué sitio está abierto (carto:place-open) y, al
 * pulsar el botón, emite CARTO_NEARBY_EVENT con su slug. La página del mapa
 * calcula los cercanos y responde con cartoShowNearby() o cartoNoNearby(). Al
 * elegir uno de la lista, el componente emite CARTO_NEARBY_PICK_EVENT; al retirar
 * la lista (ficha cerrada, otra frase…), CARTO_NEARBY_CLEAR_EVENT.
 * ------------------------------------------------------------------------- */

/** Un sitio sugerido en la lista de cercanos. */
export interface CartoNearbyItem {
  slug: string;
  name: string;
  /** Ciudad del punto (pista para la ficha rápida). */
  city?: string | undefined;
  /** Nombre de su subcategoría (o rama). */
  categoryName: string;
  /** Slug de su rama principal (icono y color). */
  root: string;
  color: string;
  meters: number;
  lngLat: [number, number];
}

export interface CartoNearbyList {
  tip: CartoTip;
  items: CartoNearbyItem[];
}

/** Botón «¿Qué hay cerca de mí?» → página del mapa (pide la ubicación y responde). */
export const CARTO_NEAR_ME_EVENT = 'carto:near-me';
/** Botón «¿Qué más hay cerca?» → página del mapa (detail: slug del sitio abierto). */
export const CARTO_NEARBY_EVENT = 'carto:nearby';
/** Clic en un sitio de la lista → página del mapa (detail: CartoNearbyItem). */
export const CARTO_NEARBY_PICK_EVENT = 'carto:nearby-pick';
/** La lista de cercanos se retiró del bocadillo → la página quita el resaltado del mapa. */
export const CARTO_NEARBY_CLEAR_EVENT = 'carto:nearby-clear';

const pick = <T>(list: T[]): T => list[Math.floor(Math.random() * list.length)] as T;

/**
 * Se abrió un sitio en la ficha rápida: Carto-chan ofrece «¿Qué más hay cerca?».
 * Con la subcategoría ya conocida (datos del mapa o caché), el modo neko cambia al
 * instante; si no, se mantiene hasta que llegue (cartoPlaceCategory), sin parpadeos.
 */
export function cartoPlaceOpened(slug: string, category?: string): void {
  openPlace = { slug, category };
  if (category !== undefined) setNeko(category === NEKO_CATEGORY);
  document.dispatchEvent(new CustomEvent<string>('carto:place-open', { detail: slug }));
}

/**
 * Muestra la lista de cercanos. `combined` = hay al menos uno de otro tipo
 * (si todos son de la misma subcategoría, la frase no habla de plan combinado).
 */
export function cartoShowNearby(items: CartoNearbyItem[], combined: boolean): void {
  showList(pick(combined ? NEARBY_FOUND : NEARBY_SAME), items);
}

/** Lista de los sitios más cercanos al usuario (`far`: el primero queda muy lejos). */
export function cartoShowNearMe(items: CartoNearbyItem[], far: boolean): void {
  const first = items[0];
  const tip = far && first ? { ...NEAR_ME_FAR, text: NEAR_ME_FAR.text.replace('{distancia}', formatDistance(first.meters)) } : pick(NEAR_ME_FOUND);
  showList(tip, items);
}

function showList(tip: CartoTip, items: CartoNearbyItem[]): void {
  document.dispatchEvent(new CustomEvent<CartoNearbyList>('carto:nearby-list', { detail: { tip, items } }));
}

/** No hay nada cerca: frase en pose thinking y vuelve a ofrecer «¡Sorpréndeme!». */
export function cartoNoNearby(): void {
  document.dispatchEvent(new CustomEvent<CartoTip>('carto:nearby-empty', { detail: pick(NEARBY_EMPTY) }));
}

const KM = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const KM_INT = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });

/** Distancia en formato español: «80 m», «320 m», «1,1 km», «24 km», «1250 km». */
export function formatDistance(meters: number): string {
  const m = Math.round(meters / 10) * 10;
  if (m < 1000) return `${Math.max(10, m)} m`;
  if (meters < 9950) return `${KM.format(meters / 1000)} km`;
  return `${KM_INT.format(meters / 1000)} km`;
}
