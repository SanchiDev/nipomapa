/**
 * Horarios de OpenStreetMap (`opening_hours`) en español natural y en schema.org.
 *
 * Entiende el subconjunto habitual de la sintaxis OSM: días (`Mo`, `Mo-Fr`,
 * listas `Mo,We`), festivos (`PH`) y vacaciones escolares (`SH`), meses
 * (`Jun-Sep`), varios tramos (`13:00-16:00,20:00-23:30`), reglas separadas por
 * `;` o por `,`, `off`/`closed`, `24/7`, horas tras medianoche (`26:00`, `20:00-02:00`),
 * finales abiertos (`20:00+`) y comentarios entre comillas. Cualquier otra cosa
 * (amanecer, semanas, `[1]`…) devuelve null y quien lo muestra enseña el texto
 * original: nunca se inventa un horario.
 *
 * Sin APIs de Node ni del navegador (vale para el Worker y el cliente).
 */

/** Una fila del horario: días («Lun–Vie») y horas («13:00–16:00 y 20:00–23:30»). */
export interface HoursLine {
  days: string;
  hours: string;
}

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'] as const;
type Day = (typeof DAYS)[number];
const DAY_ES: Record<Day, string> = { Mo: 'Lun', Tu: 'Mar', We: 'Mié', Th: 'Jue', Fr: 'Vie', Sa: 'Sáb', Su: 'Dom' };
const HOLIDAY_ES: Record<string, string> = { PH: 'Festivos', SH: 'Vacaciones escolares' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
const MONTH_ES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

const DAY_RE = '(?:Mo|Tu|We|Th|Fr|Sa|Su)';
const DAY_ITEM = new RegExp(`^(${DAY_RE})(?:-(${DAY_RE}))?$`);
const MONTH_ITEM = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)(?:-(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec))?$/;
const TIME_RANGE = /^(\d{1,2}):(\d{2})(?:-(\d{1,2}):(\d{2})|(\+))$/;

/** Una regla ya entendida (sirve tanto para el texto como para schema.org). */
interface Rule {
  months: string | null;
  /** Días de la semana en orden de escritura (rangos ya expandidos a `[desde, hasta]`). */
  dayItems: [Day, Day][];
  holidays: string[];
  /** Tramos `[inicio, fin]` en minutos; fin puede pasar de 1440 (tras medianoche). null = sin hora. */
  ranges: { from: number; to: number | null }[] | null;
  closed: boolean;
  comment: string | null;
}

const pad = (n: number): string => String(n).padStart(2, '0');
/** 26:00 → 02:00; 24:00 se queda (cierre a medianoche). */
const clock = (min: number): string => {
  const m = min > 1440 ? min - 1440 : min;
  return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
};

/** Separa reglas: `;` siempre, y `,` cuando tras ella empieza otra selección de días. */
function splitRules(raw: string): string[] {
  return raw
    .replace(new RegExp(`(\\d|\\+|off|closed|")\\s*,\\s*(?=(?:${DAY_RE}|PH|SH)\\b)`, 'g'), '$1;')
    .split(';')
    .map((r) => r.trim())
    .filter(Boolean);
}

function parseRule(text: string): Rule | null {
  let rest = text;
  let comment: string | null = null;
  const quoted = /"([^"]*)"\s*$/.exec(rest);
  if (quoted) {
    comment = quoted[1]?.trim() || null;
    rest = rest.slice(0, quoted.index).trim();
  }
  const rule: Rule = { months: null, dayItems: [], holidays: [], ranges: null, closed: false, comment };
  const tokens = rest.split(/\s+/).filter(Boolean);
  let i = 0;

  // Meses (opcional): «Jun-Sep» o «Jan,Mar».
  const monthTok = tokens[i];
  if (monthTok && monthTok.split(',').every((m) => MONTH_ITEM.test(m))) {
    rule.months = monthTok
      .split(',')
      .map((m) => {
        const [, a, b] = MONTH_ITEM.exec(m) ?? [];
        const es = (x: string | undefined) => MONTH_ES[MONTHS.indexOf(x as (typeof MONTHS)[number])] ?? '';
        return b ? `${es(a)}–${es(b)}` : es(a);
      })
      .join(', ');
    i++;
  }

  // Días (opcional): «Mo-Fr,PH», «Sa,Su».
  const dayTok = tokens[i];
  if (dayTok && /^[A-Z]/.test(dayTok) && !/^(?:off|closed)$/.test(dayTok)) {
    for (const item of dayTok.split(',')) {
      const d = DAY_ITEM.exec(item);
      if (d) rule.dayItems.push([d[1] as Day, (d[2] ?? d[1]) as Day]);
      else if (item in HOLIDAY_ES) rule.holidays.push(item);
      else return null; // «Mo[1]», «easter», «week 01»…
    }
    i++;
  }

  // Horas (opcional): «13:00-16:00,20:00-23:30».
  const timeTok = tokens[i];
  if (timeTok && /^\d/.test(timeTok)) {
    rule.ranges = [];
    for (const r of timeTok.split(',')) {
      const t = TIME_RANGE.exec(r);
      if (!t) return null; // «sunset», «10:00-12:00/30»…
      const from = Number(t[1]) * 60 + Number(t[2]);
      const to = t[5] ? null : Number(t[3]) * 60 + Number(t[4]);
      if (Number(t[2]) > 59 || (t[4] !== undefined && Number(t[4]) > 59) || from > 1440 || (to !== null && to > 2880)) return null;
      rule.ranges.push({ from, to });
    }
    i++;
  }

  // Modificador (opcional).
  const mod = tokens[i];
  if (mod === 'off' || mod === 'closed') {
    rule.closed = true;
    i++;
  } else if (mod === 'open') {
    i++;
  }

  if (i !== tokens.length) return null;
  if (!rule.months && !rule.dayItems.length && !rule.holidays.length && !rule.ranges && !rule.closed && !rule.comment) return null;
  return rule;
}

function parse(raw: string | null | undefined): Rule[] | 'always' | null {
  const text = raw?.trim();
  if (!text) return null;
  if (text === '24/7') return 'always';
  if (text.includes('||')) return null; // reglas de reserva: mejor el texto original
  const rules: Rule[] = [];
  for (const part of splitRules(text)) {
    const rule = parseRule(part);
    if (!rule) return null;
    rules.push(rule);
  }
  return rules.length ? rules : null;
}

function daysLabel(rule: Rule): string {
  const items = rule.dayItems.map(([a, b]) => {
    if (a === b) return DAY_ES[a];
    if (a === 'Mo' && b === 'Su') return 'Todos los días';
    return `${DAY_ES[a]}–${DAY_ES[b]}`;
  });
  const parts = [...items, ...rule.holidays.map((h) => HOLIDAY_ES[h] ?? h)];
  let label = parts.length ? parts.join(', ') : 'Todos los días';
  if (rule.months) label = parts.length ? `${rule.months}: ${label}` : rule.months;
  return label;
}

function hoursLabel(rule: Rule): string {
  let text: string;
  if (rule.closed) text = 'Cerrado';
  else if (!rule.ranges) text = 'Abierto';
  else {
    const spans = rule.ranges.map(({ from, to }) => {
      if (to === null) return `desde las ${clock(from)}`;
      if (from === 0 && (to === 1440 || to === 1439)) return 'Abierto 24 horas';
      return `${clock(from)}–${clock(to)}`;
    });
    text = spans.length > 1 ? `${spans.slice(0, -1).join(', ')} y ${spans.at(-1)}` : (spans[0] ?? '');
  }
  if (rule.comment) text = rule.ranges || rule.closed ? `${text} (${rule.comment})` : rule.comment;
  return text;
}

/**
 * Horario en filas legibles («Lun–Vie» · «13:00–16:00 y 20:00–23:30»).
 * null si está vacío o usa sintaxis que no se sabe traducir: muestra entonces el original.
 */
export function formatOpeningHours(raw: string | null | undefined): HoursLine[] | null {
  const parsed = parse(raw);
  if (!parsed) return null;
  if (parsed === 'always') return [{ days: 'Todos los días', hours: 'Abierto 24 horas' }];
  return parsed.map((rule) => ({ days: daysLabel(rule), hours: hoursLabel(rule) }));
}

/**
 * `openingHours` de schema.org a partir del horario OSM (misma sintaxis original:
 * «Mo-Fr 13:00-16:00»), una entrada por tramo. Sólo si TODO el horario cabe en esa
 * sintaxis (los cierres «Su off»/«PH off» se omiten: lo no listado está cerrado; con
 * meses, festivos abiertos, finales abiertos o cierres que anulan días abiertos), undefined:
 * mejor sin dato que con uno engañoso.
 */
export function schemaOpeningHours(raw: string | null | undefined): string[] | undefined {
  const parsed = parse(raw);
  if (!parsed) return undefined;
  if (parsed === 'always') return ['Mo-Su'];
  const out: string[] = [];
  const openDays = new Set<number>();
  const expand = (items: [Day, Day][]): number[] =>
    (items.length ? items : ([['Mo', 'Su']] as [Day, Day][])).flatMap(([a, b]) => {
      const days: number[] = [];
      for (let d = DAYS.indexOf(a); ; d = (d + 1) % 7) {
        days.push(d);
        if (d === DAYS.indexOf(b)) return days;
      }
    });
  for (const rule of parsed) {
    if (rule.months || rule.comment) return undefined;
    if (rule.closed && !rule.ranges) {
      // «Su off», «PH off»: en schema.org basta con no listarlos, salvo que anulen días ya abiertos.
      if (rule.dayItems.length && expand(rule.dayItems).some((d) => openDays.has(d))) return undefined;
      if (!rule.dayItems.length && !rule.holidays.length) return undefined;
      continue;
    }
    if (rule.holidays.length || rule.closed || !rule.ranges) return undefined;
    for (const d of expand(rule.dayItems)) openDays.add(d);
    const days = rule.dayItems.length ? rule.dayItems.map(([a, b]) => (a === b ? a : `${a}-${b}`)).join(',') : 'Mo-Su';
    for (const { from, to } of rule.ranges) {
      if (to === null) return undefined;
      out.push(`${days} ${clock(from)}-${clock(to)}`);
    }
  }
  return out.length ? out : undefined;
}

/** Resumen semanal para redactar el texto de la ficha (place-text.ts). */
export interface WeeklyHours {
  /** 24/7. */
  always: boolean;
  /** Abierto cada día, de lunes (0) a domingo (6). */
  openDays: boolean[];
  /** Algún tramo cubre el mediodía (13:00–15:30). */
  lunch: boolean;
  /** Algún tramo cubre la noche (20:30–22:00). */
  dinner: boolean;
  /** Algún tramo pasa de la medianoche. */
  late: boolean;
  /** Algún tramo empieza a las 10:00 o antes. */
  morning: boolean;
}

/**
 * Lo esencial del horario OSM («abre todos los días salvo los lunes, a mediodía y por la
 * noche»). Sólo con horarios sin meses, comentarios ni días sin hora: ante la duda, null
 * y el texto no habla del horario (nunca se inventa).
 */
export function weeklyHours(raw: string | null | undefined): WeeklyHours | null {
  const week = weekSpans(raw);
  if (!week) return null;
  if (week === 'always') return { always: true, openDays: Array(7).fill(true), lunch: true, dinner: true, late: true, morning: true };
  const spans = week.flat();
  if (!spans.length) return null;
  const overlaps = (a: number, b: number) => spans.some(({ from, to }) => from < b && (to ?? from + 180) > a);
  return {
    always: false,
    openDays: week.map((s) => s.length > 0),
    lunch: overlaps(13 * 60, 15 * 60 + 30),
    dinner: overlaps(20 * 60 + 30, 22 * 60),
    late: spans.some(({ to }) => to !== null && to > 1440),
    morning: spans.some(({ from }) => from <= 10 * 60),
  };
}

/** Un tramo de apertura en minutos desde las 00:00 de su día (`to` > 1440 = pasa de medianoche; null = «20:00+»). */
export interface HoursSpan {
  from: number;
  to: number | null;
}

/**
 * Tramos de cada día de la semana, de lunes (0) a domingo (6), o 'always' (24/7).
 * Mismas cautelas que weeklyHours: con meses, comentarios o días sin hora, null.
 * Los festivos (PH) se ignoran: quien lo use debe hablar en tono prudente («suele…»).
 */
export function weekSpans(raw: string | null | undefined): HoursSpan[][] | 'always' | null {
  const parsed = parse(raw);
  if (!parsed) return null;
  if (parsed === 'always') return 'always';
  const week: { from: number; to: number | null }[][] = Array.from({ length: 7 }, () => []);
  const daysOf = (items: [Day, Day][]): number[] =>
    (items.length ? items : ([['Mo', 'Su']] as [Day, Day][])).flatMap(([a, b]) => {
      const days: number[] = [];
      for (let d = DAYS.indexOf(a); ; d = (d + 1) % 7) {
        days.push(d);
        if (d === DAYS.indexOf(b)) return days;
      }
    });
  for (const rule of parsed) {
    if (rule.months || rule.comment) return null;
    // «PH off», «PH 10:00-14:00»: los festivos no cambian el resumen semanal.
    if (!rule.dayItems.length && rule.holidays.length) continue;
    if (!rule.closed && !rule.ranges) return null; // «Mo-Fr open»: sin horas no se puede resumir
    // Como en OSM, una regla posterior sustituye a las anteriores en sus días.
    for (const d of daysOf(rule.dayItems)) week[d] = rule.closed ? [] : [...(rule.ranges ?? [])];
  }
  return week.some((d) => d.length > 0) ? week : null;
}

const WEEKDAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

/** Estado del sitio a esta hora según su horario OSM (ficha rápida: «Abierto · cierra a las 23:30»). */
export interface OpenStatus {
  open: boolean;
  /** «Abierto ahora · cierra a las 16:00», «Cerrado · abre hoy a las 20:30», «Cerrado · abre el martes a las 13:00». */
  label: string;
  /** Tramos de hoy («13:00–16:00 y 20:30–23:30»), o «Hoy no abre»; null si no hay nada que decir. */
  today: string | null;
}

/**
 * Estado ahora mismo. `now`: día de la semana (0 = lunes) y minutos desde las 00:00 en la
 * hora de España (madridTime() de carto-facts.ts). null si el horario no se entiende del todo
 * (meses, comentarios…): mejor no decir nada que decir «abierto» de un sitio cerrado.
 * Los festivos no se tienen en cuenta: quien lo enseñe debe dejar claro que es «según su horario».
 */
export function openStatus(raw: string | null | undefined, now: { weekday: number; minutes: number }): OpenStatus | null {
  const week = weekSpans(raw);
  if (!week) return null;
  if (week === 'always') return { open: true, label: 'Abierto 24 horas', today: null };
  // «20:00-02:00» puede llegar con to <= from o con to > 1440: en los dos casos pasa de medianoche.
  const day = (d: number): { from: number; to: number | null }[] =>
    (week[((d % 7) + 7) % 7] ?? []).map((s) => ({ from: s.from, to: s.to !== null && s.to <= s.from ? s.to + 1440 : s.to }));
  const today = day(now.weekday);
  const fromYesterday = day(now.weekday - 1)
    .filter((s) => s.to !== null && s.to > 1440)
    .map((s) => ({ from: s.from - 1440, to: (s.to as number) - 1440 }));
  const m = now.minutes;
  const todayText = today.length
    ? today.map((s) => (s.to === null ? `desde las ${clock(s.from)}` : `${clock(s.from)}–${clock(s.to)}`)).join(' y ')
    : 'Hoy no abre';

  const current = [...fromYesterday, ...today].find((s) => s.from <= m && (s.to === null || m < s.to));
  if (current) {
    return { open: true, label: current.to === null ? 'Abierto ahora' : current.to === 1440 ? 'Abierto ahora · cierra a medianoche' : `Abierto ahora · cierra a las ${clock(current.to)}`, today: todayText };
  }
  const laterToday = today.filter((s) => s.from > m).sort((a, b) => a.from - b.from)[0];
  if (laterToday) return { open: false, label: `Cerrado · abre hoy a las ${clock(laterToday.from)}`, today: todayText };
  for (let i = 1; i <= 7; i++) {
    const first = day(now.weekday + i).sort((a, b) => a.from - b.from)[0];
    if (!first) continue;
    const when = i === 1 ? 'mañana' : `el ${WEEKDAY_NAMES[(now.weekday + i) % 7]}`;
    return { open: false, label: `Cerrado · abre ${when} a las ${clock(first.from)}`, today: todayText };
  }
  return null;
}
