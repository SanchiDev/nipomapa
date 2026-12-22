/**
 * Ficha rápida del mapa: panel lateral en escritorio y hoja inferior en móvil.
 * Sólo cliente. Construye el DOM con textContent; la única excepción es la
 * cabecera SVG de place-banner, que escapa todo texto variable.
 */
import type { QuickPlace } from '../lib/types';
import { cartoForgetPlace, cartoPlaceCategory, cartoPlaceOpened, cartoReactToPlace, cartoSaved, cartoSay } from '../lib/carto-chan';
import { placeBannerSvg } from '../lib/place-banner';
import { googleDirectionsUrl } from '../lib/maps';
import { enableSwipeDismiss } from './swipe-dismiss';
import { shareLink } from './share';
import { bindSaveButton, isSaved, savedPlaces } from './saved';
import { formatOpeningHours, openStatus } from '../lib/opening-hours';
import { madridTime } from '../lib/carto-facts';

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

/** Botón secundario de la ficha (borde fino sobre el papel). */
const SECONDARY =
  'nm-press flex items-center justify-center gap-1.5 rounded-md border border-sumi/20 py-2 text-center text-sm hover:border-sumi/40 hover:bg-sumi/5';

/** Iconos lineales fijos (sin texto variable): seguros para innerHTML. */
const SHARE_ICON =
  '<svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5v7A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H16"/></svg>';
const CHECK_ICON =
  '<svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';

/**
 * Pide (sin descargarla: HEAD) la tarjeta Open Graph del sitio, una vez por visita, para
 * que el servidor la genere y la guarde antes de que WhatsApp, Telegram o X la busquen.
 */
const warmedOg = new Set<string>();
function warmOgCard(slug: string): void {
  if (warmedOg.has(slug)) return;
  warmedOg.add(slug);
  void fetch(`/og/sitio/${encodeURIComponent(slug)}.png`, { method: 'HEAD', redirect: 'manual' }).catch(() => undefined);
}

/** Móvil o tableta táctil: allí el teléfono es un botón «Llamar». */
const TOUCH = window.matchMedia('(pointer: coarse)');

const PHONE_ICON =
  '<svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>';

/**
 * Horario de la ficha rápida: «● Abierto ahora · cierra a las 16:00» y, debajo, los tramos
 * de hoy. Con un horario que no se entiende del todo, sus filas tal cual (como en /sitio).
 * Siempre «según su horario»: los festivos y los cambios de última hora no constan.
 */
function hoursRow(place: QuickPlace): HTMLElement | null {
  if (!place.opening_hours || place.operational_status === 'permanently_closed') return null;
  const box = el('div', 'text-sm');
  const status = place.operational_status === 'open' ? openStatus(place.opening_hours, madridTime()) : null;
  if (status) {
    const line = el('p', 'flex items-center gap-1.5 font-medium');
    const dot = el('span', `inline-block size-2 shrink-0 rounded-full ${status.open ? 'bg-matcha' : 'bg-beni'}`);
    dot.setAttribute('aria-hidden', 'true');
    line.append(dot, el('span', status.open ? 'text-matcha' : 'text-beni', status.label));
    box.append(line);
    const detail = [status.today ? `Hoy: ${status.today}` : null, 'según su horario'].filter(Boolean).join(' · ');
    box.append(el('p', 'pl-3.5 text-xs text-nezumi', detail));
    return box;
  }
  const lines = formatOpeningHours(place.opening_hours);
  const label = el('p', 'text-xs font-medium text-nezumi', 'Horario');
  box.append(label);
  if (lines) {
    const list = el('ul', 'tabular-nums');
    for (const h of lines.slice(0, 3)) list.append(el('li', '', `${h.days}: ${h.hours}`));
    if (lines.length > 3) list.append(el('li', 'text-nezumi', 'Más en la ficha completa'));
    box.append(list);
  } else {
    box.append(el('p', 'break-words', place.opening_hours));
  }
  return box;
}

/** «Guardar» junto al nombre: pequeño, con icono de marcador y texto. */
function saveButton(place: QuickPlace): HTMLButtonElement {
  const button = el('button', 'nm-press mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-sumi/15 px-2.5 py-1 text-xs font-medium text-sumi/80 hover:border-sumi/35 aria-pressed:border-shu/40 aria-pressed:text-shu');
  button.type = 'button';
  button.append(el('span', ''), el('span', ''));
  button.firstElementChild?.setAttribute('data-saved-icon', '');
  button.lastElementChild?.setAttribute('data-saved-label', '');
  bindSaveButton(button, { slug: place.slug, name: place.name, category: place.category.name, city: place.city ?? undefined });
  // Después del de bindSaveButton (ya guardado o quitado): Carto-chan lo celebra al guardar.
  button.addEventListener('click', () => {
    if (isSaved(place.slug)) cartoSaved(savedPlaces().length);
  });
  return button;
}

/** Sin horario: invitación discreta a aportarlo (/sugerir con el campo «Horario» delante). */
function missingHours(place: QuickPlace): HTMLElement {
  const line = el('p', 'text-xs text-nezumi', '¿Sabes su horario? ');
  line.append(link(`/sugerir?sitio=${encodeURIComponent(place.slug)}&tipo=edit_place&falta=horario`, 'underline underline-offset-2 hover:text-sumi', 'Añádelo'));
  return line;
}

/** Enlace directo al sitio en el mapa: /?sitio=<slug> (abre esta misma ficha). */
function placeShareUrl(slug: string): string {
  return new URL(`/?sitio=${encodeURIComponent(slug)}`, location.origin).toString();
}

/**
 * «Compartir»: en móvil abre la hoja de compartir del sistema (WhatsApp, Telegram…);
 * en escritorio copia el enlace y lo confirma en el propio botón («Enlace copiado»).
 * También prepara la tarjeta Open Graph del sitio (warmOgCard) por si aún no existía.
 */
function shareButton(place: QuickPlace): HTMLButtonElement {
  const button = el('button', `${SECONDARY} px-2`);
  button.type = 'button';
  button.title = 'Compartir enlace a este sitio';
  // Aviso para lectores de pantalla (el cambio de texto del botón no siempre se anuncia).
  const status = el('span', 'sr-only');
  status.setAttribute('role', 'status');
  const paint = (icon: string, label: string): void => {
    button.innerHTML = icon;
    button.append(el('span', '', label), status);
  };
  paint(SHARE_ICON, 'Compartir');
  let timer: ReturnType<typeof setTimeout> | undefined;

  button.addEventListener('click', async () => {
    const url = placeShareUrl(place.slug);
    warmOgCard(place.slug);
    const result = await shareLink({
      title: `${place.name} · NipoMapa`,
      text: place.city ? `${place.name} (${place.city}) en NipoMapa` : `${place.name} en NipoMapa`,
      url,
    });
    if (result === 'shared' || result === 'cancelled') return;
    const ok = result === 'copied';
    clearTimeout(timer);
    paint(ok ? CHECK_ICON : SHARE_ICON, ok ? 'Enlace copiado' : 'No se pudo copiar');
    button.classList.toggle('text-matcha', ok);
    status.textContent = ok ? 'Enlace copiado al portapapeles' : 'No se pudo copiar el enlace';
    timer = setTimeout(() => {
      button.classList.remove('text-matcha');
      status.textContent = '';
      paint(SHARE_ICON, 'Compartir');
    }, 2000);
  });
  return button;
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
 * Alto de la cabecera. En móvil la hoja ocupa todo el ancho, así que un alto fijo
 * recortaba arriba y abajo (el nombre de la categoría quedaba cortado en
 * pantallas anchas): el alto sigue al ancho con la proporción de la franja
 * segura del banner (640×224 del lienzo 640×288), con tope para no tapar mapa.
 * En escritorio el panel mide siempre 20rem: alto fijo.
 */
const HEAD_SIZE = 'aspect-[640/224] max-h-44 w-full sm:aspect-auto sm:h-36 sm:max-h-none';

function header(place: QuickPlace): HTMLElement {
  const head = el('div', `${HEAD_SIZE} shrink-0 overflow-hidden rounded-t-xl border-b border-sumi/10 bg-washi`);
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
  // Nombre y, a su derecha, «Guardar» (lista de /guardados, sólo en este navegador).
  const titleRow = el('div', 'flex items-start justify-between gap-3');
  const title = el('h2', 'font-display text-xl leading-tight', place.name);
  title.id = 'quick-title';
  titleRow.append(title, saveButton(place));
  body.append(titleRow);
  if (place.name_ja) {
    const ja = el('p', 'text-sm text-nezumi', place.name_ja);
    ja.lang = 'ja';
    body.append(ja);
  }
  if (place.address) body.append(el('p', 'text-sm', place.address));
  const hours = hoursRow(place);
  if (hours) body.append(hours);
  else if (place.operational_status !== 'permanently_closed') body.append(missingHours(place));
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
  // En escritorio el teléfono va como texto (se marca a mano); en móvil, botón «Llamar» abajo.
  const phone = place.phone ?? null;
  const tel = phone ? `tel:${phone.replace(/[^\d+]/g, '')}` : null;
  const callButton = Boolean(tel) && TOUCH.matches && place.operational_status !== 'permanently_closed';
  if (phone && tel && !callButton) social.append(link(tel, 'text-ai underline underline-offset-2 tabular-nums', phone));
  if (social.childElementCount) body.append(social);

  // Acciones: «Llamar» (móvil), «Cómo llegar» y «Compartir» (secundarias) arriba; «Ver ficha completa» debajo, a todo el ancho.
  const actions = el('div', `grid gap-2 pt-2 ${callButton ? 'grid-cols-3' : 'grid-cols-2'}`);
  if (callButton && tel) {
    const call = link(tel, `${SECONDARY} px-2`, '');
    call.innerHTML = PHONE_ICON;
    call.append(el('span', '', 'Llamar'));
    call.setAttribute('aria-label', `Llamar al ${phone}`);
    actions.append(call);
  }
  const maps = googleDirectionsUrl(place);
  if (maps) {
    // Con «Llamar» hay tres botones: sin la flecha para que quepa en una línea (360 px).
    const a = link(maps, `${SECONDARY} ${callButton ? 'px-1 whitespace-nowrap' : 'px-3'}`, callButton ? 'Cómo llegar' : 'Cómo llegar ↗', true);
    a.rel = 'noopener noreferrer nofollow';
    a.setAttribute('aria-label', 'Cómo llegar en Google Maps (se abre en una pestaña nueva)');
    a.title = 'Abrir en Google Maps';
    actions.append(a);
  }
  const share = shareButton(place);
  if (!maps) share.classList.add('col-span-2');
  else if (callButton) share.classList.replace('px-2', 'px-1');
  actions.append(share);
  const full = link(`/sitio/${encodeURIComponent(place.slug)}`, 'nm-press col-span-full flex items-center justify-center rounded-md bg-sumi px-3 py-2 text-center text-sm text-shoji shadow-[inset_0_-2px_0_var(--color-shu)] hover:bg-sumi/85', 'Ver ficha completa');
  actions.append(full);
  body.append(actions);
  // Pie discreto: abre /sugerir con este sitio ya elegido (cierre o corrección) → cola de /admin/sugerencias.
  const report = el('p', 'pt-1 text-center text-xs text-nezumi', '¿Cerrado o datos incorrectos? ');
  const reportLink = link(`/sugerir?sitio=${encodeURIComponent(place.slug)}&tipo=edit_place`, 'underline underline-offset-2 hover:text-sumi', 'Avisar');
  reportLink.rel = 'nofollow';
  report.append(reportLink);
  body.append(report);
  return [header(place), body];
}

function skeleton(): HTMLElement[] {
  const head = el('div', `${HEAD_SIZE} animate-pulse rounded-t-xl bg-sumi/10`);
  const body = el('div', 'space-y-2 p-4');
  body.append(el('div', 'h-4 w-24 animate-pulse rounded bg-sumi/10'), el('div', 'h-6 w-3/4 animate-pulse rounded bg-sumi/10'), el('div', 'h-4 w-full animate-pulse rounded bg-sumi/10'));
  return [head, body];
}

export function createQuickCard({ root, body, close, handle, onToggle, categoryOf, followers }: QuickCardElements) {
  let controller: AbortController | null = null;
  const cache = new Map<string, QuickPlace>();
  /** Sitio mostrado ahora en la ficha (null con la ficha cerrada). */
  let openSlug: string | null = null;
  /** La última carga de openSlug falló: volver a pulsarlo debe reintentar. */
  let loadFailed = false;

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
    openSlug = null;
    loadFailed = false;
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
    // Mismo sitio ya abierto (otro clic en su pin, en el buscador o en «¿Qué más hay cerca?»):
    // la ficha ya lo muestra o lo está cargando. No se repinta ni se relanza la reacción de
    // Carto-chan; su mensaje sólo cambia al abrir un sitio distinto o tras cerrar la ficha.
    if (slug === openSlug && root.hasAttribute('data-open') && !loadFailed) return;
    openSlug = slug;
    loadFailed = false;
    // Si la ficha sigue abierta un momento, se prepara su tarjeta para compartir (?sitio=… ya está en la URL).
    setTimeout(() => {
      if (openSlug === slug) warmOgCard(slug);
    }, 1500);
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
        // no-cache: tampoco valen las copias que el navegador guardó antes (p. ej. sin la foto recién subida).
        const res = await fetch(`/api/sitio/${encodeURIComponent(slug)}.json`, { signal: controller.signal, cache: 'no-cache' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        place = (await res.json()) as QuickPlace;
        // La ciudad del punto del mapa (municipio u OSM) completa la de la API si falta.
        if (!place.city && cityHint) place = { ...place, city: cityHint };
        // Coordenadas del punto del mapa: «Cómo llegar» nunca se queda sin destino.
        if ((place.lat === null || place.lng === null) && lngLatHint) place = { ...place, lng: lngLatHint[0], lat: lngLatHint[1] };
        cache.set(slug, place);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        loadFailed = true;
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
    else cartoReactToPlace(place);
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
