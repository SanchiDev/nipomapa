/**
 * «Datos reales» de Carto-chan al abrir un sitio, calculados con lo que ya tiene el
 * navegador (los sitios del mapa y la ficha del sitio). Nada inventado: recuentos y
 * distancias sobre los sitios publicados, el horario de OSM en tono prudente
 * («Según su ficha, suele…») y el significado de palabras japonesas del nombre.
 * Sin DOM ni APIs de Node: se prueba con node --test (carto-facts.test.ts).
 */
import { CATEGORY_NOUNS, NAME_WORDS, ROOT_LABELS } from '../data/cartoChanFacts';
import type { CartoPose, CartoTip } from '../data/cartoChanMessages';
import { weekSpans } from './opening-hours';

/** Un sitio del mapa, ya con slugs de categoría actuales. */
export interface FactPoint {
  slug: string;
  category: string;
  root?: string | undefined;
  city?: string | undefined;
  lngLat: [number, number];
  /** No abierto (cerrado temporalmente): no cuenta en recuentos ni distancias. */
  closed?: boolean;
}

/** El sitio abierto en la ficha. */
export interface FactPlace {
  slug: string;
  name: string;
  category: string;
  root: string;
  city?: string | null | undefined;
  lngLat?: [number, number] | null | undefined;
  openingHours?: string | null | undefined;
}

/** Un dato candidato: `kind` sirve para no repetirlo y `weight` para elegir entre varios. */
export interface PlaceFact extends CartoTip {
  kind: string;
  weight: number;
}

/** Fecha y hora en España peninsular (Europe/Madrid), donde están los sitios. */
export interface MadridTime {
  /** 0 = lunes … 6 = domingo. */
  weekday: number;
  /** Minutos desde las 00:00. */
  minutes: number;
  month: number;
  day: number;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const madridFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Madrid',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  month: 'numeric',
  day: 'numeric',
  hourCycle: 'h23',
});

export function madridTime(date = new Date()): MadridTime {
  const parts = Object.fromEntries(madridFormat.formatToParts(date).map((p) => [p.type, p.value]));
  return {
    weekday: Math.max(0, WEEKDAYS.indexOf(parts['weekday'] ?? 'Mon')),
    minutes: Number(parts['hour']) * 60 + Number(parts['minute']),
    month: Number(parts['month']),
    day: Number(parts['day']),
  };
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

/** Distancia en metros entre dos puntos [lng, lat]. */
export function distanceM([lng1, lat1]: [number, number], [lng2, lat2]: [number, number]): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 12_742_000 * Math.asin(Math.sqrt(a));
}

/** Minúsculas, sin tildes y con espacios simples (para comparar nombres y municipios). */
export const plain = (text: string): string =>
  text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const fact = (kind: string, pose: CartoPose, text: string, key: string, weight: number): PlaceFact => ({ kind, pose, text, key, weight });
const clock = (minutes: number): string => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * Aviso prudente según el horario de OSM: suele cerrar en menos de una hora, hoy no
 * suele abrir, abre más tarde o a esta hora ya suele estar cerrado. Si el horario no
 * se entiende del todo, o el tramo actual no tiene hora de cierre, nada.
 */
export function hoursFact(raw: string | null | undefined, now: MadridTime): PlaceFact | null {
  const week = weekSpans(raw);
  if (!week || week === 'always') return null;
  // «20:00-02:00» llega como to < from: pasa de medianoche.
  const day = (d: number) => (week[d] ?? []).map((s) => ({ from: s.from, to: s.to !== null && s.to <= s.from ? s.to + 1440 : s.to }));
  const today = day(now.weekday);
  const yesterday = day((now.weekday + 6) % 7);
  // Tramos que cubren hoy: los de hoy y los de ayer que pasan de medianoche.
  const spans = [...today, ...yesterday.filter((s) => s.to !== null && s.to > 1440).map((s) => ({ from: s.from - 1440, to: (s.to as number) - 1440 }))];
  const m = now.minutes;
  const current = spans.find((s) => s.from <= m && (s.to === null || m < s.to));
  if (current) {
    if (current.to === null) return null;
    const left = current.to - m;
    if (left > 60) return null;
    const rounded = Math.max(5, Math.round(left / 5) * 5);
    return fact('horario', 'thinking', `Según su ficha, suele cerrar en unos ${rounded} min. Si vas, mejor no entretenerse.`, 'horario:cierra', 10);
  }
  if (spans.length === 0) {
    if (!week.some((d) => d.length > 0)) return null;
    return fact('horario', 'thinking', 'Según su ficha, hoy no suele abrir. ¡Apúntalo para otro día!', 'horario:hoy-no', 10);
  }
  const next = spans.filter((s) => s.from > m).sort((a, b) => a.from - b.from)[0];
  if (next) return fact('horario', 'thinking', `Según su ficha, hoy suele abrir a las ${clock(next.from)}.`, 'horario:abre', 8);
  return fact('horario', 'thinking', 'Según su ficha, a esta hora ya suele estar cerrado. ¡Otro día será!', 'horario:cerrado', 8);
}

/** Significado de una palabra japonesa con encanto que aparezca en el nombre. */
export function nameFact(name: string): PlaceFact | null {
  const words = ` ${plain(name).split(/[^a-z0-9]+/).filter(Boolean).join(' ')} `;
  for (const entry of NAME_WORDS) {
    if (entry.words.some((w) => words.includes(` ${plain(w).replace(/-/g, ' ')} `))) {
      return fact(`nombre:${entry.words[0]}`, 'pointing', entry.text, entry.text, 4);
    }
  }
  return null;
}

/**
 * Datos calculados con los sitios del mapa: único de su tipo en el municipio, el
 * siguiente de su tipo muy lejos, varios del mismo tipo a un paseo, el más al norte
 * (sur, este, oeste) del mapa y cuántos hay en su municipio.
 */
export function dataFacts(place: FactPlace, points: readonly FactPoint[]): PlaceFact[] {
  const out: PlaceFact[] = [];
  const open = points.filter((p) => !p.closed);
  const self = points.find((p) => p.slug === place.slug);
  const origin = place.lngLat ?? self?.lngLat;
  const others = open.filter((p) => p.slug !== place.slug);
  const noun = CATEGORY_NOUNS[place.category];
  const f = noun?.g === 'f';
  const cityName = place.city ?? self?.city;
  const cityKey = cityName ? plain(cityName) : '';

  if (cityName && cityKey) {
    const inCity = others.filter((p) => p.city && plain(p.city) === cityKey);
    if (inCity.length === 0) {
      out.push(fact('unico', 'happy', `Es el único rincón japonés que tengo en ${cityName}. ¡Toda una rareza!`, 'unico:ciudad', 3));
    } else if (noun && !inCity.some((p) => p.category === place.category)) {
      out.push(fact('unico', 'happy', `Es ${f ? 'la única' : 'el único'} ${noun.sg} que tengo en ${cityName}.`, 'unico:tipo', 3));
    }
    const total = inCity.length + 1;
    if (total >= 5) {
      const label = ROOT_LABELS[place.root];
      const sameRoot = inCity.filter((p) => p.root === place.root).length + 1;
      const text =
        label && sameRoot > 1 && sameRoot < total
          ? `En ${cityName} tengo ${total} rincones japoneses; ${sameRoot} son de ${label}. ¡Da para una ruta!`
          : `En ${cityName} tengo ${total} rincones japoneses. ¡Da para una ruta!`;
      out.push(fact('ciudad', 'happy', text, 'ciudad:total', 1));
    }
  }

  if (origin && noun) {
    const same = others.filter((p) => p.category === place.category).map((p) => distanceM(origin, p.lngLat));
    const nearest = Math.min(...same);
    if (same.length > 0 && nearest > 25_000) {
      const the = f ? 'La siguiente' : 'El siguiente';
      out.push(fact('lejos', 'thinking', `${the} ${noun.sg} más ${f ? 'cercana' : 'cercano'} está a ${formatDistance(nearest)}. ¡Guárdatel${f ? 'a' : 'o'}!`, 'lejos', 2));
    }
    const close = same.filter((d) => d <= 1000).length;
    if (close >= 3) out.push(fact('zona', 'pointing', `Hay ${close} ${noun.pl} más a menos de 1 km: buena zona para comparar.`, 'zona', 1));
  }

  if (origin && open.length >= 20) {
    const [lng, lat] = origin;
    const extremes: [boolean, string][] = [
      [open.every((p) => p.lngLat[1] <= lat), 'norte'],
      [open.every((p) => p.lngLat[1] >= lat), 'sur'],
      [open.every((p) => p.lngLat[0] <= lng), 'este'],
      [open.every((p) => p.lngLat[0] >= lng), 'oeste'],
    ];
    const hit = extremes.find(([is]) => is);
    if (hit) out.push(fact('extremo', 'pointing', `Es el rincón japonés más al ${hit[1]} de todo mi mapa.`, `extremo:${hit[1]}`, 5));
  }
  return out;
}

/** Elige un dato al azar, con más probabilidad cuanto más peso tenga. */
export function pickWeighted<T extends { weight: number }>(list: readonly T[], random = Math.random): T | undefined {
  const total = list.reduce((sum, t) => sum + t.weight, 0);
  let r = random() * total;
  for (const t of list) {
    r -= t.weight;
    if (r < 0) return t;
  }
  return list[list.length - 1];
}
