import type { APIRoute } from 'astro';
import { IP_HASH_SALT } from 'astro:env/server';
import { serviceClient } from '../../lib/supabase';
import { hashIp, verifyTurnstile } from '../../lib/turnstile';
import type { SuggestionKind } from '../../lib/types';

export const prerender = false;

const MAX_PER_HOUR = 5;
/**
 * Tope global: si entran más sugerencias que esto en 24 h (sumando todas las IP),
 * se dejan de aceptar hasta que baje. Frena una oleada desde muchas IP distintas
 * sin tener que moderarla entera; con el tráfico normal no se alcanza.
 */
const MAX_PER_DAY_TOTAL = 100;
const ALLOWED_KINDS: readonly SuggestionKind[] = ['new_place', 'edit_place', 'report_closed'];
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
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
export const POST: APIRoute = async ({ request, redirect, url }) => {
  // Desde la ficha («Sigue abierto», por fetch) se responde en JSON; desde /sugerir, redirección.
  const wantsJson = (request.headers.get('Accept') ?? '').includes('application/json');
  const back = (estado: string, extra = ''): Response =>
    wantsJson
      ? new Response(JSON.stringify({ estado }), { status: estado === 'ok' ? 200 : 400, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, no-store' } })
      : redirect(`/sugerir?estado=${estado}${extra}`, 303);
  const form = await request.formData();

  if (str(form, 'company', 10)) return back('ok'); // bot: fingimos éxito

  const ip = request.headers.get('CF-Connecting-IP');
  const token = str(form, 'cf-turnstile-response', 4096) ?? '';
  if (!(await verifyTurnstile(token, ip, url.hostname))) return back('error');

  const kindRaw = str(form, 'kind', 30);
  const kind = ALLOWED_KINDS.find((k) => k === kindRaw);
  const placeIdRaw = str(form, 'place_id', 36);
  const placeId = placeIdRaw && UUID.test(placeIdRaw) ? placeIdRaw : null;
  if (!kind || (kind !== 'new_place' && !placeId)) return back('error');

  const name = str(form, 'name', 160);
  const address = str(form, 'address', 200);
  if (kind === 'new_place' && (!name || !address)) return back('error');

  const website = str(form, 'website', 300);
  // Corrección con campos concretos (avisos «¿Sabes su horario?» de la ficha).
  const hours = kind === 'edit_place' ? str(form, 'opening_hours', 300) : null;
  const phone = kind === 'edit_place' ? str(form, 'phone', 40) : null;
  // «Estuve aquí y sigue abierto»: un toque desde la ficha, sin más datos.
  const confirmOpen = kind === 'edit_place' && str(form, 'confirm_open', 5) === '1';
  const email = str(form, 'contact_email', 200);
  const message = str(form, 'message', 2000);
  const ipHash = ip ? await hashIp(ip, IP_HASH_SALT) : null;

  const db = serviceClient();

  // Categoría: slug de rama o de subcategoría activa (las mismas que el mapa).
  // Obligatoria al proponer un sitio nuevo; un slug que ya no exista se rechaza.
  const categoryRaw = str(form, 'category', 80);
  let category: string | null = null;
  if (categoryRaw) {
    if (!SLUG.test(categoryRaw)) return back('error');
    const { data } = await db
      .from('categories')
      .select('slug')
      .eq('slug', categoryRaw)
      .eq('is_active', true)
      .maybeSingle<{ slug: string }>();
    if (!data) return back('error');
    category = data.slug;
  }
  if (kind === 'new_place' && !category) return back('error');
  const { count: today, error: todayError } = await db
    .from('suggestions')
    .select('id', { count: 'exact', head: true })
    .gte('created_at', new Date(Date.now() - 86_400_000).toISOString());
  if (todayError || (today ?? 0) >= MAX_PER_DAY_TOTAL) {
    if (!todayError) console.warn('suggestions.daily-cap', today);
    return back('saturado');
  }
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
  // «www.ejemplo.es» sin https:// también vale (es como lo escribe casi todo el mundo).
  const site = website && !/^https?:\/\//i.test(website) && /^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(website) ? `https://${website}` : website;
  if (site && /^https?:\/\//i.test(site)) payload['website'] = site;
  if (category) payload['category'] = category;
  if (hours) payload['horario'] = hours;
  if (phone && /^[+\d][\d\s().-]{5,39}$/.test(phone)) payload['telefono'] = phone;
  if (confirmOpen) payload['confirmado'] = 'sigue-abierto';
  // Una corrección vacía (sin ningún dato ni explicación) no sirve de nada en /admin.
  if (kind === 'edit_place' && Object.keys(payload).length === 0 && !message) return back('error');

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
