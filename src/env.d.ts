/// <reference types="astro/client" />

declare namespace App {
  interface Locals {
    /** Sólo en /admin: cliente Supabase con la sesión del editor (RLS aplica su rol). */
    db?: import('@supabase/supabase-js').SupabaseClient;
    user?: { id: string; email: string | null; role: 'editor' | 'admin' };
  }
}
