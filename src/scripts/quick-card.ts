/**
 * Ficha rápida del mapa: panel lateral en escritorio y hoja inferior en móvil.
 * Sólo cliente. Construye el DOM con textContent; la única excepción es la
 * cabecera SVG de place-banner, que escapa todo texto variable.
 */
import type { QuickPlace } from '../lib/types';
import { cartoForgetPlace, cartoPlaceCategory, cartoPlaceOpened, cartoReactToPlace, cartoSay } from '../lib/carto-chan';
import { placeBannerSvg } from '../lib/place-banner';
import { enableSwipeDismiss } from './swipe-dismiss';

interface QuickCardElements {
  root: HTMLElement;
  body: HTMLElement;
  close: HTMLButtonElement;
  /** Asa de la hoja en móvil (deslizar hacia abajo para cerrar). */
  handle?: HTMLElement | null | undefined;
  /** Avisa al abrir (slug) y al cerrar (null) la ficha, p. ej. para reflejarlo en la URL. */
  onToggle?: ((slug: string | null) => void) | undefined;
  /** Subcategoría de un sitio según los datos del mapa (para el modo neko sin esperar a la API). */
  categoryOf?: ((slug: string) => string | undefined) | undefined;
  /** Flotantes anclados al borde de la hoja en móvil, que la acompañan al arrastrarla. */
  followers?: (() => HTMLElement[]) | undefined;
}

const MOBILE = window.matchMedia('(max-width: 639px)');

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string | null): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function link(href: string, className: string, text: string, external = false): HTMLAnchorElement {
  const a = el('a', className, text);
  a.href = href;
  if (external) {
    a.target = '_blank';
    a.rel = 'noopener nofollow';
  }
  return a;
}

/** Cabecera ilustrada (SVG wagara + motivo de la categoría) cuando no hay foto. */
function banner(place: QuickPlace): HTMLElement {
  const wrap = el('div', 'h-full w-full');
  // placeBannerSvg escapa todo texto variable: seguro para innerHTML.
  wrap.innerHTML = placeBannerSvg({
    root: place.category.root,
    sub: place.category.slug,
    color: place.category.color,
    kanji: place.category.root_name_ja ?? place.category.name_ja,
    label: place.category.name,
    uid: `q-${place.slug}`,
  });
  return wrap;
}

/**
 * URL universal de Google Maps (abre la app en móvil). Busca "nombre + dirección/ciudad"
 * para que aparezca la ficha del local; sin dirección ni ciudad, usa las coordenadas.
 * Sólo es un enlace: no se consulta ni se guarda nada de Google.
 */
function googleMapsUrl(place: QuickPlace): string | null {
  const where = [place.address, place.city && !place.address?.includes(place.city) ? place.city : null].filter(Boolean);
  let query: string;
  if (where.length) query = [place.name, ...where].join(' ');
  else if (place.lat !== null && place.lng !== null) query = `${place.lat},${place.lng}`;
  else return null;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function header(place: QuickPlace): HTMLElement {
  const head = el('div', 'h-32 w-full shrink-0 overflow-hidden rounded-t-xl border-b border-sumi/10 bg-washi sm:h-36');
  if (!place.image_url) {
    head.append(banner(place));
    return head;
  }
  const img = el('img', 'h-full w-full object-cover');
  img.src = place.image_url;
  img.alt = place.image_alt ?? place.name;
  img.decoding = 'async';
  img.width = 640;
  img.height = 288;
  // Si la imagen falla, banner en su lugar (sin iconos rotos).
  img.addEventListener('error', () => head.replaceChildren(banner(place)), { once: true });
  head.append(img);
  return head;
}

function badges(place: QuickPlace): HTMLElement {
  const row = el('div', 'flex flex-wrap gap-1 text-[11px] font-medium');
  const cat = el('span', 'inline-flex items-center gap-1 rounded-sm border border-sumi/10 bg-shoji/70 px-2 py-0.5');
  const dot = el('span', 'inline-block size-2 rounded-full');
  dot.style.background = place.category.color;
  cat.append(dot, document.createTextNode(place.category.name));
  row.append(cat);
  if (place.featured_type === 'sponsored') row.append(el('span', 'rounded-full bg-kin/15 px-2 py-0.5 text-kin', 'Patrocinado'));
  else if (place.featured_type === 'editorial') row.append(el('span', 'rounded-full bg-kin/15 px-2 py-0.5 text-kin', 'Selección NipoMapa'));
  if (place.is_verified) row.append(el('span', 'rounded-full bg-matcha/15 px-2 py-0.5 text-matcha', '✓ Verificado'));
  if (place.operational_status !== 'open') {
    row.append(el('span', 'rounded-full bg-beni/10 px-2 py-0.5 text-beni', place.operational_status === 'temporarily_closed' ? 'Cerrado temporalmente' : 'Cerrado'));
  }
  return row;
}

function content(place: QuickPlace): HTMLElement[] {
  const body = el('div', 'space-y-2 p-4');
  body.append(badges(place));
  const title = el('h2', 'font-display text-xl leading-tight', place.name);
  title.id = 'quick-title';
  body.append(title);
  if (place.name_ja) {
    const ja = el('p', 'text-sm text-nezumi', place.name_ja);
    ja.lang = 'ja';
    body.append(ja);
  }
  if (place.address) body.append(el('p', 'text-sm', place.address));
  if (place.summary) body.append(el('p', 'text-sm text-nezumi line-clamp-3', place.summary));

  const social = el('div', 'flex flex-wrap gap-x-4 gap-y-1 text-sm');
  if (place.website) {
    let host = place.website;
    try {
      host = new URL(place.website).hostname.replace(/^www\./, '');
    } catch {
      /* URL rara: se muestra tal cual */
    }
    social.append(link(place.website, 'text-ai underline underline-offset-2', host, true));
  }
  if (place.instagram) social.append(link(place.instagram, 'text-ai underline underline-offset-2', 'Instagram', true));
  if (social.childElementCount) body.append(social);

  const actions = el('div', 'grid grid-cols-2 gap-2 pt-2');
  const maps = googleMapsUrl(place);
  if (maps) {
    const a = link(maps, 'nm-press flex items-center justify-center rounded-md border border-sumi/20 px-3 py-2 text-center text-sm hover:border-sumi/40 hover:bg-sumi/5', 'Cómo llegar ↗', true);
    a.rel = 'noopener noreferrer nofollow';
    a.setAttribute('aria-label', 'Cómo llegar en Google Maps (se abre en una pestaña nueva)');
    a.title = 'Abrir en Google Maps';
    actions.append(a);
  }
  const full = link(`/sitio/${encodeURIComponent(place.slug)}`, 'nm-press flex items-center justify-center rounded-md bg-sumi px-3 py-2 text-center text-sm text-shoji shadow-[inset_0_-2px_0_var(--color-shu)] hover:bg-sumi/85', 'Ver ficha completa');
  if (actions.childElementCount === 0) full.classList.add('col-span-2');
  actions.append(full);
  body.append(actions);
  return [header(place), body];
}

function skeleton(): HTMLElement[] {
  const head = el('div', 'h-32 w-full animate-pulse rounded-t-xl bg-sumi/10 sm:h-36');
  const body = el('div', 'space-y-2 p-4');
  body.append(el('div', 'h-4 w-24 animate-pulse rounded bg-sumi/10'), el('div', 'h-6 w-3/4 animate-pulse rounded bg-sumi/10'), el('div', 'h-4 w-full animate-pulse rounded bg-sumi/10'));
  return [head, body];
}

export function createQuickCard({ root, body, close, handle, onToggle, categoryOf, followers }: QuickCardElements) {
  let controller: AbortController | null = null;
  const cache = new Map<string, QuickPlace>();

  const syncSheetHeight = () => {
    const open = root.hasAttribute('data-open');
    const h = open && MOBILE.matches ? root.offsetHeight + 8 : 0;
    document.documentElement.style.setProperty('--sheet-h', `${h}px`);
  };
  new ResizeObserver(syncSheetHeight).observe(root);

  function show(): void {
    root.removeAttribute('inert');
    root.setAttribute('aria-hidden', 'false');
    root.setAttribute('data-open', '');
    syncSheetHeight();
  }

  function hide(): void {
    const wasOpen = root.hasAttribute('data-open');
    controller?.abort();
    root.removeAttribute('data-open');
    root.setAttribute('aria-hidden', 'true');
    root.setAttribute('inert', '');
    syncSheetHeight();
    // Que Carto-chan no se quede comentando un sitio que ya no está a la vista.
    if (wasOpen) {
      cartoForgetPlace();
      onToggle?.(null);
    }
  }

  /**
   * Abre la ficha. `present` sustituye la reacción normal de Carto-chan
   * (p. ej. «¡Sorpréndeme!» la presenta con la pose `pointing`).
   */
  async function open(
    slug: string,
    cityHint?: string,
    present?: (place: QuickPlace) => void,
    lngLatHint?: [number, number],
  ): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    const cached = cache.get(slug);
    body.replaceChildren(...(cached ? content(cached) : skeleton()));
    show();
    onToggle?.(slug);
    root.scrollTop = 0;
    // Carto-chan cambia «¡Sorpréndeme!» por «¿Qué más hay cerca?» para este sitio (y se pone
    // o se quita las orejas de gato según su subcategoría, si ya se conoce).
    cartoPlaceOpened(slug, cached?.category.slug ?? categoryOf?.(slug));
    let place = cached;
    if (!place) {
      try {
        const res = await fetch(`/api/sitio/${encodeURIComponent(slug)}.json`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        place = (await res.json()) as QuickPlace;
        // La ciudad del punto del mapa (municipio u OSM) completa la de la API si falta.
        if (!place.city && cityHint) place = { ...place, city: cityHint };
        // Coordenadas del punto del mapa: «Cómo llegar» nunca se queda sin destino.
        if ((place.lat === null || place.lng === null) && lngLatHint) place = { ...place, lng: lngLatHint[0], lat: lngLatHint[1] };
        cache.set(slug, place);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        cartoPlaceCategory(slug, null);
        body.replaceChildren(el('p', 'p-6 text-sm text-beni', 'No se pudo cargar este sitio. Inténtalo de nuevo.'));
        return;
      }
      body.replaceChildren(...content(place));
    }
    // Antes de la reacción: así su pose ya sale con (o sin) orejas.
    cartoPlaceCategory(slug, place.category.slug);
    if (present) present(place);
    else if (place.operational_status !== 'open') cartoSay('place:closed');
    else cartoReactToPlace(place.category.slug, place.category.root, place.name);
  }

  close.addEventListener('click', () => hide());
  // Móvil: deslizar la hoja hacia abajo cierra por el mismo camino que la X.
  enableSwipeDismiss({
    sheet: root,
    handle,
    followers,
    enabled: () => MOBILE.matches && root.hasAttribute('data-open'),
    dismiss: hide,
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root.hasAttribute('data-open')) hide();
  });

  return { open, close: hide };
}
