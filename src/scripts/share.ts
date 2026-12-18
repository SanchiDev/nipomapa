/**
 * Compartir un enlace: en móvil, la hoja de compartir del sistema (WhatsApp, Telegram…);
 * en escritorio (o si falla), copiarlo al portapapeles. Lo usan la ficha rápida del mapa
 * y la ficha completa /sitio/<slug>. Sólo cliente.
 */

/** Móvil o tableta táctil: allí se usa la hoja de compartir del sistema (Web Share API). */
const TOUCH = window.matchMedia('(pointer: coarse)');

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Sin permiso o contexto no seguro: el método clásico con un campo oculto.
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/**
 * 'shared': lo compartió con la hoja del sistema · 'cancelled': la cerró sin elegir nada ·
 * 'copied' / 'failed': no había hoja (escritorio) y se intentó copiar el enlace.
 */
export type ShareResult = 'shared' | 'cancelled' | 'copied' | 'failed';

export async function shareLink(data: { url: string; title: string; text: string }): Promise<ShareResult> {
  if (TOUCH.matches && typeof navigator.share === 'function') {
    try {
      await navigator.share(data);
      return 'shared';
    } catch (err) {
      // Cancelado por el usuario: nada más. Cualquier otro fallo: se copia el enlace.
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled';
    }
  }
  return (await copyText(data.url)) ? 'copied' : 'failed';
}
