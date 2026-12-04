import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useUi, type Toast } from '@/stores/uiStore';
import { PALETTE } from '@shared/constants';

const toneIcon: Record<Toast['tone'], typeof Info> = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: XCircle,
};
const toneColor: Record<Toast['tone'], string> = {
  info: 'text-lavender-500',
  success: 'text-mint-500',
  warning: 'text-peach-500',
  error: 'text-coral-500',
};

export function Toaster() {
  const toasts = useUi((s) => s.toasts);
  const dismiss = useUi((s) => s.dismissToast);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 top-[calc(0.75rem+env(safe-area-inset-top))] z-[60] flex flex-col items-center gap-2 px-4"
    >
      <AnimatePresence>
        {toasts.map((t) => {
          const Icon = toneIcon[t.tone];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: -16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.96 }}
              className="card pointer-events-auto flex w-full max-w-sm items-center gap-3 px-4 py-3 text-sm"
            >
              <Icon className={`size-5 shrink-0 ${toneColor[t.tone]}`} aria-hidden />
              <p className="flex-1 font-medium">{t.message}</p>
              {t.action && (
                <button
                  type="button"
                  className="font-bold text-accent"
                  onClick={() => {
                    t.action?.onClick();
                    dismiss(t.id);
                  }}
                >
                  {t.action.label}
                </button>
              )}
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Cerrar aviso" className="text-muted">
                <X className="size-4" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}

/** Pequeña celebración al completar todas las tareas del día. */
export function Celebration() {
  const at = useUi((s) => s.celebrateAt);
  const reduce = useReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!at) return;
    setVisible(true);
    const id = window.setTimeout(() => setVisible(false), 2200);
    return () => window.clearTimeout(id);
  }, [at]);

  const particles = useMemo(() => {
    const colors = [PALETTE.lavender, PALETTE.mint, PALETTE.peach, PALETTE.sun, PALETTE.coral];
    return Array.from({ length: 22 }, (_, i) => {
      const angle = (i / 22) * Math.PI * 2;
      const dist = 90 + ((i * 37) % 70);
      return { x: Math.cos(angle) * dist, y: Math.sin(angle) * dist, color: colors[i % colors.length], size: 6 + (i % 3) * 3 };
    });
    // Se regeneran con cada celebración para que la animación arranque de cero.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [at]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          className="pointer-events-none fixed inset-0 z-[70] grid place-items-center"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          role="status"
        >
          <div className="relative">
            {!reduce &&
              particles.map((p, i) => (
                <motion.span
                  key={i}
                  className="absolute left-1/2 top-1/2 rounded-full"
                  style={{ width: p.size, height: p.size, background: p.color }}
                  initial={{ x: 0, y: 0, scale: 0, opacity: 1 }}
                  animate={{ x: p.x, y: p.y, scale: 1, opacity: 0 }}
                  transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
                />
              ))}
            <motion.div
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 300, damping: 18 }}
              className="card px-6 py-4 text-center"
            >
              <p className="text-2xl" aria-hidden>
                ✨
              </p>
              <p className="font-bold">¡Día completado!</p>
              <p className="text-sm text-muted">Has terminado todas las tareas de hoy.</p>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Aviso de nueva versión de la PWA (registerType: 'prompt'). */
export function PwaUpdater() {
  const toast = useUi((s) => s.toast);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    if (!needRefresh) return;
    toast('Hay una nueva versión de Kairos', 'info', {
      label: 'Actualizar',
      onClick: () => void updateServiceWorker(true),
    });
    setNeedRefresh(false);
  }, [needRefresh, setNeedRefresh, toast, updateServiceWorker]);

  return null;
}
