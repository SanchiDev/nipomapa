import type { APIRoute } from 'astro';
import { IP_HASH_SALT } from 'astro:env/server';
import { serviceClient } from '../../lib/supabase';
import { hashIp, verifyTurnstile } from '../../lib/turnstile';
import type { SuggestionKind } from '../../lib/types';

export const prerender = false;

const MAX_PER_HOUR = 5;
const ALLOWED_KINDS: readonly SuggestionKind[] = ['new_place', 'edit_place', 'report_closed'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(form: FormData, key: string, max: number): string | null {
  const v = form.get(key);
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
}

/**
 * Sugerencias públicas sin cuenta: Turnstile + rate limit por hash de IP.
 * Inserta con service_role (anon no tiene permiso de escritura) en estado 'pending'.
 */
export const POST: APIRoute = async ({ request, redirect }) => {
  const back = (estado: string, extra = '') => redirect(`/sugerir?estado=${estado}${extra}`, 303);
  const form = await request.formData();

  if (str(form, 'company', 10)) return back('ok'); // bot: fingimos éxito

  const ip = request.headers.get('CF-Connecting-IP');
  const token = str(form, 'cf-turnstile-response', 4096) ?? '';
  if (!(await verifyTurnstile(token, ip))) return back('error');

  const kindRaw = str(form, 'kind', 30);
  const kind = ALLOWED_KINDS.find((k) => k === kindRaw);
  const placeIdRaw = str(form, 'place_id', 36);
  const placeId = placeIdRaw && UUID.test(placeIdRaw) ? placeIdRaw : null;
  if (!kind || (kind !== 'new_place' && !placeId)) return back('error');

  const name = str(form, 'name', 160);
  const address = str(form, 'address', 200);
  if (kind === 'new_place' && (!name || !address)) return back('error');

  const website = str(form, 'website', 300);
  const email = str(form, 'contact_email', 200);
  const message = str(form, 'message', 2000);
  const ipHash = ip ? await hashIp(ip, IP_HASH_SALT) : null;

  const db = serviceClient();
  if (ipHash) {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await db
      .from('suggestions')
      .select('id', { count: 'exact', head: true })
      .eq('ip_hash', ipHash)
      .gte('created_at', since);
    if ((count ?? 0) >= MAX_PER_HOUR) return back('limite');
  }

  const payload: Record<string, string> = {};
  if (name) payload['name'] = name;
  if (address) payload['address'] = address;
  if (website && /^https?:\/\//i.test(website)) payload['website'] = website;
  const category = str(form, 'category', 80);
  if (category) payload['category'] = category;

  const { error } = await db.from('suggestions').insert({
    kind,
    place_id: placeId,
    payload,
    message,
    contact_email: email && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null,
    ip_hash: ipHash,
  });
  if (error) {
    console.error('suggestions.insert', error);
    return back('error');
  }
  return back('ok');
};
