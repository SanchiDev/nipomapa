/** Conexión a Supabase para los scripts de Node (nunca en el Worker: usa la service_role). */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export const SITE = 'https://nipomapa.es';

/** Lee SUPABASE_URL (o PUBLIC_SUPABASE_URL) y SUPABASE_SERVICE_ROLE_KEY; null si faltan. */
export function connect(): SupabaseClient | null {
  const url = process.env['SUPABASE_URL'] ?? process.env['PUBLIC_SUPABASE_URL'];
  const key = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  return url && key ? createClient(url, key, { auth: { persistSession: false } }) : null;
}

/** PostgREST corta en 1.000 filas por petición: se pagina. */
export async function pages<T>(query: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query(from, from + 999);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}
