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
}

/** Distancia (px) a partir de la cual soltar cierra la hoja. */
const DISMISS_DISTANCE = 80;
/** Velocidad (px/ms) de un gesto rápido hacia abajo que también cierra. */
const DISMISS_VELOCITY = 0.5;
/** Movimiento mínimo (px) antes de decidir si es arrastre o scroll. */
const DECIDE_SLOP = 3;

export function enableSwipeDismiss({ sheet, handle, enabled, dismiss }: SwipeDismissOptions): void {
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

  const reset = (): void => {
    active = false;
    dragging = null;
    offset = 0;
    velocity = 0;
  };

  /** Quita los estilos del arrastre: la transición de la hoja la lleva a su sitio (o fuera). */
  const release = (): void => {
    sheet.style.transition = '';
    sheet.style.transform = '';
  };

  sheet.addEventListener(
    'touchstart',
    (e) => {
      if (e.touches.length !== 1 || !enabled()) {
        if (dragging) release();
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
        if (dragging) release();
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
        sheet.style.transition = 'none';
      }
      if (e.cancelable) e.preventDefault();
      offset = Math.max(0, dy);
      const dt = e.timeStamp - lastT;
      if (dt > 0) velocity = (t.clientY - lastY) / dt;
      lastY = t.clientY;
      lastT = e.timeStamp;
      sheet.style.transform = `translateY(${offset}px)`;
    },
    { passive: false },
  );

  const end = (cancelled: boolean): void => {
    if (!active) return;
    const wasDragging = dragging === true;
    const shouldDismiss = wasDragging && !cancelled && (offset > DISMISS_DISTANCE || (velocity > DISMISS_VELOCITY && offset > 16));
    reset();
    if (!wasDragging) return;
    // Al soltar se devuelve la transición: la hoja vuelve a su sitio o, al cerrar,
    // sigue bajando desde donde está (translateY del arrastre → translate-y de cerrada).
    release();
    if (shouldDismiss) dismiss();
  };
  sheet.addEventListener('touchend', () => end(false), { passive: true });
  sheet.addEventListener('touchcancel', () => end(true), { passive: true });
}
