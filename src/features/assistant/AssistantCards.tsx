import { useState } from 'react';
import { useNavigate } from 'react-router';
import { motion } from 'motion/react';
import {
  AlertTriangle, Bell, CalendarCheck2, CalendarClock, CalendarPlus, Check, CheckCircle2, Clock, ListTodo, Pencil, Trash2, Undo2, X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useProfileTz } from '@/hooks/useData';
import { useUi } from '@/stores/uiStore';
import { capitalize, fmtKeyShort, fmtRange, fmtTime } from '@/lib/time/format';
import { cn } from '@/lib/utils/cn';
import { formatMinutes } from '@shared/time/duration';
import { allDayIsoToKey } from '@shared/time/dateKeys';
import { dateKeyInZone } from '@shared/time/zoned';
import { PRIORITY_META, TASK_STATUS_LABEL } from '@shared/constants';
import type { Card, CardEvent, CardTask } from '@shared/ai/cards';
import type { DecisionResponse } from './api';

export interface CardActions {
  decide: (actionId: string, decision: 'accept' | 'reject') => Promise<DecisionResponse>;
  undo: (actionId: string) => Promise<DecisionResponse>;
  edit: (text: string) => void;
}

const shell = 'rounded-2xl border border-line bg-surface p-3.5 shadow-soft';
const eventKey = (e: CardEvent, tz: string) => (e.allDay ? allDayIsoToKey(e.start) : dateKeyInZone(new Date(e.start), tz));

function useAsync() {
  const [busy, setBusy] = useState(false);
  const run = async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    try {
      return await fn();
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

function UndoButton({ actionId, actions, onDone }: { actionId: string | null; actions: CardActions; onDone: () => void }) {
  const toast = useUi((s) => s.toast);
  const { busy, run } = useAsync();
  if (!actionId) return null;
  return (
    <Button
      variant="ghost"
      size="sm"
      loading={busy}
      onClick={() =>
        run(async () => {
          try {
            const r = await actions.undo(actionId);
            if (r.ok) onDone();
            else toast(r.message ?? 'No se pudo deshacer', 'error');
          } catch (e) {
            toast((e as Error).message, 'error');
          }
        })
      }
    >
      <Undo2 className="size-4" aria-hidden /> Deshacer
    </Button>
  );
}

function EventRow({ e, tz }: { e: CardEvent; tz: string }) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-1.5 size-2.5 shrink-0 rounded-full" style={{ background: e.color ?? '#8174E8' }} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{e.title}</p>
        <p className="text-xs text-muted">
          {e.allDay ? 'Todo el día' : fmtRange(new Date(e.start), new Date(e.end), false, tz)}
          {e.location ? ` · ${e.location}` : ''}
        </p>
      </div>
    </div>
  );
}

function EventCardView({ card, actions }: { card: Extract<Card, { kind: 'event' }>; actions: CardActions }) {
  const { tz } = useProfileTz();
  const navigate = useNavigate();
  const [undone, setUndone] = useState(false);
  const e = card.event;
  const key = eventKey(e, tz);
  const verb = { created: 'Evento creado', updated: 'Evento actualizado', deleted: 'Evento eliminado' }[card.action];
  const Icon = card.action === 'created' ? CalendarPlus : card.action === 'deleted' ? Trash2 : CalendarCheck2;
  return (
    <div className={cn(shell, undone && 'opacity-60')}>
      <div className="flex items-start gap-3">
        <motion.div
          initial={{ scale: 0.4, rotate: -20 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 18 }}
          className="grid size-10 shrink-0 place-items-center rounded-xl text-white"
          style={{ background: e.color ?? '#8174E8' }}
        >
          <Icon className="size-5" aria-hidden />
        </motion.div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{undone ? 'Deshecho' : verb}</p>
          <p className={cn('truncate font-bold', undone && 'line-through')}>{e.title}</p>
          <p className="mt-0.5 text-sm text-muted">
            {capitalize(fmtKeyShort(key))} · {e.allDay ? 'Todo el día' : fmtRange(new Date(e.start), new Date(e.end), false, tz)}
            {!e.allDay && ` · ${formatMinutes(e.minutes)}`}
          </p>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            {e.categoryName && <span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium">{e.categoryName}</span>}
            {e.recurring && <span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium">Se repite</span>}
            {e.reminders.map((r) => (
              <span key={r} className="inline-flex items-center gap-1 rounded-full bg-peach-100 px-2 py-0.5 font-medium text-peach-700 dark:bg-peach-700/25 dark:text-peach-100">
                <Bell className="size-3" aria-hidden /> {r === 0 ? 'Al empezar' : `${formatMinutes(r)} antes`}
              </span>
            ))}
          </div>
        </div>
      </div>
      {!undone && (
        <div className="mt-2.5 flex justify-end gap-1">
          {card.action !== 'deleted' && (
            <Button variant="soft" size="sm" onClick={() => navigate(`/calendario?date=${key}`)}>
              Ver en el calendario
            </Button>
          )}
          <UndoButton actionId={card.actionId} actions={actions} onDone={() => setUndone(true)} />
        </div>
      )}
    </div>
  );
}

function TaskLine({ t }: { t: CardTask }) {
  const done = t.status === 'completed';
  return (
    <div className="flex items-center gap-2.5">
      <span className="size-2.5 shrink-0 rounded-full" style={{ background: PRIORITY_META[t.priority].color }} title={PRIORITY_META[t.priority].label} />
      <p className={cn('min-w-0 flex-1 truncate text-sm', done && 'text-muted line-through')}>{t.title}</p>
      {t.dueDate && <span className="shrink-0 text-xs text-muted">{fmtKeyShort(t.dueDate)}</span>}
    </div>
  );
}

function TaskCardView({ card, actions }: { card: Extract<Card, { kind: 'task' }>; actions: CardActions }) {
  const navigate = useNavigate();
  const [undone, setUndone] = useState(false);
  const t = card.task;
  const verb = { created: 'Tarea creada', updated: 'Tarea actualizada', completed: '¡Tarea completada!', reopened: 'Tarea reabierta', deleted: 'Tarea eliminada' }[card.action];
  return (
    <div className={cn(shell, undone && 'opacity-60')}>
      <div className="flex items-start gap-3">
        <motion.div
          initial={{ scale: 0.4 }}
          animate={{ scale: 1 }}
          transition={{ type: 'spring', stiffness: 420, damping: 18 }}
          className={cn('grid size-10 shrink-0 place-items-center rounded-xl', card.action === 'completed' ? 'bg-mint-500 text-white' : 'bg-lavender-100 text-lavender-700 dark:bg-lavender-900/60 dark:text-lavender-200')}
        >
          {card.action === 'completed' ? <CheckCircle2 className="size-5" aria-hidden /> : <ListTodo className="size-5" aria-hidden />}
        </motion.div>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">{undone ? 'Deshecho' : verb}</p>
          <p className={cn('truncate font-bold', (undone || t.status === 'completed') && 'line-through')}>{t.title}</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
            <span className="rounded-full px-2 py-0.5 font-semibold text-white" style={{ background: PRIORITY_META[t.priority].color }}>
              {PRIORITY_META[t.priority].label}
            </span>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium">{t.dueDate ? capitalize(fmtKeyShort(t.dueDate)) : 'Sin fecha'}</span>
            {t.categoryName && <span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium">{t.categoryName}</span>}
            <span className="rounded-full bg-surface-2 px-2 py-0.5 font-medium">{TASK_STATUS_LABEL[t.status]}</span>
          </div>
        </div>
      </div>
      {!undone && (
        <div className="mt-2.5 flex justify-end gap-1">
          {card.action !== 'deleted' && (
            <Button variant="soft" size="sm" onClick={() => navigate('/tareas')}>
              Ver tareas
            </Button>
          )}
          <UndoButton actionId={card.actionId} actions={actions} onDone={() => setUndone(true)} />
        </div>
      )}
    </div>
  );
}

function AgendaCardView({ card }: { card: Extract<Card, { kind: 'agenda' }> }) {
  const { tz } = useProfileTz();
  const navigate = useNavigate();
  const days = [...new Set(card.events.map((e) => eventKey(e, tz)))];
  const title = card.from === card.to ? capitalize(fmtKeyShort(card.from)) : `${fmtKeyShort(card.from)} – ${fmtKeyShort(card.to)}`;
  return (
    <div className={shell}>
      <div className="mb-2 flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-bold">
          <CalendarClock className="size-4 text-accent" aria-hidden /> {title}
        </p>
        <Button variant="ghost" size="sm" onClick={() => navigate(`/calendario?date=${card.from}`)}>
          Abrir
        </Button>
      </div>
      {!card.events.length && !card.tasks.length && <p className="text-sm text-muted">Nada planificado. Día libre 🎉</p>}
      <div className="space-y-3">
        {days.map((d) => (
          <div key={d}>
            {days.length > 1 && <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted">{capitalize(fmtKeyShort(d))}</p>}
            <ol className="relative space-y-2 border-l-2 border-line pl-3">
              {card.events.filter((e) => eventKey(e, tz) === d).map((e, i) => (
                <motion.li key={e.id + e.start} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.04 }}>
                  <EventRow e={e} tz={tz} />
                </motion.li>
              ))}
            </ol>
          </div>
        ))}
      </div>
      {card.tasks.length > 0 && (
        <div className="mt-3 space-y-1.5 border-t border-line pt-2.5">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">Tareas</p>
          {card.tasks.slice(0, 8).map((t) => <TaskLine key={t.id} t={t} />)}
        </div>
      )}
    </div>
  );
}

function TasksCardView({ card }: { card: Extract<Card, { kind: 'tasks' }> }) {
  const navigate = useNavigate();
  return (
    <div className={shell}>
      <div className="mb-2 flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-bold">
          <ListTodo className="size-4 text-accent" aria-hidden /> {card.title} <span className="font-medium text-muted">· {card.tasks.length}</span>
        </p>
        <Button variant="ghost" size="sm" onClick={() => navigate('/tareas')}>
          Abrir
        </Button>
      </div>
      {card.tasks.length ? (
        <div className="space-y-1.5">{card.tasks.slice(0, 10).map((t) => <TaskLine key={t.id} t={t} />)}</div>
      ) : (
        <p className="text-sm text-muted">No hay tareas aquí.</p>
      )}
    </div>
  );
}

function SlotsCardView({ card }: { card: Extract<Card, { kind: 'slots' }> }) {
  const { tz } = useProfileTz();
  const openEvent = useUi((s) => s.openEvent);
  return (
    <div className={shell}>
      <p className="mb-2 flex items-center gap-2 text-sm font-bold">
        <Clock className="size-4 text-accent" aria-hidden /> Huecos libres · {capitalize(fmtKeyShort(card.date))}
      </p>
      {card.slots.length ? (
        <ul className="space-y-1.5">
          {card.slots.map((s) => (
            <li key={s.start} className="flex items-center gap-2 rounded-xl bg-mint-100/60 px-3 py-2 dark:bg-mint-700/15">
              <span className="text-sm font-semibold tabular-nums">
                {fmtTime(new Date(s.start), tz)}–{fmtTime(new Date(s.end), tz)}
              </span>
              <span className="flex-1 text-xs text-muted">{formatMinutes(s.minutes)}</span>
              <Button
                variant="soft"
                size="sm"
                onClick={() => {
                  const end = new Date(Math.min(new Date(s.start).getTime() + 60 * 60_000, new Date(s.end).getTime()));
                  openEvent({ draft: { start: s.start, end: end.toISOString(), allDay: false } });
                }}
              >
                Reservar
              </Button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">No quedan huecos libres ese día.</p>
      )}
    </div>
  );
}

type Decided = 'applied' | 'rejected' | null;

function DecisionButtons({ actionId, actions, onDecided, labels }: { actionId: string; actions: CardActions; onDecided: (d: Decided, msg?: string) => void; labels: [string, string] }) {
  const toast = useUi((s) => s.toast);
  const accept = useAsync();
  const reject = useAsync();
  const go = (decision: 'accept' | 'reject') =>
    (decision === 'accept' ? accept : reject).run(async () => {
      try {
        const r = await actions.decide(actionId, decision);
        if (r.ok) onDecided(r.status === 'rejected' ? 'rejected' : 'applied', r.summary);
        else {
          toast(r.message ?? 'No se pudo aplicar', r.code === 'stale' ? 'info' : 'error');
          if (r.code === 'expired' || r.code === 'not_pending') onDecided('rejected', r.message);
        }
      } catch (e) {
        toast((e as Error).message, 'error');
      }
    });
  return (
    <div className="flex flex-wrap justify-end gap-2">
      <Button variant="secondary" size="sm" loading={reject.busy} disabled={accept.busy} onClick={() => go('reject')}>
        <X className="size-4" aria-hidden /> {labels[1]}
      </Button>
      <Button size="sm" loading={accept.busy} disabled={reject.busy} onClick={() => go('accept')}>
        <Check className="size-4" aria-hidden /> {labels[0]}
      </Button>
    </div>
  );
}

function Conflicts({ items, tz }: { items: Array<{ title: string; start: string; end: string }>; tz: string }) {
  if (!items.length) return null;
  return (
    <div className="mt-2 rounded-xl bg-peach-100/70 p-2.5 text-sm dark:bg-peach-700/20">
      <p className="flex items-center gap-1.5 font-semibold text-peach-700 dark:text-peach-100">
        <AlertTriangle className="size-4" aria-hidden /> Coincide con
      </p>
      <ul className="mt-1 space-y-0.5 text-xs">
        {items.map((c) => (
          <li key={c.start + c.title}>
            {c.title} · {fmtRange(new Date(c.start), new Date(c.end), false, tz)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Outcome({ decided, message }: { decided: Decided; message?: string }) {
  if (!decided) return null;
  return (
    <motion.p initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className={cn('mt-2 flex items-center gap-1.5 text-sm font-semibold', decided === 'applied' ? 'text-mint-700 dark:text-mint-300' : 'text-muted')}>
      {decided === 'applied' ? <CheckCircle2 className="size-4" aria-hidden /> : <X className="size-4" aria-hidden />}
      {message ?? (decided === 'applied' ? 'Aplicado' : 'Descartado')}
    </motion.p>
  );
}

function ConfirmationCardView({ card, actions }: { card: Extract<Card, { kind: 'confirmation' }>; actions: CardActions }) {
  const { tz } = useProfileTz();
  const [decided, setDecided] = useState<Decided>(null);
  const [msg, setMsg] = useState<string>();
  const danger = card.changes.some((c) => c.op === 'delete');
  return (
    <div className={cn(shell, 'border-peach-500/40')}>
      <p className="text-xs font-semibold uppercase tracking-wide text-peach-700 dark:text-peach-100">Necesita tu confirmación</p>
      <p className="font-bold">{card.title}</p>
      <ul className="mt-2 space-y-1.5">
        {card.changes.map((c, i) => (
          <li key={i} className="flex items-start gap-2 text-sm">
            {c.op === 'delete' ? <Trash2 className="mt-0.5 size-4 text-coral-500" aria-hidden /> : c.op === 'create' ? <CalendarPlus className="mt-0.5 size-4 text-accent" aria-hidden /> : <Pencil className="mt-0.5 size-4 text-accent" aria-hidden />}
            <span>
              <span className="font-semibold">{c.label}</span> <span className="text-muted">· {c.detail}</span>
            </span>
          </li>
        ))}
      </ul>
      <Conflicts items={card.conflicts} tz={tz} />
      {decided ? (
        <Outcome decided={decided} message={msg} />
      ) : (
        <div className="mt-3">
          <DecisionButtons
            actionId={card.actionId}
            actions={actions}
            labels={[danger ? 'Eliminar' : 'Confirmar', 'Cancelar']}
            onDecided={(d, m) => {
              setDecided(d);
              setMsg(m);
            }}
          />
        </div>
      )}
    </div>
  );
}

function PlanCardView({ card, actions }: { card: Extract<Card, { kind: 'plan' }>; actions: CardActions }) {
  const { tz } = useProfileTz();
  const [decided, setDecided] = useState<Decided>(null);
  const [msg, setMsg] = useState<string>();
  const byDay = new Map<string, typeof card.blocks>();
  for (const b of card.blocks) {
    const k = dateKeyInZone(new Date(b.start), tz);
    byDay.set(k, [...(byDay.get(k) ?? []), b]);
  }
  const missing = card.totalMinutes - card.plannedMinutes;
  return (
    <div className={cn(shell, 'border-lavender-300/60')}>
      <p className="text-xs font-semibold uppercase tracking-wide text-accent">Propuesta de planificación</p>
      <p className="font-bold">{card.title}</p>
      <p className="text-sm text-muted">
        {formatMinutes(card.plannedMinutes)} en {card.blocks.length} bloque{card.blocks.length === 1 ? '' : 's'}
        {missing > 0 && <span className="text-peach-700 dark:text-peach-100"> · faltan {formatMinutes(missing)} por falta de huecos</span>}
      </p>
      <div className="mt-2 space-y-2">
        {[...byDay.entries()].map(([day, blocks]) => (
          <div key={day}>
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{capitalize(fmtKeyShort(day))}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              {blocks.map((b, i) => (
                <motion.span
                  key={b.start}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.05 }}
                  className="rounded-xl bg-lavender-100 px-2.5 py-1 text-sm font-semibold tabular-nums text-lavender-700 dark:bg-lavender-900/60 dark:text-lavender-200"
                >
                  {fmtTime(new Date(b.start), tz)}–{fmtTime(new Date(b.end), tz)}
                </motion.span>
              ))}
            </div>
          </div>
        ))}
      </div>
      <Conflicts items={card.conflicts} tz={tz} />
      {decided ? (
        <Outcome decided={decided} message={msg} />
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => actions.edit('Cambia el plan: ')}>
            <Pencil className="size-4" aria-hidden /> Modificar
          </Button>
          <DecisionButtons
            actionId={card.actionId}
            actions={actions}
            labels={['Aceptar plan', 'Rechazar']}
            onDecided={(d, m) => {
              setDecided(d);
              setMsg(m);
            }}
          />
        </div>
      )}
    </div>
  );
}

function ErrorCardView({ card, actions }: { card: Extract<Card, { kind: 'error' }>; actions: CardActions }) {
  return (
    <div className={cn(shell, 'border-coral-500/40')}>
      <p className="flex items-center gap-2 text-sm font-semibold text-coral-700 dark:text-coral-100">
        <AlertTriangle className="size-4" aria-hidden /> {card.message}
      </p>
      {card.suggestions.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {card.suggestions.map((s) => (
            <Button key={s} variant="soft" size="sm" onClick={() => actions.edit(s)}>
              {s}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

export function AssistantCard({ card, actions }: { card: Card; actions: CardActions }) {
  switch (card.kind) {
    case 'event':
      return <EventCardView card={card} actions={actions} />;
    case 'task':
      return <TaskCardView card={card} actions={actions} />;
    case 'agenda':
      return <AgendaCardView card={card} />;
    case 'tasks':
      return <TasksCardView card={card} />;
    case 'slots':
      return <SlotsCardView card={card} />;
    case 'confirmation':
      return <ConfirmationCardView card={card} actions={actions} />;
    case 'plan':
      return <PlanCardView card={card} actions={actions} />;
    case 'error':
      return <ErrorCardView card={card} actions={actions} />;
  }
}
