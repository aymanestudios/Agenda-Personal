import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router';
import { useAuth } from './AuthProvider';
import { LogoMark } from '@/components/layout/Logo';

/** En modo Supabase exige sesión. En modo local deja pasar (no hay cuentas). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { mode, session, loading } = useAuth();
  const location = useLocation();

  if (mode === 'local') return <>{children}</>;
  if (loading) return <Splash />;
  if (!session) return <Navigate to="/auth" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}

export function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg" role="status" aria-label="Cargando Kairos">
      <div className="animate-pulse">
        <LogoMark size={56} />
      </div>
    </div>
  );
}
