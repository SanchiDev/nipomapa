import { TURNSTILE_SECRET_KEY } from 'astro:env/server';

interface SiteverifyResponse {
  success: boolean;
  'error-codes'?: string[];
}

/** Verifica el token de Cloudflare Turnstile en el servidor. */
export async function verifyTurnstile(token: string, ip: string | null): Promise<boolean> {
  if (!token) return false;
  const body = new FormData();
  body.append('secret', TURNSTILE_SECRET_KEY);
  body.append('response', token);
  if (ip) body.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
  if (!res.ok) return false;
  const data = (await res.json()) as SiteverifyResponse;
  return data.success;
}

/** SHA-256 (Web Crypto, compatible con Workers) de la IP + sal, para rate limiting sin guardar la IP. */
export async function hashIp(ip: string, salt: string): Promise<string> {
  const bytes = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
