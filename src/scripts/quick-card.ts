/**
 * Ficha rápida del mapa: panel lateral en escritorio y hoja inferior en móvil.
 * Sólo cliente. Construye el DOM con textContent (nunca innerHTML con datos).
 */
import type { QuickPlace } from '../lib/types';
import { cartoReactToPlace, cartoSay } from '../lib/carto-chan';

interface QuickCardElements {
  root: HTMLElement;
  body: HTMLElement;
  close: HTMLButtonElement;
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

/** Banner ilustrado por categoría: degradado del color + kanji de la categoría raíz + patrón seigaiha. */
function banner(place: QuickPlace): HTMLElement {
  const wrap = el('div', 'relative h-full w-full overflow-hidden');
  wrap.style.background = `linear-gradient(135deg, ${place.category.color} 0%, color-mix(in oklab, ${place.category.color} 55%, #1c1c1c) 100%)`;
  const pattern = el('div', 'absolute inset-0 opacity-20');
  pattern.style.backgroundImage =
    "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='20' viewBox='0 0 40 20'%3E%3Cg fill='none' stroke='%23fff' stroke-width='1'%3E%3Cpath d='M0 20a20 20 0 0 1 40 0M10 20a10 10 0 0 1 20 0M-20 20a20 20 0 0 1 40 0M20 20a20 20 0 0 1 40 0'/%3E%3C/g%3E%3C/svg%3E\")";
  wrap.append(pattern);
  const glyph = place.category.root_name_ja ?? place.category.name_ja;
  if (glyph) {
    const kanji = el('span', 'absolute right-4 bottom-1 font-serif text-6xl leading-none text-white/35 select-none', glyph);
    kanji.setAttribute('aria-hidden', 'true');
    kanji.lang = 'ja';
    wrap.append(kanji);
  }
  const label = el('span', 'absolute bottom-3 left-4 text-xs font-medium tracking-[0.2em] text-white/90 uppercase', place.category.name);
  wrap.append(label);
  return wrap;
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
  body.append(el('h2', 'font-serif text-xl leading-tight', place.name));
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
  if (place.lat !== null && place.lng !== null) {
    actions.append(
      link(
        `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}`,
        'rounded-md border border-sumi/20 px-3 py-2 text-center text-sm hover:border-sumi/40 hover:bg-sumi/5',
        'Cómo llegar',
        true,
      ),
    );
  }
  const full = link(`/sitio/${encodeURIComponent(place.slug)}`, 'rounded-md bg-sumi px-3 py-2 text-center text-sm text-shoji shadow-[inset_0_-2px_0_var(--color-shu)] hover:bg-sumi/85', 'Ver ficha completa');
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

export function createQuickCard({ root, body, close }: QuickCardElements) {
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
    controller?.abort();
    root.removeAttribute('data-open');
    root.setAttribute('aria-hidden', 'true');
    root.setAttribute('inert', '');
    syncSheetHeight();
  }

  async function open(slug: string): Promise<void> {
    controller?.abort();
    controller = new AbortController();
    const cached = cache.get(slug);
    body.replaceChildren(...(cached ? content(cached) : skeleton()));
    show();
    root.scrollTop = 0;
    let place = cached;
    if (!place) {
      try {
        const res = await fetch(`/api/sitio/${encodeURIComponent(slug)}.json`, { signal: controller.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        place = (await res.json()) as QuickPlace;
        cache.set(slug, place);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        body.replaceChildren(el('p', 'p-6 text-sm text-beni', 'No se pudo cargar este sitio. Inténtalo de nuevo.'));
        return;
      }
      body.replaceChildren(...content(place));
    }
    if (place.operational_status !== 'open') cartoSay('place:closed');
    else cartoReactToPlace(place.category.slug, place.category.root);
  }

  close.addEventListener('click', hide);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && root.hasAttribute('data-open')) hide();
  });

  return { open, close: hide };
}
