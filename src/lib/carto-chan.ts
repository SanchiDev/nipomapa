/**
 * API de cliente de Carto-chan. Las frases viven en src/data/cartoChanMessages.ts;
 * aquí sólo se disparan eventos que escucha el componente CartoChan.astro.
 */
import {
  PLACE_MESSAGES,
  SURPRISE_MESSAGES,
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

/** Comentario del sitio abierto, por subcategoría o por rama. */
export function cartoReactToPlace(categorySlug: string, rootSlug: string): void {
  const tip = PLACE_MESSAGES[categorySlug] ?? PLACE_MESSAGES[rootSlug];
  if (tip) cartoTip(tip);
}

/** Presentación de un sitio elegido con «¡Sorpréndeme!» (pose pointing). */
export function cartoPresent(name: string, categorySlug: string, rootSlug: string): void {
  const intro = SURPRISE_MESSAGES[Math.floor(Math.random() * SURPRISE_MESSAGES.length)] ?? '¡{nombre}!';
  const extra = (PLACE_MESSAGES[categorySlug] ?? PLACE_MESSAGES[rootSlug])?.text;
  cartoTip({ pose: 'pointing', text: [intro.replace('{nombre}', name), extra].filter(Boolean).join(' ') });
}

/** Lo emite el botón «¡Sorpréndeme!»; la página del mapa elige el sitio. */
export const CARTO_SURPRISE_EVENT = 'carto:surprise';
