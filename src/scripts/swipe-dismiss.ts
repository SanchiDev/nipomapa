/**
 * «Deslizar hacia abajo para cerrar» de la hoja inferior en móvil (estilo cajón).
 * Sólo cliente. El arrastre empieza únicamente desde el asa o, si el contenido
 * está desplazado arriba del todo, desde cualquier punto de la hoja tirando hacia
 * abajo; en el resto de casos el gesto es un scroll normal del contenido.
 * Los eventos no llegan al mapa: la hoja no está dentro de su contenedor.
 */

interface SwipeDismissOptions {
  /** La hoja (contenedor con scroll propio). */
  sheet: HTMLElement;
  /** Asa visible: desde ella se arrastra aunque el contenido no esté arriba. */
  handle?: HTMLElement | null | undefined;
  /** Sólo se arrastra mientras devuelva true (p. ej. móvil y hoja abierta). */
  enabled: () => boolean;
  /** Cierre: el mismo camino que la X. */
  dismiss: () => void;
  /**
   * Elementos flotantes anclados al borde de la hoja (Carto-chan, controles del mapa):
   * acompañan al dedo y vuelven o bajan con ella. Se piden al empezar cada arrastre.
   */
  followers?: (() => HTMLElement[]) | undefined;
}

/** Distancia (px) a partir de la cual soltar cierra la hoja. */
const DISMISS_DISTANCE = 80;
/** Velocidad (px/ms) de un gesto rápido hacia abajo que también cierra. */
const DISMISS_VELOCITY = 0.5;
/** Movimiento mínimo (px) antes de decidir si es arrastre o scroll. */
const DECIDE_SLOP = 3;
/** Vuelta a su sitio al soltar antes del umbral (hoja y acompañantes a la vez). */
const SNAP_BACK = 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)';
/**
 * Al cerrar, los acompañantes (anclados con `bottom: var(--sheet-h)`) bajan su `bottom`
 * hasta 0 a la vez que su translateY vuelve a 0, con la misma curva y duración que la
 * hoja: la posición visible (bottom − translateY) baja de forma continua, sin saltos.
 */
const FOLLOW_CLOSE = 'bottom 300ms cubic-bezier(0, 0, 0.2, 1), transform 300ms cubic-bezier(0, 0, 0.2, 1), opacity 200ms';
/** Tras la animación se quitan los estilos en línea (un poco más que la más larga). */
const CLEANUP_MS = 340;

export function enableSwipeDismiss({ sheet, handle, enabled, dismiss, followers }: SwipeDismissOptions): void {
  let startX = 0;
  let startY = 0;
  let fromHandle = false;
  /** null: aún sin decidir; true: arrastrando la hoja; false: es scroll, no se toca. */
  let dragging: boolean | null = null;
  let offset = 0;
  // Últimas muestras para la velocidad al soltar.
  let lastY = 0;
  let lastT = 0;
  let velocity = 0;
  let active = false;
  /** Acompañantes del arrastre en curso (o de la animación que se está terminando). */
  let moving: HTMLElement[] = [];
  /** Altura de la hoja al empezar: los acompañantes no bajan más que ella. */
  let sheetHeight = 0;
  let cleanupTimer = 0;

  const reset = (): void => {
    active = false;
    dragging = null;
    offset = 0;
    velocity = 0;
  };

  /** Pone la hoja y sus acompañantes a seguir el dedo (sin transición). */
  const grab = (): void => {
    clearTimeout(cleanupTimer);
    moving = followers?.() ?? [];
    sheetHeight = sheet.offsetHeight;
    for (const node of [sheet, ...moving]) node.style.transition = 'none';
  };

  const follow = (): void => {
    sheet.style.transform = `translateY(${offset}px)`;
    const shift = `translateY(${Math.min(offset, sheetHeight)}px)`;
    for (const node of moving) node.style.transform = shift;
  };

  /**
   * Suelta el arrastre. Sin cerrar: todo vuelve a la vez con SNAP_BACK. Al cerrar: la
   * hoja usa su propia transición (sigue bajando desde donde está hasta su translate-y de
   * cerrada) y los acompañantes FOLLOW_CLOSE. Al terminar no queda ningún estilo en línea.
   */
  const release = (closing: boolean): void => {
    const nodes = [sheet, ...moving];
    sheet.style.transition = closing ? '' : SNAP_BACK;
    for (const node of moving) node.style.transition = closing ? FOLLOW_CLOSE : SNAP_BACK;
    for (const node of nodes) node.style.transform = '';
    clearTimeout(cleanupTimer);
    cleanupTimer = window.setTimeout(() => {
      for (const node of nodes) node.style.transition = '';
      moving = [];
    }, CLEANUP_MS);
  };

  sheet.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || !enabled()) {
        if (dragging) release(false);
        reset();
        return;
      }
      const t = e.touches[0]!;
      startX = t.clientX;
      startY = lastY = t.clientY;
      lastT = e.timeStamp;
      fromHandle = !!handle && handle.contains(e.target as Node);
      active = true;
      dragging = null;
    },
    { passive: true },
  );

  // No pasivo: cuando se arrastra la hoja hay que impedir el scroll y el «tirar para recargar».
  sheet.addEventListener(
    'touchmove',
    (e) => {
      if (!active || dragging === false) return;
      if (e.touches.length !== 1) {
        if (dragging) release(false);
        reset();
        return;
      }
      const t = e.touches[0]!;
      const dy = t.clientY - startY;
      const dx = t.clientX - startX;
      if (dragging === null) {
        if (Math.abs(dy) + Math.abs(dx) < DECIDE_SLOP) return;
        // Hacia abajo, más vertical que horizontal y (asa o contenido arriba del todo).
        dragging = dy > 0 && Math.abs(dy) >= Math.abs(dx) && (fromHandle || sheet.scrollTop <= 0);
        if (!dragging) return;
        grab();
      }
      if (e.cancelable) e.preventDefault();
      offset = Math.max(0, dy);
      const dt = e.timeStamp - lastT;
      if (dt > 0) velocity = (t.clientY - lastY) / dt;
      lastY = t.clientY;
      lastT = e.timeStamp;
      follow();
    },
    { passive: false },
  );

  const end = (cancelled: boolean): void => {
    if (!active) return;
    const wasDragging = dragging === true;
    const shouldDismiss = wasDragging && !cancelled && (offset > DISMISS_DISTANCE || (velocity > DISMISS_VELOCITY && offset > 16));
    reset();
    if (!wasDragging) return;
    release(shouldDismiss);
    if (shouldDismiss) dismiss();
  };
  sheet.addEventListener('touchend', () => end(false), { passive: true });
  sheet.addEventListener('touchcancel', () => end(true), { passive: true });
}
