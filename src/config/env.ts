const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL ?? '').trim();
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? '').trim();

export const env = {
  supabaseUrl,
  supabaseAnonKey,
  /** Sin credenciales, la app funciona en "Modo local" (localStorage), claramente señalizado. */
  isSupabaseConfigured: supabaseUrl.length > 0 && supabaseAnonKey.length > 0,
  appVersion: '0.2.0',
} as const;
