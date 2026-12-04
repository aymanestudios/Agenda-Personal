import type { SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';

let clientPromise: Promise<SupabaseClient> | null = null;

/**
 * Cliente de Supabase con la clave pública (anon). La seguridad real la imponen las políticas RLS.
 * Se carga bajo demanda: en Modo local nunca se descarga supabase-js (~50 KB gzip).
 */
export function getSupabase(): Promise<SupabaseClient> | null {
  if (!env.isSupabaseConfigured) return null;
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    }),
  );
  return clientPromise;
}
