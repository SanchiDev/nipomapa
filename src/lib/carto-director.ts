/**
 * «Director» de las frases de Carto-chan: memoria común a todos los disparadores
 * (baraja general, reacciones a sitios, filtros, easter eggs…) para que no repita
 * una frase reciente aunque llegue por otro camino, y tiempos mínimos entre frases
 * del mismo tipo. Todo en memoria: se olvida al recargar (nada en localStorage).
 * Sin dependencias del DOM: se puede probar con node --test.
 */
import type { CartoTip } from '../data/cartoChanMessages';

/** Cuántas frases recientes recuerda (ninguna de ellas se vuelve a elegir mientras haya otra). */
export const RECENT_MAX = 15;

const recent: string[] = [];

/** Clave con la que se recuerda una frase (la plantilla si tiene huecos). */
export const tipKey = (tip: CartoTip): string => tip.key ?? tip.text;

/** Apunta una frase recién dicha (la mueve al final si ya estaba). */
export function remember(tip: CartoTip): void {
  const key = tipKey(tip);
  const at = recent.indexOf(key);
  if (at !== -1) recent.splice(at, 1);
  recent.push(key);
  if (recent.length > RECENT_MAX) recent.shift();
}

/** ¿Está entre las RECENT_MAX últimas frases dichas? */
export const isRecent = (tip: CartoTip): boolean => recent.includes(tipKey(tip));

/**
 * Elige al azar una frase de `list` que cumpla `accept` y no esté entre las recientes.
 * Si todas son recientes, la que se dijo hace más tiempo (nunca la última, si hay otra).
 */
export function pickFresh<T extends CartoTip>(list: readonly T[], accept: (tip: T) => boolean = () => true, random = Math.random): T | undefined {
  const candidates = list.filter(accept);
  if (candidates.length === 0) return undefined;
  const fresh = candidates.filter((t) => !isRecent(t));
  if (fresh.length > 0) return fresh[Math.floor(random() * fresh.length)];
  return candidates.reduce((best, t) => (recent.indexOf(tipKey(t)) < recent.indexOf(tipKey(best)) ? t : best));
}

/* Tiempos mínimos entre frases del mismo tipo (p. ej. «hora del día», «dato de la sesión»). */
const lastAt = new Map<string, number>();

/** ¿Ha pasado al menos `ms` desde la última frase de este tipo? */
export function cooldownReady(kind: string, ms: number, now = Date.now()): boolean {
  const at = lastAt.get(kind);
  return at === undefined || now - at >= ms;
}

/** Apunta que se acaba de decir una frase de este tipo. */
export function markKind(kind: string, now = Date.now()): void {
  lastAt.set(kind, now);
}

/** Solo para pruebas: olvida todo. */
export function resetDirector(): void {
  recent.length = 0;
  lastAt.clear();
}
