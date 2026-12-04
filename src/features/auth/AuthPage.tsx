import { useState, type FormEvent } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import { motion } from 'motion/react';
import { z } from 'zod';
import { getSupabase } from '@/data/supabaseClient';
import { useAuth } from './authContext';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Field';
import { LogoMark } from '@/components/layout/Logo';
import { useApplyTheme } from '@/hooks/useTheme';
import { environmentTimeZone } from '@shared/time/zoned';

const schema = z.object({
  email: z.string().trim().email('Introduce un correo válido'),
  password: z.string().min(8, 'La contraseña debe tener al menos 8 caracteres'),
});

function translateAuthError(message: string): string {
  if (/invalid login credentials/i.test(message)) return 'Correo o contraseña incorrectos.';
  if (/email not confirmed/i.test(message)) return 'Confirma tu correo antes de entrar (revisa tu bandeja).';
  if (/already registered/i.test(message)) return 'Ya existe una cuenta con ese correo.';
  if (/rate limit/i.test(message)) return 'Demasiados intentos. Espera un momento.';
  if (/failed to fetch|network/i.test(message)) return 'Sin conexión con el servidor. Revisa tu internet.';
  return message;
}

export function AuthPage() {
  useApplyTheme();
  const { mode, session, connectionError } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/';

  const [isSignUp, setIsSignUp] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (mode === 'local' || session) return <Navigate to={from} replace />;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Datos no válidos');
      return;
    }
    setBusy(true);
    try {
      const supabase = await getSupabase();
      if (!supabase) return;
      if (isSignUp) {
        const { data, error: err } = await supabase.auth.signUp({
          ...parsed.data,
          options: {
            emailRedirectTo: window.location.origin,
            data: { timezone: environmentTimeZone() },
          },
        });
        if (err) throw err;
        if (!data.session) setInfo('Te hemos enviado un correo para confirmar tu cuenta.');
        else navigate(from, { replace: true });
      } else {
        const { error: err } = await supabase.auth.signInWithPassword(parsed.data);
        if (err) throw err;
        navigate(from, { replace: true });
      }
    } catch (err) {
      setError(translateAuthError(err instanceof Error ? err.message : 'No se pudo completar la operación.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ambient-afternoon grid min-h-dvh place-items-center px-4 py-10">
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="card w-full max-w-sm p-7"
      >
        <div className="mb-6 flex flex-col items-center text-center">
          <LogoMark size={52} />
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight">Kairos</h1>
          <p className="mt-1 text-sm text-muted">Tu tiempo, tu vida, a tu manera.</p>
        </div>
        {connectionError && (
          <p role="alert" className="mb-4 rounded-xl bg-peach-100 p-3 text-sm text-peach-700 dark:bg-peach-700/20 dark:text-peach-100">
            {connectionError}
          </p>
        )}
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <Field label="Correo">
            {(id) => (
              <Input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            )}
          </Field>
          <Field label="Contraseña">
            {(id) => (
              <Input
                id={id}
                type="password"
                autoComplete={isSignUp ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          {error && (
            <p role="alert" className="text-sm font-medium text-coral-700 dark:text-coral-500">
              {error}
            </p>
          )}
          {info && <p className="text-sm font-medium text-mint-700 dark:text-mint-300">{info}</p>}
          <Button type="submit" size="lg" loading={busy}>
            {isSignUp ? 'Crear cuenta' : 'Entrar'}
          </Button>
        </form>
        <button
          type="button"
          onClick={() => {
            setIsSignUp((v) => !v);
            setError(null);
          }}
          className="mt-4 w-full text-center text-sm font-semibold text-accent"
        >
          {isSignUp ? '¿Ya tienes cuenta? Inicia sesión' : '¿Primera vez? Crea tu cuenta'}
        </button>
      </motion.div>
    </div>
  );
}
