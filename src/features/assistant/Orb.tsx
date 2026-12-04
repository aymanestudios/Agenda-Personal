import { AnimatePresence, motion, useReducedMotion, type TargetAndTransition } from 'motion/react';
import { cn } from '@/lib/utils/cn';

/**
 * Estados de la esfera. Cada uno corresponde a algo que está pasando DE VERDAD:
 * thinking = esperando al modelo · querying = herramienta de lectura · acting = herramienta de escritura ·
 * responding = llega texto · confirm = hay una propuesta pendiente · success/error = resultado final.
 */
export type OrbState = 'idle' | 'thinking' | 'querying' | 'acting' | 'responding' | 'success' | 'error' | 'confirm';

const CORE =
  'radial-gradient(circle at 32% 28%, #ffffff 0%, #C9C1FA 16%, #8174E8 46%, #6FA8EE 70%, #52C5AB 100%)';

const core: Record<OrbState, TargetAndTransition> = {
  idle: { scale: [1, 1.035, 1], rotate: [0, 6, 0], transition: { duration: 5, repeat: Infinity, ease: 'easeInOut' } },
  thinking: { scale: [1, 0.96, 1], rotate: 360, transition: { rotate: { duration: 3.2, repeat: Infinity, ease: 'linear' }, scale: { duration: 1.4, repeat: Infinity } } },
  querying: { scale: [1, 1.02, 1], transition: { duration: 1.6, repeat: Infinity, ease: 'easeInOut' } },
  acting: { scale: [1, 1.09, 0.98, 1], transition: { duration: 0.75, repeat: Infinity, ease: 'easeOut' } },
  responding: { scale: [1, 1.04, 1.01, 1.05, 1], rotate: [0, -4, 3, 0], transition: { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } },
  success: { scale: [1, 1.14, 1], transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } },
  error: { scale: [1, 0.94, 1], filter: ['saturate(1)', 'saturate(0.45)', 'saturate(0.6)'], transition: { duration: 0.6 } },
  confirm: { scale: [1, 1.02, 1], transition: { duration: 3.5, repeat: Infinity, ease: 'easeInOut' } },
};

const glowColor: Record<OrbState, string> = {
  idle: 'radial-gradient(circle, #8174E8 0%, #6FA8EE 45%, #52C5AB 80%)',
  thinking: 'radial-gradient(circle, #9C91F0 0%, #6FA8EE 55%, transparent 80%)',
  querying: 'radial-gradient(circle, #6FA8EE 0%, #52C5AB 60%, transparent 80%)',
  acting: 'radial-gradient(circle, #8174E8 0%, #F4B878 60%, transparent 85%)',
  responding: 'radial-gradient(circle, #8174E8 0%, #6FA8EE 45%, #52C5AB 80%)',
  success: 'radial-gradient(circle, #52C5AB 0%, #8FE0CC 50%, transparent 80%)',
  error: 'radial-gradient(circle, #EC7D8D 0%, #8174E8 60%, transparent 85%)',
  confirm: 'radial-gradient(circle, #F4B878 0%, #8174E8 60%, transparent 85%)',
};

export function Orb({
  state,
  size = 128,
  level = 0,
  className,
}: {
  state: OrbState;
  size?: number;
  /** 0–1. Preparado para la Fase 3: amplitud del micrófono o del audio reproducido. */
  level?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const coreSize = size * 0.74;
  return (
    <div className={cn('relative grid shrink-0 place-items-center', className)} style={{ width: size, height: size }} aria-hidden>
      {/* Halo */}
      <motion.div
        className="absolute inset-0 rounded-full blur-2xl"
        style={{ background: glowColor[state] }}
        animate={
          reduce
            ? { opacity: 0.55 }
            : { opacity: state === 'idle' ? [0.4, 0.65, 0.4] : [0.55, 0.9, 0.55], scale: 1 + level * 0.25 }
        }
        transition={{ duration: state === 'acting' ? 0.8 : 3, repeat: Infinity, ease: 'easeInOut' }}
      />
      {/* Ondas al consultar la agenda */}
      <AnimatePresence>
        {!reduce &&
          state === 'querying' &&
          [0, 1, 2].map((i) => (
            <motion.span
              key={i}
              className="absolute rounded-full border-2 border-mint-300/70"
              style={{ width: coreSize, height: coreSize }}
              initial={{ scale: 1, opacity: 0.7 }}
              animate={{ scale: 1.7, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 1.8, repeat: Infinity, delay: i * 0.6, ease: 'easeOut' }}
            />
          ))}
      </AnimatePresence>
      {/* Anillo de energía al procesar */}
      {!reduce && (state === 'thinking' || state === 'responding') && (
        <motion.span
          className="absolute rounded-full"
          style={{
            width: coreSize * 1.18,
            height: coreSize * 1.18,
            background: 'conic-gradient(from 0deg, transparent, #8174E8aa, #6FA8EEaa, #52C5ABaa, transparent 70%)',
            mask: 'radial-gradient(circle, transparent 62%, #000 64%, #000 70%, transparent 72%)',
            WebkitMask: 'radial-gradient(circle, transparent 62%, #000 64%, #000 70%, transparent 72%)',
          }}
          animate={{ rotate: 360 }}
          transition={{ duration: state === 'thinking' ? 1.6 : 4, repeat: Infinity, ease: 'linear' }}
        />
      )}
      {/* Núcleo */}
      <motion.div
        key={reduce ? 'static' : state}
        className="relative rounded-full"
        style={{
          width: coreSize,
          height: coreSize,
          background: CORE,
          boxShadow: 'inset -10px -12px 28px rgb(36 37 56 / 0.28), 0 22px 44px -18px rgb(101 83 199 / 0.65)',
        }}
        animate={reduce ? undefined : core[state]}
      >
        <span
          className="absolute left-[22%] top-[16%] h-[22%] w-[34%] rounded-full bg-white/60 blur-md"
          style={{ transform: 'rotate(-24deg)' }}
        />
      </motion.div>
    </div>
  );
}
