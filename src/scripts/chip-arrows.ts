/**
 * Flechas ‹ › en los bordes de las barras de píldoras (#filters, #subfilters) cuando no
 * caben, como en Google Maps. Solo en tablet y escritorio (≥640 px): en móvil la barra
 * llega al borde de la pantalla y se desliza con el dedo.
 *
 * La barra termina antes de los controles de MapLibre (padding derecho de #topbar). Con
 * una flecha visible, la barra encoge por ese lado y la flecha ocupa el hueco: queda como
 * tope del carrusel y nada de la píldora cortada asoma por sus esquinas redondeadas (si la
 * flecha se pusiera encima de la barra, se verían). Sin mask-image ni clip-path para un
 * degradado: convertirían la barra en «backdrop root» y anularían el esmerilado de las píldoras.
 *
 * Las flechas son hermanas de la barra (en #filter-bar, posicionado) y no hijas: así no
 * se desplazan con ella. Solo ratón/táctil: aria-hidden y fuera del Tab (las píldoras ya
 * se desplazan solas al enfocarlas con el teclado).
 */

const DESKTOP = '(min-width: 640px)';
/** Fracción del ancho visible que avanza cada clic (deja ver la última píldora de antes). */
const STEP = 0.7;
/** pb-1 de la barra: hueco para la sombra, fuera de la fila de píldoras. */
const BAR_PAD_BOTTOM = 4;
/** Separación flecha–barra: la misma que entre píldoras (gap-2). */
const GAP = 8;

const ICON = {
  prev: '<path d="M15 6l-6 6 6 6"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
} as const;

function makeArrow(dir: 'prev' | 'next'): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `chip-arrow chip-arrow-${dir} nm-press`;
  b.tabIndex = -1;
  b.setAttribute('aria-hidden', 'true');
  b.dataset['noContext'] = '';
  b.hidden = true;
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[dir]}</svg>`;
  return b;
}

/** Añade las flechas a `bar`. El padre de la barra debe estar posicionado. */
export function addChipArrows(bar: HTMLElement): void {
  const host = bar.parentElement;
  if (!host) return;
  const wide = window.matchMedia(DESKTOP);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const prev = makeArrow('prev');
  const next = makeArrow('next');
  host.append(prev, next);

  let frame = 0;
  const update = (): void => {
    frame = 0;
    const visible = wide.matches && !bar.hidden && bar.offsetWidth > 0;
    // Desbordamiento sin contar el hueco que ya ceden las flechas (si no, nunca se irían).
    const ceded = (parseFloat(bar.style.marginLeft) || 0) + (parseFloat(bar.style.marginRight) || 0);
    const max = bar.scrollWidth - bar.clientWidth - ceded;
    const showPrev = visible && max > 1 && bar.scrollLeft > 1;
    const atEnd = bar.scrollLeft >= bar.scrollWidth - bar.clientWidth - 1;
    const showNext = visible && max > 1 && !atEnd;
    layout(showPrev, showNext);
    // Al aparecer la flecha izquierda la barra encoge y el final se aleja: seguir en él.
    if (showPrev && atEnd) bar.scrollLeft = bar.scrollWidth;
  };
  /** Muestra las flechas pedidas y encoge la barra por esos lados para cederles el hueco. */
  const layout = (showPrev: boolean, showNext: boolean): void => {
    prev.hidden = !showPrev;
    next.hidden = !showNext;
    // Cuadrado del alto de la fila de píldoras, centrado en ella.
    const size = Math.max(0, bar.offsetHeight - BAR_PAD_BOTTOM);
    const left = showPrev ? size + GAP : 0;
    const right = showNext ? size + GAP : 0;
    bar.style.marginLeft = left ? `${left}px` : '';
    bar.style.marginRight = right ? `${right}px` : '';
    bar.style.maxWidth = left || right ? `calc(100% - ${left + right}px)` : '';
    if (!showPrev && !showNext) return;
    for (const b of [prev, next]) {
      b.style.top = `${bar.offsetTop}px`;
      b.style.width = b.style.height = `${size}px`;
    }
    prev.style.left = `${bar.offsetLeft - left}px`;
    next.style.left = `${bar.offsetLeft + bar.offsetWidth + GAP}px`;
  };
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(update);
  };

  const scrollStep = (sign: 1 | -1): void => {
    // Primer paso hacia delante: la flecha izquierda va a aparecer y la barra a encoger. Se
    // coloca ya, antes de desplazar, para que el desplazamiento suave apunte al final real
    // (si no, se queda corto por el ancho de la flecha y hace falta otro clic).
    if (sign === 1 && prev.hidden) layout(true, true);
    bar.scrollBy({ left: sign * bar.clientWidth * STEP, behavior: reduced.matches ? 'auto' : 'smooth' });
  };
  prev.addEventListener('click', () => scrollStep(-1));
  next.addEventListener('click', () => scrollStep(1));

  bar.addEventListener('scroll', schedule, { passive: true });
  wide.addEventListener('change', schedule);
  // Tamaño de la barra y de la fila (aparece la de subcategorías, cambia el ancho de ventana).
  const sizes = new ResizeObserver(schedule);
  sizes.observe(bar);
  sizes.observe(host);
  // Píldoras que se muestran u ocultan (ramas sin sitios, Guardados) y la propia barra (hidden).
  new MutationObserver(schedule).observe(bar, { attributes: true, attributeFilter: ['hidden'], subtree: true, childList: true });
  // Las fuentes web cambian el ancho de las píldoras al cargar.
  void document.fonts?.ready.then(schedule);
  schedule();
}
