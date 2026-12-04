import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Flag,
  Hourglass,
  ListPlus,
  MapPin,
  Moon,
  Sparkles,
  Square,
  Sun,
  Sunrise,
  Volume2,
} from 'lucide-react';
import { useToday } from './useToday';
import { useCategories, useTaskMutations } from '@/hooks/useData';
import { useUi } from '@/stores/uiStore';
import { AnimatedNumber, Card, CardTitle, EmptyState, ErrorState, ProgressRing, Skeleton, Stagger, StaggerItem } from '@/components/ui/misc';
import { Button } from '@/components/ui/Button';
import { TaskItem } from '@/features/tasks/TaskItem';
import { buildDailySummary } from '@shared/summary/dailySummary';
import { capitalize, fmtKeyLong, fmtKeyWeekday, fmtRange, fmtTime } from '@/lib/time/format';
import { diffDaysBetweenKeys } from '@shared/time/dateKeys';
import { formatCountdown, formatMinutes } from '@shared/time/duration';
import { isSpeechSynthesisSupported, speak } from '@/lib/voice/speech';
import { PALETTE } from '@shared/constants';
import { cn, tint } from '@/lib/utils/cn';

export function HomePage() {
  const t = useToday();
  const { data: categories = [] } = useCategories();
  const { toggleComplete } = useTaskMutations();
  const openTask = useUi((s) => s.openTask);
  const openEvent = useUi((s) => s.openEvent);
  const navigate = useNavigate();
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const colorOf = (categoryId: string | null, own?: string | null) =>
    own ?? (categoryId ? catById.get(categoryId)?.color : undefined) ?? PALETTE.lavender;

  const PeriodIcon = t.period === 'morning' ? Sunrise : t.period === 'afternoon' ? Sun : Moon;
  const pct = t.progress.total ? t.progress.done / t.progress.total : 0;

  const summary = buildDailySummary({
    greeting: t.greeting,
    eventCount: t.agenda.length,
    pendingTasks: t.todayTasks.length,
    nextEventTitle: t.next?.event.title ?? null,
    nextEventTime: t.next ? fmtTime(t.next.start, t.tz) : null,
    freeMinutes: t.freeMinutes,
    importantSoon: t.important.map((i) => ({ title: i.title, daysAway: diffDaysBetweenKeys(t.todayKey, i.dateKey) })),
    period: t.period,
    completedToday: t.completedToday.length,
  });

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:py-10">
      {/* ---------- Cabecera ambiental ---------- */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className={cn('card relative overflow-hidden p-6 sm:p-8', `ambient-${t.period}`)}
      >
        <AmbientArt period={t.period} />
        <div className="relative flex flex-wrap items-center justify-between gap-6">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold text-muted">
              <PeriodIcon className="size-4" aria-hidden />
              {capitalize(fmtKeyLong(t.todayKey))}
            </p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight sm:text-4xl">{t.greeting}</h1>
            <p className="mt-2 max-w-xl text-[15px] text-muted">
              {t.isLoading ? 'Preparando tu día…' : headline(t)}
            </p>
          </div>
          <ProgressRing value={pct} size={92} stroke={9}>
            <div className="text-center leading-none">
              <p className="text-xl font-extrabold">
                <AnimatedNumber value={t.progress.done} />
                <span className="text-sm font-bold text-muted">/{t.progress.total}</span>
              </p>
              <p className="mt-1 text-[10px] font-bold uppercase tracking-wider text-muted">hoy</p>
            </div>
          </ProgressRing>
        </div>

        {/* Semana compacta */}
        <div className="relative mt-6 grid grid-cols-7 gap-1.5">
          {t.week.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => navigate(`/calendario?date=${d.key}`)}
              className={cn(
                'flex min-h-16 flex-col items-center justify-center gap-1 rounded-2xl py-2 text-[11px] font-semibold transition-colors',
                d.isToday
                  ? 'bg-lavender-600 text-white shadow-[0_8px_20px_-8px_rgb(101_83_199/0.8)]'
                  : 'bg-surface/60 text-muted hover:bg-surface hover:text-fg',
              )}
              aria-label={`Ver ${fmtKeyLong(d.key)}`}
              aria-current={d.isToday ? 'date' : undefined}
            >
              <span>{fmtKeyWeekday(d.key)}</span>
              <span className={cn('text-base font-extrabold', !d.isToday && 'text-fg')}>{Number(d.key.slice(8))}</span>
              <span className="flex h-1.5 gap-0.5" aria-hidden>
                {Array.from({ length: Math.min(3, d.events + d.tasks) }).map((_, i) => (
                  <span key={i} className={cn('size-1.5 rounded-full', d.isToday ? 'bg-white/80' : 'bg-lavender-400')} />
                ))}
              </span>
            </button>
          ))}
        </div>
      </motion.section>

      {t.error && (
        <div className="mt-4">
          <ErrorState message={t.error.message} onRetry={t.refetch} />
        </div>
      )}

      <Stagger className="mt-6 grid gap-5 lg:grid-cols-3">
        {/* ---------- Columna principal ---------- */}
        <div className="flex flex-col gap-5 lg:col-span-2">
          <StaggerItem>
            <NextUp t={t} colorOf={colorOf} onCreate={() => openEvent()} />
          </StaggerItem>

          <StaggerItem>
            <Card>
              <CardTitle
                icon={CheckCircle2}
                action={
                  <Link to="/tareas" className="text-xs font-bold text-accent">
                    Ver todas
                  </Link>
                }
              >
                Tareas de hoy
              </CardTitle>
              {t.isLoading ? (
                <div className="flex flex-col gap-2">
                  <Skeleton className="h-11" />
                  <Skeleton className="h-11" />
                </div>
              ) : t.todayTasks.length === 0 && t.overdue.length === 0 ? (
                <EmptyState
                  compact
                  icon={CheckCircle2}
                  title={t.progress.total > 0 ? '¡Todo hecho por hoy!' : 'Sin tareas para hoy'}
                  description={t.progress.total > 0 ? 'Has completado todas tus tareas.' : 'Añade lo que quieras sacar adelante.'}
                  action={
                    <Button variant="soft" size="sm" onClick={() => openTask({ draft: { dueDate: t.todayKey } })}>
                      <ListPlus className="size-4" aria-hidden /> Nueva tarea
                    </Button>
                  }
                />
              ) : (
                <ul className="-mx-3 flex flex-col">
                  <AnimatePresence initial={false}>
                    {[...t.overdue.slice(0, 2), ...t.todayTasks.slice(0, 6)].map((task) => (
                      <TaskItem
                        key={task.id}
                        task={task}
                        category={task.categoryId ? catById.get(task.categoryId) : undefined}
                        todayKey={t.todayKey}
                        onToggle={() => void toggleComplete(task)}
                        onOpen={() => openTask({ task })}
                      />
                    ))}
                  </AnimatePresence>
                </ul>
              )}
            </Card>
          </StaggerItem>

          <StaggerItem>
            <Card>
              <CardTitle
                icon={CalendarDays}
                action={
                  <Link to="/calendario" className="text-xs font-bold text-accent">
                    Abrir calendario
                  </Link>
                }
              >
                Agenda de hoy
              </CardTitle>
              {t.isLoading ? (
                <Skeleton className="h-24" />
              ) : t.agenda.length === 0 ? (
                <EmptyState compact icon={CalendarDays} title="Día despejado" description="No tienes eventos programados hoy." />
              ) : (
                <ol className="relative ml-2 border-l-2 border-line pl-5">
                  {t.agenda.map((item) => {
                    const color = colorOf(item.event.categoryId, item.event.color);
                    const isNow = item.start <= t.now && item.end > t.now;
                    const past = item.end <= t.now;
                    return (
                      <li key={item.key} className={cn('relative pb-4 last:pb-0', past && 'opacity-55')}>
                        <span
                          className={cn('absolute -left-[27px] top-1.5 size-3 rounded-full ring-4 ring-surface', isNow && 'animate-pulse')}
                          style={{ background: color }}
                          aria-hidden
                        />
                        <button
                          type="button"
                          onClick={() => openEvent({ event: item.event })}
                          className="w-full rounded-xl px-3 py-2 text-left transition-colors hover:bg-surface-2"
                          style={isNow ? { background: tint(color, 16) } : undefined}
                        >
                          <p className="text-xs font-semibold text-muted">
                            {fmtRange(item.start, item.end, item.event.allDay, t.tz)}
                            {isNow && <span className="ml-2 font-bold text-accent">· Ahora</span>}
                          </p>
                          <p className="font-semibold">{item.event.title}</p>
                          {item.event.location && (
                            <p className="mt-0.5 flex items-center gap-1 text-xs text-muted">
                              <MapPin className="size-3" aria-hidden /> {item.event.location}
                            </p>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          </StaggerItem>
        </div>

        {/* ---------- Columna lateral ---------- */}
        <div className="flex flex-col gap-5">
          <StaggerItem>
            <div className="grid grid-cols-3 gap-3 lg:grid-cols-1 xl:grid-cols-3">
              <Stat label="Planificado" value={t.plannedMinutes} format={formatMinutes} icon={Clock} color="lavender" />
              <Stat label="Libre hoy" value={t.freeMinutes} format={formatMinutes} icon={Hourglass} color="mint" />
              <Stat label="Hechas" value={t.completedToday.length} icon={CheckCircle2} color="peach" />
            </div>
          </StaggerItem>

          <StaggerItem>
            <SummaryCard text={summary} />
          </StaggerItem>

          {t.important.length > 0 && (
            <StaggerItem>
              <Card>
                <CardTitle icon={Flag}>Cuenta atrás</CardTitle>
                <ul className="flex flex-col gap-2">
                  {t.important.map((i) => (
                    <li key={i.id} className="flex items-center justify-between gap-3 rounded-xl bg-surface-2/60 px-3 py-2.5">
                      <span className="min-w-0 truncate text-sm font-semibold">{i.title}</span>
                      <span className="shrink-0 rounded-full bg-coral-100 px-2 py-0.5 text-xs font-bold text-coral-700 dark:bg-coral-700/30 dark:text-coral-100">
                        {i.kind === 'task' ? dueCountdown(i.dateKey, t.todayKey) : formatCountdown(i.at.getTime() - t.now.getTime())}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            </StaggerItem>
          )}

          <StaggerItem>
            <Card>
              <CardTitle icon={Sparkles}>Acciones rápidas</CardTitle>
              <div className="grid grid-cols-2 gap-2">
                <QuickAction icon={ListPlus} label="Nueva tarea" onClick={() => openTask({ draft: { dueDate: t.todayKey } })} />
                <QuickAction icon={CalendarPlus} label="Nuevo evento" onClick={() => openEvent()} />
                <QuickAction icon={CalendarDays} label="Ver semana" onClick={() => navigate('/calendario')} />
                <QuickAction icon={Sparkles} label="Asistente" onClick={() => navigate('/asistente')} hint="Fase 2" />
              </div>
            </Card>
          </StaggerItem>
        </div>
      </Stagger>
    </div>
  );
}

// ---------- Subcomponentes ----------

type TodayData = ReturnType<typeof useToday>;

function headline(t: TodayData): string {
  if (t.period === 'night') {
    return t.todayTasks.length
      ? `Has completado ${t.completedToday.length} ${t.completedToday.length === 1 ? 'tarea' : 'tareas'}. Quedan ${t.todayTasks.length} para revisar.`
      : 'Buen momento para desconectar y preparar mañana.';
  }
  const parts: string[] = [];
  parts.push(`${t.todayTasks.length} ${t.todayTasks.length === 1 ? 'tarea pendiente' : 'tareas pendientes'}`);
  parts.push(`${t.agenda.length} ${t.agenda.length === 1 ? 'evento' : 'eventos'}`);
  if (t.overdue.length) parts.push(`${t.overdue.length} atrasada${t.overdue.length === 1 ? '' : 's'}`);
  return `Hoy: ${parts.join(' · ')}.`;
}

function dueCountdown(dateKey: string, todayKey: string): string {
  const days = diffDaysBetweenKeys(todayKey, dateKey);
  return days <= 0 ? 'hoy' : days === 1 ? 'mañana' : `en ${days} días`;
}

function NextUp({
  t,
  colorOf,
  onCreate,
}: {
  t: TodayData;
  colorOf: (cat: string | null, own?: string | null) => string;
  onCreate: () => void;
}) {
  const focus = t.current ?? t.next;
  if (t.isLoading) return <Skeleton className="h-36 rounded-[1.25rem]" />;
  if (!focus) {
    return (
      <Card className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-muted">Siguiente compromiso</p>
          <p className="mt-1 text-lg font-bold">No tienes nada más programado</p>
          <p className="text-sm text-muted">Tienes {formatMinutes(t.freeMinutes)} libres hoy.</p>
        </div>
        <Button variant="soft" onClick={onCreate}>
          <CalendarPlus className="size-4" aria-hidden /> Planificar algo
        </Button>
      </Card>
    );
  }
  const color = colorOf(focus.event.categoryId, focus.event.color);
  const isNow = focus === t.current;
  const total = focus.end.getTime() - focus.start.getTime();
  const elapsed = Math.min(1, Math.max(0, (t.now.getTime() - focus.start.getTime()) / total));

  return (
    <motion.div layout className="card relative overflow-hidden p-5 sm:p-6" style={{ background: tint(color, 14) }}>
      <span className="absolute inset-y-0 left-0 w-1.5" style={{ background: color }} aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wider text-muted">{isNow ? 'Ahora mismo' : 'Siguiente compromiso'}</p>
          <p className="mt-1 truncate text-xl font-extrabold tracking-tight sm:text-2xl">{focus.event.title}</p>
          <p className="mt-1 text-sm font-medium text-muted">
            {fmtRange(focus.start, focus.end, false, t.tz)}
            {focus.event.location && ` · ${focus.event.location}`}
          </p>
        </div>
        <div className="rounded-2xl bg-surface/80 px-4 py-3 text-center shadow-soft">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">{isNow ? 'Termina' : 'Empieza'}</p>
          <p className="text-lg font-extrabold">
            {formatCountdown((isNow ? focus.end : focus.start).getTime() - t.now.getTime())}
          </p>
        </div>
      </div>
      {isNow && (
        <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface/70" role="progressbar" aria-valuenow={Math.round(elapsed * 100)} aria-valuemin={0} aria-valuemax={100}>
          <motion.div
            className="h-full rounded-full"
            style={{ background: color }}
            initial={{ width: 0 }}
            animate={{ width: `${elapsed * 100}%` }}
            transition={{ duration: 0.8, ease: [0.22, 1, 0.36, 1] }}
          />
        </div>
      )}
      {isNow && t.next && (
        <p className="mt-3 text-xs font-semibold text-muted">
          Después: {t.next.event.title} a las {fmtTime(t.next.start, t.tz)}
        </p>
      )}
    </motion.div>
  );
}

const statColors = {
  lavender: 'bg-lavender-100 text-lavender-700 dark:bg-lavender-900/50 dark:text-lavender-200',
  mint: 'bg-mint-100 text-mint-700 dark:bg-mint-700/25 dark:text-mint-100',
  peach: 'bg-peach-100 text-peach-700 dark:bg-peach-700/25 dark:text-peach-100',
};

function Stat({
  label,
  value,
  format,
  icon: Icon,
  color,
}: {
  label: string;
  value: number;
  format?: (n: number) => string;
  icon: typeof Clock;
  color: keyof typeof statColors;
}) {
  return (
    <div className="card p-4">
      <span className={cn('mb-3 grid size-8 place-items-center rounded-xl', statColors[color])}>
        <Icon className="size-4" aria-hidden />
      </span>
      <p className="text-lg font-extrabold leading-tight">
        <AnimatedNumber value={value} format={format} />
      </p>
      <p className="text-xs font-semibold text-muted">{label}</p>
    </div>
  );
}

function SummaryCard({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false);
  const supported = isSpeechSynthesisSupported();
  useEffect(() => () => {
    if (supported) window.speechSynthesis.cancel();
  }, [supported]);

  return (
    <Card className="bg-linear-to-br from-lavender-50 to-mint-100/40 dark:from-lavender-900/30 dark:to-transparent">
      <CardTitle
        icon={Sparkles}
        action={
          supported && (
            <button
              type="button"
              onClick={() => {
                if (speaking) {
                  window.speechSynthesis.cancel();
                  setSpeaking(false);
                } else {
                  setSpeaking(true);
                  speak(text, { onEnd: () => setSpeaking(false) });
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-xs font-bold text-accent shadow-soft"
              aria-label={speaking ? 'Detener lectura' : 'Escuchar resumen'}
            >
              {speaking ? <Square className="size-3.5" aria-hidden /> : <Volume2 className="size-3.5" aria-hidden />}
              {speaking ? 'Detener' : 'Escuchar'}
            </button>
          )
        }
      >
        Resumen del día
      </CardTitle>
      <p className="text-[15px] leading-relaxed">{text}</p>
      <p className="mt-3 text-[11px] font-medium text-muted">Generado en tu dispositivo, sin IA.</p>
    </Card>
  );
}

function QuickAction({
  icon: Icon,
  label,
  onClick,
  hint,
}: {
  icon: typeof Clock;
  label: string;
  onClick: () => void;
  hint?: string;
}) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.96 }}
      onClick={onClick}
      className="flex flex-col items-start gap-2 rounded-2xl border border-line bg-surface-2/50 p-3 text-left text-sm font-semibold transition-colors hover:bg-surface-2"
    >
      <Icon className="size-5 text-accent" aria-hidden />
      <span>
        {label}
        {hint && <span className="ml-1 text-[10px] font-bold text-muted">{hint}</span>}
      </span>
    </motion.button>
  );
}

/** Ilustración ambiental sutil según el momento del día. */
function AmbientArt({ period }: { period: 'morning' | 'afternoon' | 'night' }) {
  return (
    <svg className="pointer-events-none absolute -right-10 -top-10 size-64 opacity-70 sm:size-80" viewBox="0 0 200 200" aria-hidden>
      {period === 'night' ? (
        <>
          <motion.circle cx="130" cy="70" r="34" fill="#F4F3FA" opacity={0.85} initial={{ y: 8, opacity: 0 }} animate={{ y: 0, opacity: 0.85 }} transition={{ duration: 1.2 }} />
          <circle cx="146" cy="60" r="30" fill="var(--app-surface)" opacity={0.92} />
          {[
            [40, 40],
            [70, 110],
            [170, 140],
            [100, 30],
            [60, 160],
          ].map(([x, y], i) => (
            <motion.circle
              key={i}
              cx={x}
              cy={y}
              r={1.8}
              fill="#F6D779"
              animate={{ opacity: [0.3, 1, 0.3] }}
              transition={{ duration: 3 + i, repeat: Infinity, ease: 'easeInOut' }}
            />
          ))}
        </>
      ) : (
        <motion.g initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ duration: 1.4, ease: [0.22, 1, 0.36, 1] }}>
          <circle cx="130" cy="80" r="38" fill={period === 'morning' ? '#F6D779' : '#B3A9F5'} opacity={0.7} />
          <circle cx="130" cy="80" r="58" fill="none" stroke={period === 'morning' ? '#F4B878' : '#52C5AB'} strokeOpacity={0.35} strokeWidth={2} />
          <circle cx="130" cy="80" r="78" fill="none" stroke={period === 'morning' ? '#F4B878' : '#52C5AB'} strokeOpacity={0.18} strokeWidth={2} />
        </motion.g>
      )}
    </svg>
  );
}
