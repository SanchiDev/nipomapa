/**
 * API de cliente de Carto-chan. Las frases viven en src/data/cartoChanMessages.ts;
 * aquí sólo se disparan eventos que escucha el componente CartoChan.astro.
 */
import {
  PLACE_MESSAGES,
  PLACE_REACTIONS,
  SURPRISE_MESSAGES,
  placeReactionGroup,
  type CartoContext,
  type CartoTip,
} from '../data/cartoChanMessages';

export type { CartoContext, CartoPose, CartoTip } from '../data/cartoChanMessages';
export { CONTEXT_MESSAGES, PLACE_MESSAGES } from '../data/cartoChanMessages';

/** Consejo de contexto (una vez por visita). */
export function cartoSay(context: CartoContext): void {
  document.dispatchEvent(new CustomEvent<CartoContext>('carto:say', { detail: context }));
}

/** Bienvenida al cargar el mapa (una vez por visita, de WELCOME_MESSAGES). */
export function cartoWelcome(): void {
  document.dispatchEvent(new CustomEvent('carto:welcome'));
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
  document.dispatchEvent(new CustomEvent('carto:place-closed'));
}

/*
 * Barajas de reacciones al abrir un sitio, una por tipo (restaurante, matcha…):
 * reacciones de PLACE_REACTIONS + el consejo de la subcategoría, sin repetir
 * hasta agotarlas y sin empezar una vuelta con la última frase de la anterior.
 */
const placeDecks = new Map<string, { queue: CartoTip[]; last: CartoTip | undefined }>();

function nextPlaceTip(categorySlug: string, rootSlug: string): CartoTip | undefined {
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
  const extra = (PLACE_MESSAGES[categorySlug] ?? PLACE_MESSAGES[rootSlug])?.text;
  cartoPlaceTip({ pose: 'pointing', text: [intro.replace('{nombre}', name), extra].filter(Boolean).join(' ') });
}

/** Lo emite el botón «¡Sorpréndeme!»; la página del mapa elige el sitio. */
export const CARTO_SURPRISE_EVENT = 'carto:surprise';
