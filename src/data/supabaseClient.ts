import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';

/** Cliente de Supabase con la clave pública (anon). La seguridad real la imponen las políticas RLS. */
export const supabase: SupabaseClient | null = env.isSupabaseConfigured
  ? createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;
