/**
 * «Guardados»: sitios que la persona marca para ir otro día. Viven sólo en este navegador
 * (localStorage), sin cuenta ni nada en el servidor. Sólo cliente.
 *
 * Cada cambio emite 'nipomapa:guardados' en document (y otras pestañas lo ven por el evento
 * 'storage'), así el botón de la ficha, la píldora del mapa y /guardados van a la par.
 */

const KEY = 'nipomapa-guardados';
const EVENT = 'nipomapa:guardados';
/** Tope de seguridad: localStorage es pequeño y una lista así ya no se usa como lista. */
const MAX = 300;

export interface SavedPlace {
  slug: string;
  name: string;
  /** Subcategoría legible («Ramen»), para la lista de /guardados. */
  category?: string | undefined;
  city?: string | undefined;
  /** ms desde 1970, para ordenar (lo último guardado, primero). */
  at: number;
}

function read(): SavedPlace[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list.filter((p): p is SavedPlace => typeof p === 'object' && p !== null && typeof (p as SavedPlace).slug === 'string' && typeof (p as SavedPlace).name === 'string');
  } catch {
    return []; // navegación privada antigua, JSON roto…
  }
}

function write(list: SavedPlace[]): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    return false;
  }
  document.dispatchEvent(new CustomEvent(EVENT));
  return true;
}

export function savedPlaces(): SavedPlace[] {
  return read().sort((a, b) => b.at - a.at);
}

export function isSaved(slug: string): boolean {
  return read().some((p) => p.slug === slug);
}

/** Guarda o quita; devuelve si queda guardado. */
export function toggleSaved(place: Omit<SavedPlace, 'at'>): boolean {
  const list = read();
  const i = list.findIndex((p) => p.slug === place.slug);
  if (i >= 0) {
    list.splice(i, 1);
    write(list);
    return false;
  }
  return write([{ ...place, at: Date.now() }, ...list]);
}

export function removeSaved(slug: string): void {
  write(read().filter((p) => p.slug !== slug));
}

/** Avisa de cualquier cambio (esta pestaña u otra). Devuelve la función para dejar de escuchar. */
export function onSavedChange(listener: () => void): () => void {
  const storage = (e: StorageEvent): void => {
    if (e.key === KEY || e.key === null) listener();
  };
  document.addEventListener(EVENT, listener);
  window.addEventListener('storage', storage);
  return () => {
    document.removeEventListener(EVENT, listener);
    window.removeEventListener('storage', storage);
  };
}

/** Icono de marcador (relleno si está guardado). Fijo, sin texto variable: seguro para innerHTML. */
export function bookmarkIcon(filled: boolean): string {
  return `<svg class="size-4 shrink-0" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.5 3.5h11a1 1 0 0 1 1 1v16l-6.5-4.2-6.5 4.2v-16a1 1 0 0 1 1-1z"/></svg>`;
}

/**
 * Prepara un botón «Guardar / Guardado» (ficha rápida y /sitio). El botón lleva un
 * <span data-saved-label> para el texto; aria-pressed dice si está guardado.
 */
export function bindSaveButton(button: HTMLButtonElement, place: Omit<SavedPlace, 'at'>): () => void {
  const paint = (): void => {
    const on = isSaved(place.slug);
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Quitar de tus guardados' : 'Guardar para ir otro día (sólo en este navegador)';
    const icon = button.querySelector('[data-saved-icon]');
    if (icon) icon.innerHTML = bookmarkIcon(on);
    const label = button.querySelector('[data-saved-label]');
    if (label) label.textContent = on ? 'Guardado' : 'Guardar';
  };
  button.addEventListener('click', () => {
    toggleSaved(place);
    paint();
  });
  paint();
  // La ficha rápida se rehace en cada apertura: el botón viejo deja de escuchar solo.
  const stop = onSavedChange(() => (button.isConnected ? paint() : stop()));
  return stop;
}
