import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/data/supabaseClient';
import { AuthContext, type AuthContextValue } from './authContext';

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const supabaseMode = getSupabase() !== null;
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(supabaseMode);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const lastUserId = useRef<string | null>(null);

  useEffect(() => {
    const clientPromise = getSupabase();
    if (!clientPromise) return;
    let active = true;
    let unsubscribe: (() => void) | undefined;

    clientPromise
      .then(async (sb) => {
        const { data, error } = await sb.auth.getSession();
        if (!active) return;
        if (error) setConnectionError('No se pudo comprobar tu sesión. Revisa tu conexión.');
        setSession(data.session);
        lastUserId.current = data.session?.user.id ?? null;
        setLoading(false);
        const sub = sb.auth.onAuthStateChange((_event, next) => {
          setSession(next);
          // Al cambiar de usuario, nunca reutilizamos datos en caché de otra cuenta.
          const id = next?.user.id ?? null;
          if (id !== lastUserId.current) {
            lastUserId.current = id;
            qc.clear();
          }
        });
        unsubscribe = () => sub.data.subscription.unsubscribe();
      })
      .catch(() => {
        if (!active) return;
        setConnectionError('No se pudo cargar el módulo de conexión. Recarga la página.');
        setLoading(false);
      });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [qc]);

  const value = useMemo<AuthContextValue>(
    () => ({
      mode: supabaseMode ? 'supabase' : 'local',
      session,
      user: session?.user ?? null,
      loading,
      connectionError,
      signOut: async () => {
        const sb = await getSupabase();
        if (sb) await sb.auth.signOut();
        qc.clear();
      },
    }),
    [supabaseMode, session, loading, connectionError, qc],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
