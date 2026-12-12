/**
 * Tema claro/oscuro elegido a mano (botón sol/luna). Por defecto, siempre claro
 * (washi): no se mira prefers-color-scheme. La elección se guarda en localStorage
 * y la aplica antes del primer pintado el script inline de ThemeInit.astro.
 * SÓLO cliente (salvo las constantes).
 */
export type Theme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'nipomapa-theme';
/** Evento en document al cambiar de tema (detail: Theme). */
export const THEME_EVENT = 'nipomapa:theme';
/** Color de la barra del navegador (meta theme-color) en cada tema. */
export const THEME_COLOR: Record<Theme, string> = { light: '#f7f4ee', dark: '#14171c' };

export const currentTheme = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light');

/** Aplica el tema a <html>, a las metas y a los botones; lo guarda y lo anuncia. */
export function setTheme(theme: Theme): void {
  const root = document.documentElement;
  root.classList.toggle('dark', theme === 'dark');
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Sin almacenamiento (modo privado estricto): el tema dura lo que la página.
  }
  syncThemeToggles();
  document.dispatchEvent(new CustomEvent<Theme>(THEME_EVENT, { detail: theme }));
}

/** Estado pulsado y título de los botones sol/luna ([data-theme-toggle]). */
export function syncThemeToggles(): void {
  const dark = currentTheme() === 'dark';
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]')) {
    b.setAttribute('aria-pressed', String(dark));
    b.title = dark ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro';
  }
}

/** Conecta los botones sol/luna de la página (una vez por botón). */
export function initThemeToggles(): void {
  syncThemeToggles();
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]')) {
    // Idempotente: un segundo init no debe conectar el clic dos veces (se anularía).
    if (b.dataset['themeBound']) continue;
    b.dataset['themeBound'] = '1';
    b.addEventListener('click', () => setTheme(currentTheme() === 'dark' ? 'light' : 'dark'));
  }
}
