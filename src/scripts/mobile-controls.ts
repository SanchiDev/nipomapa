/**
 * Móvil: los controles de abajo a la derecha («Cerca de mí», Península/Canarias, (i))
 * suben con la ficha rápida (--sheet-h). En pantallas bajas esa columna acababa
 * encima de la barra superior y pisaba el botón sol/luna. Aquí se comprueba si cabe
 * entre la barra superior y la ficha (con 8 px de margen, como gap-2); si no cabe,
 * se aparta (html[data-ctrl-cramped], ver index.astro) hasta que vuelva a haber sitio.
 * Sólo cliente.
 */

const GAP = 8;

export function keepBottomControlsClear(topbar: HTMLElement, mapContainer: HTMLElement): void {
  const mobile = window.matchMedia('(max-width: 639px)');
  const html = document.documentElement;
  const stack = mapContainer.querySelector<HTMLElement>('.maplibregl-ctrl-bottom-right');
  if (!stack) return;

  let frame = 0;
  const update = (): void => {
    frame = 0;
    let cramped = false;
    if (mobile.matches) {
      const sheet = Number.parseFloat(getComputedStyle(html).getPropertyValue('--sheet-h')) || 0;
      const room = mapContainer.getBoundingClientRect().bottom - topbar.getBoundingClientRect().bottom - sheet - GAP;
      // scrollHeight: la altura real aunque la columna esté oculta.
      cramped = stack.scrollHeight > room;
    }
    html.toggleAttribute('data-ctrl-cramped', cramped);
  };
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(update);
  };

  // --sheet-h vive en el style de <html> (lo pone la ficha rápida al abrir, cerrar o cambiar de alto).
  new MutationObserver(schedule).observe(html, { attributes: true, attributeFilter: ['style'] });
  // La barra superior crece con las subcategorías; la columna, al desplegar la atribución.
  const sizes = new ResizeObserver(schedule);
  sizes.observe(topbar);
  sizes.observe(stack);
  sizes.observe(mapContainer);
  mobile.addEventListener('change', schedule);
  update();
}
