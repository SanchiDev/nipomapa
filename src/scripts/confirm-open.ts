/**
 * «Estuve aquí y sigue abierto» (ficha /sitio): confirmación de un toque, sin cuenta.
 * Al pulsar se carga Turnstile (sólo entonces: no pesa en cada ficha), casi siempre sin
 * pedir nada a la persona, y se envía a /api/sugerencias por fetch, sin salir de la página.
 * Recordamos en este navegador qué sitios ha confirmado ya, para no pedírselo otra vez
 * durante un mes. Sólo cliente.
 */

interface Turnstile {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
}
declare global {
  interface Window {
    turnstile?: Turnstile;
  }
}

const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
const DONE_KEY = 'nipomapa-confirmados';
const REMEMBER_MS = 30 * 86_400_000;

let loading: Promise<Turnstile> | null = null;
function loadTurnstile(): Promise<Turnstile> {
  loading ??= new Promise<Turnstile>((resolve, reject) => {
    if (window.turnstile) return resolve(window.turnstile);
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.addEventListener('load', () => (window.turnstile ? resolve(window.turnstile) : reject(new Error('turnstile'))));
    script.addEventListener('error', () => {
      loading = null;
      reject(new Error('turnstile'));
    });
    document.head.append(script);
  });
  return loading;
}

function confirmedAt(placeId: string): number | null {
  try {
    const map = JSON.parse(localStorage.getItem(DONE_KEY) ?? '{}') as Record<string, number>;
    const at = map[placeId];
    return typeof at === 'number' && Date.now() - at < REMEMBER_MS ? at : null;
  } catch {
    return null;
  }
}

function remember(placeId: string): void {
  try {
    const map = JSON.parse(localStorage.getItem(DONE_KEY) ?? '{}') as Record<string, number>;
    // Fuera lo caducado, para que no crezca sin fin.
    for (const [k, at] of Object.entries(map)) if (Date.now() - at >= REMEMBER_MS) delete map[k];
    map[placeId] = Date.now();
    localStorage.setItem(DONE_KEY, JSON.stringify(map));
  } catch {
    /* sin localStorage: no pasa nada, sólo no se recuerda */
  }
}

const MESSAGES: Record<string, string> = {
  ok: '¡Arigatō! Lo apuntamos: nos ayuda a mantener la ficha al día.',
  limite: 'Has enviado varias seguidas. Prueba de nuevo dentro de una hora.',
  saturado: 'Ahora mismo recibimos demasiados avisos. Prueba mañana, por favor.',
  error: 'No se ha podido enviar. Inténtalo de nuevo en un momento.',
};

export function confirmOpen(button: HTMLButtonElement): void {
  const section = button.closest('section');
  const widget = section?.querySelector<HTMLElement>('[data-confirm-widget]');
  const status = section?.querySelector<HTMLElement>('[data-confirm-status]');
  const placeId = button.dataset['placeId'] ?? '';
  const sitekey = button.dataset['sitekey'] ?? '';
  if (!widget || !status || !placeId) return;

  const done = (text: string, ok: boolean): void => {
    status.textContent = text;
    status.className = `mt-2 text-sm ${ok ? 'text-matcha' : 'text-beni'}`;
  };
  const already = confirmedAt(placeId);
  if (already) {
    button.disabled = true;
    done(`Ya nos lo confirmaste el ${new Date(already).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}. ¡Gracias!`, true);
    return;
  }

  let widgetId: string | null = null;
  async function send(token: string): Promise<void> {
    const form = new FormData();
    form.set('kind', 'edit_place');
    form.set('place_id', placeId);
    form.set('confirm_open', '1');
    form.set('cf-turnstile-response', token);
    let estado = 'error';
    try {
      const res = await fetch('/api/sugerencias', { method: 'POST', body: form, headers: { Accept: 'application/json' } });
      estado = ((await res.json()) as { estado?: string }).estado ?? 'error';
    } catch {
      estado = 'error';
    }
    if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    widgetId = null;
    widget!.replaceChildren();
    if (estado === 'ok') {
      remember(placeId);
      done(MESSAGES['ok']!, true);
    } else {
      button.disabled = false;
      done(MESSAGES[estado] ?? MESSAGES['error']!, false);
    }
  }

  button.addEventListener('click', async () => {
    button.disabled = true;
    done('', true);
    status.textContent = 'Comprobando que no eres un robot…';
    status.className = 'mt-2 text-sm text-nezumi';
    try {
      const turnstile = await loadTurnstile();
      widget.replaceChildren();
      widgetId = turnstile.render(widget, {
        sitekey,
        language: 'es',
        // Sólo se ve si Cloudflare necesita que la persona marque la casilla.
        appearance: 'interaction-only',
        callback: (token: string) => void send(token),
        'error-callback': () => {
          button.disabled = false;
          done(MESSAGES['error']!, false);
        },
      });
    } catch {
      button.disabled = false;
      done('No se ha podido cargar la comprobación anti-spam. Revisa la conexión e inténtalo de nuevo.', false);
    }
  });
}
