import { motion, useReducedMotion } from 'motion/react';
import { Check, type LucideIcon } from 'lucide-react';
import { PageHeader } from '@/components/layout/AppShell';
import { Card } from '@/components/ui/misc';

/** Página honesta para secciones de fases futuras: explica qué llegará, sin botones falsos. */
export function ComingSoonPage({
  title,
  phase,
  icon: Icon,
  intro,
  features,
  orb,
}: {
  title: string;
  phase: number;
  icon: LucideIcon;
  intro: string;
  features: string[];
  orb?: boolean;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:py-10">
      <PageHeader title={title} subtitle={`Llega en la Fase ${phase}`} />
      <Card className="overflow-hidden">
        <div className="flex flex-col items-center gap-6 py-6 text-center sm:flex-row sm:items-start sm:text-left">
          {orb ? (
            <AssistantOrb />
          ) : (
            <div className="grid size-20 shrink-0 place-items-center rounded-3xl bg-linear-to-br from-lavender-100 to-mint-100 text-lavender-600 dark:from-lavender-900/60 dark:to-mint-700/20 dark:text-lavender-200">
              <Icon className="size-9" aria-hidden />
            </div>
          )}
          <div>
            <span className="inline-block rounded-full bg-lavender-100 px-2.5 py-1 text-xs font-bold text-lavender-700 dark:bg-lavender-900/60 dark:text-lavender-200">
              En desarrollo · Fase {phase}
            </span>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">{intro}</p>
          </div>
        </div>
        <ul className="mt-2 grid gap-2 border-t border-line pt-5 sm:grid-cols-2">
          {features.map((f) => (
            <li key={f} className="flex items-start gap-2 text-sm">
              <Check className="mt-0.5 size-4 shrink-0 text-mint-500" aria-hidden />
              {f}
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** Vista previa de la esfera del asistente (estado de reposo). Las demás animaciones llegan en la Fase 3. */
function AssistantOrb() {
  const reduce = useReducedMotion();
  return (
    <div className="relative grid size-32 shrink-0 place-items-center" aria-hidden>
      <motion.div
        className="absolute inset-0 rounded-full blur-2xl"
        style={{ background: 'radial-gradient(circle, #8174E8 0%, #6FA8EE 45%, #52C5AB 80%)' }}
        animate={reduce ? undefined : { scale: [0.9, 1.05, 0.9], opacity: [0.45, 0.7, 0.45] }}
        transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
      />
      <motion.div
        className="relative size-24 rounded-full"
        style={{
          background:
            'radial-gradient(circle at 30% 30%, #ffffff 0%, #B3A9F5 22%, #8174E8 50%, #6FA8EE 72%, #52C5AB 100%)',
          boxShadow: 'inset -8px -10px 24px rgb(36 37 56 / 0.25), 0 20px 40px -16px rgb(101 83 199 / 0.6)',
        }}
        animate={reduce ? undefined : { scale: [1, 1.04, 1], rotate: [0, 8, 0] }}
        transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}
      />
    </div>
  );
}
