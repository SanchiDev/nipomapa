import { TURNSTILE_SECRET_KEY } from 'astro:env/server';

interface SiteverifyResponse {
  success: boolean;
  hostname?: string;
  'error-codes'?: string[];
}

/** En local no se exige el dominio: las claves de prueba de Turnstile responden con otro. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Comprueba que el token se resolvió en nuestro propio dominio. Sin esto, un token
 * válido conseguido en otra web con la misma clave de sitio también pasaría.
 */
export function turnstileHostnameOk(reported: string | undefined, expected: string): boolean {
  if (LOCAL_HOSTS.has(expected)) return true;
  return typeof reported === 'string' && reported.toLowerCase() === expected.toLowerCase();
}

/**
 * Verifica el token de Cloudflare Turnstile en el servidor, incluido el dominio en
 * el que se resolvió. Si Cloudflare no responde, se rechaza (falla cerrado).
 */
export async function verifyTurnstile(token: string, ip: string | null, expectedHostname: string): Promise<boolean> {
  if (!token) return false;
  const body = new FormData();
  body.append('secret', TURNSTILE_SECRET_KEY);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    if (!res.ok) return false;
    const data = (await res.json()) as SiteverifyResponse;
    return data.success === true && turnstileHostnameOk(data.hostname, expectedHostname);
  } catch (err) {
    console.error('turnstile.siteverify', err);
    return false;
  }
}

/** SHA-256 (Web Crypto, compatible con Workers) de la IP + sal, para rate limiting sin guardar la IP. */
export async function hashIp(ip: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
