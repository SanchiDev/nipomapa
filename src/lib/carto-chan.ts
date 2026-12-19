/**
 * API de cliente de Carto-chan. Las frases viven en src/data/cartoChanMessages.ts;
 * aquí sólo se disparan eventos que escucha el componente CartoChan.astro.
 */
import {
  CALENDAR_MESSAGES,
  CATEGORY_ALIASES,
  CATEGORY_NONE_VISIBLE,
  HOUR_MESSAGES,
  MEAL_MESSAGES,
  SAVED_FIRST,
  SAVED_MESSAGES,
  SAVED_MILESTONES,
  SESSION_MESSAGES,
  SURPRISE_REASONS,
  SURPRISE_RECYCLED,
  SURPRISE_STREAK,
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
import { cooldownReady, isRecent, markKind, pickFresh } from './carto-director';
import { CATEGORY_NOUNS, ROOT_LABELS } from '../data/cartoChanFacts';
import { dataFacts, formatDistance, hoursFact, madridTime, nameFact, pickWeighted, type FactPoint, type MadridTime, type PlaceFact } from './carto-facts';
import type { MapPointProps, QuickPlace } from './types';

export type { CartoContext, CartoPose, CartoTip } from '../data/cartoChanMessages';
export { CONTEXT_MESSAGES, PLACE_MESSAGES } from '../data/cartoChanMessages';
export { formatDistance } from './carto-facts';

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

/**
 * El usuario elige una categoría en los filtros: comentario de CATEGORY_MESSAGES
 * (rama o subcategoría con lista propia), sin repetir las recientes (carto-director).
 * Devuelve false si la categoría no tiene frases.
 */
export function cartoCategory(slug: string): boolean {
  const list = CATEGORY_MESSAGES[currentSlug(slug)];
  const tip = list ? pickFresh(list) : undefined;
  if (!tip) return false;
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
  const tip = pickFresh(EDGE_MESSAGES);
  if (!tip) return;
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

export function cartoJapanEnter(): void {
  const tip = pickFresh(JAPAN_MESSAGES);
  if (!tip) return;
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

/* ------------------------------------------------------------------------- *
 * Sitios del mapa y memoria de la visita (solo en memoria, nada en localStorage):
 * con ellos Carto-chan calcula datos reales al abrir un sitio (carto-facts.ts),
 * recuerda qué sitios se han visto y no repite el mismo dato de un sitio.
 * ------------------------------------------------------------------------- */

let points: FactPoint[] = [];

/** La página del mapa pasa los sitios cargados (GeoJSON) en cuanto los tiene. */
export function cartoSetPlaces(features: readonly { properties: MapPointProps; geometry: { coordinates: number[] } }[]): void {
  points = features.map(({ properties: p, geometry }) => ({
    slug: p.s,
    category: currentSlug(p.c),
    root: p.r ? currentSlug(p.r) : undefined,
    city: p.m,
    lngLat: [geometry.coordinates[0] ?? 0, geometry.coordinates[1] ?? 0],
    closed: p.x === 1,
  }));
}

/** Veces que se ha abierto cada sitio en esta visita. */
const visits = new Map<string, number>();
/** Sitios vistos de cada subcategoría. */
const seenByType = new Map<string, Set<string>>();
/** Datos ya dichos: «slug|tipo de dato» y, para las palabras del nombre, «nombre:palabra». */
const saidFacts = new Set<string>();
/** Hitos de la visita ya celebrados (3.er sitio, 3 del mismo tipo…). */
const milestones = new Set<string>();

/** Sitios abiertos en esta visita (para que «¡Sorpréndeme!» no los repita). */
export const cartoSeenSlugs = (): ReadonlySet<string> => new Set(visits.keys());

const fill = (text: string, values: Record<string, string>): string => text.replace(/\{(\w+)\}/g, (all, k: string) => values[k] ?? all);

/** Hito de la visita que toca celebrar al abrir este sitio (o ninguno). */
function sessionMilestone(slug: string, name: string, category: string): CartoTip | undefined {
  if ((visits.get(slug) ?? 0) >= 2 && !milestones.has(`revisit:${slug}`)) {
    milestones.add(`revisit:${slug}`);
    const t = SESSION_MESSAGES.revisit;
    return { pose: t.pose, text: fill(t.text, { nombre: name }), key: t.text };
  }
  const distinct = visits.size;
  if (distinct >= 3 && !milestones.has('third')) {
    milestones.add('third');
    return SESSION_MESSAGES.third;
  }
  if (distinct >= 10 && !milestones.has('tenth')) {
    milestones.add('tenth');
    return SESSION_MESSAGES.tenth;
  }
  const noun = CATEGORY_NOUNS[category];
  if (noun && (seenByType.get(category)?.size ?? 0) >= 3 && !milestones.has(`type:${category}`)) {
    milestones.add(`type:${category}`);
    const t = SESSION_MESSAGES.sameType;
    return { pose: t.pose, text: fill(t.text, { tipo: noun.pl }), key: t.text };
  }
  return undefined;
}

/** ¿Hora de comer o de cenar? (para gastronomía). */
function mealTime(now: MadridTime): 'comer' | 'cenar' | null {
  if (now.minutes >= 13 * 60 && now.minutes <= 15 * 60 + 30) return 'comer';
  if (now.minutes >= 20 * 60 + 30 && now.minutes <= 22 * 60 + 30) return 'cenar';
  return null;
}

/** Comentario de la hora (comer o cenar) para un sitio de gastronomía, como mucho cada 10 min. */
function mealFact(root: string, name: string, now: MadridTime): PlaceFact | null {
  const meal = mealTime(now);
  if (root !== 'gastronomia' || !meal || !cooldownReady('momento', 10 * 60_000)) return null;
  const tip = pickFresh(MEAL_MESSAGES[meal]);
  return tip ? { pose: tip.pose, text: fill(tip.text, { nombre: name }), key: tip.text, kind: 'momento', weight: 2 } : null;
}

/** Reacción genérica de su tipo (PLACE_REACTIONS + consejo de la subcategoría), sin repetir las recientes. */
function genericReaction(category: string, root: string, name: string): CartoTip | undefined {
  const group = placeReactionGroup(category, root);
  const ownTip = PLACE_MESSAGES[category] ?? PLACE_MESSAGES[root];
  const pool = [...(group ? PLACE_REACTIONS[group] : []), ...(ownTip ? [ownTip] : [])];
  const tip = pickFresh(pool);
  if (!tip) return undefined;
  const text = name ? tip.text.replaceAll('{nombre}', name) : tip.text.replaceAll(' en {nombre}', '').replaceAll('{nombre}', 'este sitio');
  return { pose: tip.pose, text, key: tip.text };
}

/** Probabilidad de contar un dato real (si lo hay) en vez de una reacción genérica. */
const FACT_CHANCE = 0.7;

/**
 * Lo que dice Carto-chan al abrir un sitio, por orden: aviso prudente del horario
 * (si suele cerrar pronto o hoy no abre), un hito de la visita y, si no, un dato
 * real (palabra del nombre, recuentos, distancias, la hora de comer) o una reacción
 * de su tipo. Cada dato de un sitio se dice una sola vez por visita.
 */
function placeReaction(place: QuickPlace, now: MadridTime): CartoTip | undefined {
  const category = currentSlug(place.category.slug);
  const root = currentSlug(place.category.root);
  const said = (f: PlaceFact): boolean => saidFacts.has(f.kind.startsWith('nombre:') ? f.kind : `${place.slug}|${f.kind}`);
  const use = (f: PlaceFact): CartoTip => {
    saidFacts.add(f.kind.startsWith('nombre:') ? f.kind : `${place.slug}|${f.kind}`);
    if (f.kind === 'momento') markKind('momento');
    return { pose: f.pose, text: f.text, key: f.key ?? f.text };
  };

  const hours = hoursFact(place.opening_hours, now);
  if (hours && !said(hours)) return use(hours);
  const milestone = sessionMilestone(place.slug, place.name, category);
  if (milestone) return milestone;

  const lngLat: [number, number] | null = place.lng !== null && place.lat !== null ? [place.lng, place.lat] : null;
  const facts = [
    nameFact(place.name),
    ...dataFacts({ slug: place.slug, name: place.name, category, root, city: place.city, lngLat }, points),
    // Si el horario dice que hoy no abre o ya cerró, nada de «¡hora de comer!».
    hours ? null : mealFact(root, place.name, now),
  ].filter((f): f is PlaceFact => !!f && !said(f));
  const generic = genericReaction(category, root, place.name);
  if (facts.length > 0 && (!generic || Math.random() < FACT_CHANCE)) {
    const chosen = pickWeighted(facts);
    if (chosen) return use(chosen);
  }
  return generic;
}

/** Reacción al abrir un sitio: dato real, hito de la visita o comentario de su tipo, sin repetir. */
export function cartoReactToPlace(place: QuickPlace): void {
  const category = currentSlug(place.category.slug);
  const seen = seenByType.get(category) ?? new Set<string>();
  seen.add(place.slug);
  seenByType.set(category, seen);
  const tip = placeReaction(place, madridTime());
  if (tip) cartoPlaceTip(tip);
}

/** Por qué «¡Sorpréndeme!» eligió el sitio (lo decide la página del mapa). */
export interface CartoSurpriseReason {
  /** Metros desde el centro de lo que mira el usuario (si eligió en su zona). */
  nearViewM?: number | undefined;
  /** Eligió gastronomía por ser hora de comer o de cenar. */
  meal?: 'comer' | 'cenar' | undefined;
  /** Ya había enseñado todos los sitios en esta visita: empieza otra vuelta. */
  recycled?: boolean | undefined;
}

/** Hora de comer o cenar ahora en España (para que la página priorice gastronomía). */
export const cartoMealTime = (): 'comer' | 'cenar' | null => mealTime(madridTime());

let surprises = 0;

/** Presentación de un sitio elegido con «¡Sorpréndeme!» (pose pointing), con el porqué. */
export function cartoPresent(place: QuickPlace, reason: CartoSurpriseReason = {}): void {
  surprises++;
  const name = place.name;
  const category = currentSlug(place.category.slug);
  const root = currentSlug(place.category.root);
  const seen = seenByType.get(category) ?? new Set<string>();
  seen.add(place.slug);
  seenByType.set(category, seen);
  const streak = SURPRISE_STREAK[surprises];
  const introTemplate = reason.recycled ? SURPRISE_RECYCLED : streak ?? pickFresh(SURPRISE_MESSAGES.map((t) => ({ pose: 'pointing' as const, text: t })))?.text ?? '¡{nombre}!';
  const distance = reason.nearViewM !== undefined ? formatDistance(reason.nearViewM) : undefined;
  const why = distance
    ? fill(reason.meal ? SURPRISE_REASONS.zonaComida : SURPRISE_REASONS.zona, { distancia: distance, comida: reason.meal ?? '' })
    : reason.meal
      ? fill(SURPRISE_REASONS.comida, { comida: reason.meal })
      : undefined;
  const hours = hoursFact(place.opening_hours, madridTime());
  if (hours) saidFacts.add(`${place.slug}|horario`);
  const extra = hours?.text ?? (why ? undefined : (PLACE_MESSAGES[category] ?? PLACE_MESSAGES[root])?.text);
  cartoPlaceTip({ pose: 'pointing', text: [fill(introTemplate, { nombre: name }), why, extra].filter(Boolean).join(' '), key: introTemplate });
}

/** ¿La fecha cae en el tramo de la frase? (admite tramos que cruzan el año, dic–feb). */
function inRange(now: MadridTime, c: { from: [number, number]; to: [number, number] }): boolean {
  const md = now.month * 100 + now.day;
  const from = c.from[0] * 100 + c.from[1];
  const to = c.to[0] * 100 + c.to[1];
  return from <= to ? md >= from && md <= to : md >= from || md <= to;
}

/** Frases de temporada válidas hoy (varias por mes): las de un día concreto, primero. */
export function cartoSeasonTips(now: MadridTime = madridTime()): CartoTip[] {
  return CALENDAR_MESSAGES.filter((c) => inRange(now, c))
    .sort((a, b) => Number(b.from.join() === b.to.join()) - Number(a.from.join() === a.to.join()))
    .map(({ pose, text }) => ({ pose, text }));
}

/** Frases de la hora del día válidas ahora. */
export function cartoHourTips(now: MadridTime = madridTime()): CartoTip[] {
  return HOUR_MESSAGES.filter((h) => now.minutes >= h.from && now.minutes <= h.to && (!h.days || h.days.includes(now.weekday))).map(({ pose, text }) => ({
    pose,
    text,
  }));
}

/**
 * Frase del momento para el primer saludo de la visita, solo si no se ha visto hace poco
 * (el director recuerda también entre recargas de la misma pestaña): el día señalado del
 * calendario si lo hay; si no, a veces una de temporada (35 %) o de la hora (25 %).
 * Undefined = saludo normal de la baraja.
 */
export function cartoMomentTip(now: MadridTime = madridTime(), random = Math.random): CartoTip | undefined {
  const season = cartoSeasonTips(now).filter((t) => !isRecent(t));
  const special = CALENDAR_MESSAGES.find((c) => c.from.join() === c.to.join() && inRange(now, c) && season.some((t) => t.text === c.text));
  if (special) return { pose: special.pose, text: special.text };
  const r = random();
  if (r < 0.35 && season.length) return pickFresh(season);
  if (r < 0.6) {
    const hour = cartoHourTips(now).filter((t) => !isRecent(t));
    if (hour.length) return pickFresh(hour);
  }
  return undefined;
}

/** Se acaba de guardar un sitio (botón «Guardar»): frase breve, con hitos a los 5 y 10. */
export function cartoSaved(total: number): void {
  const tip = total === 1 ? SAVED_FIRST : (SAVED_MILESTONES[total] ?? pickFresh(SAVED_MESSAGES));
  if (tip) cartoPlaceTip(tip);
}

/** Lo que ve el usuario de una categoría al filtrar (lo calcula la página del mapa). */
export interface CartoCategoryView {
  /** Sitios de la categoría dentro del encuadre. */
  visible: number;
  /** El más cercano al centro del mapa, si no hay ninguno a la vista. */
  nearest?: { city: string; meters: number } | undefined;
}

/**
 * El usuario elige una categoría con el mapa acercado: si no hay ninguno de ese tipo
 * a la vista, dice dónde está el más cercano; si no, su comentario habitual.
 */
export function cartoCategoryView(slug: string, view: CartoCategoryView | null): boolean {
  const s = currentSlug(slug);
  if (view && view.visible === 0 && view.nearest) {
    const noun = CATEGORY_NOUNS[s];
    const label = ROOT_LABELS[s];
    const f = noun?.g === 'f';
    const tipo = noun ? `${f ? 'ninguna' : 'ningún'} ${noun.sg}` : label ? `ningún sitio de ${label}` : 'ningún sitio así';
    const elmas = f ? 'la más cercana' : 'el más cercano';
    const tip = pickFresh(CATEGORY_NONE_VISIBLE);
    if (tip) {
      cartoTip({
        pose: tip.pose,
        key: tip.text,
        text: fill(tip.text, {
          tipo,
          elmas,
          Elmas: elmas.charAt(0).toUpperCase() + elmas.slice(1),
          lo: f ? 'la' : 'lo',
          ciudad: view.nearest.city,
          distancia: formatDistance(view.nearest.meters),
        }),
      });
      return true;
    }
  }
  return cartoCategory(slug);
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
  // Misma ficha que ya estaba abierta (p. ej. vuelve a pulsar su pin): no es otra visita.
  if (openPlace?.slug !== slug) visits.set(slug, (visits.get(slug) ?? 0) + 1);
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
