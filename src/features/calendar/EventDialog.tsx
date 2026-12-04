import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Copy, Repeat, Trash2 } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Switch, Textarea } from '@/components/ui/Field';
import { Chip } from '@/components/ui/misc';
import { useCategories, useEventMutations, useEventsInRange, useProfileTz, useTasks } from '@/hooks/useData';
import { useUi } from '@/stores/uiStore';
import { eventSchema, firstError } from '@shared/schemas';
import type { CalendarEvent, EventStatus, Flexibility, NewEvent, Priority, RecurrencePreset } from '@shared/types';
import {
  EVENT_STATUS_LABEL,
  FLEXIBILITY_LABEL,
  PRIORITY_META,
  RECURRENCE_LABEL,
  REMINDER_OPTIONS,
  SWATCHES,
} from '@shared/constants';
import { addDaysToKey, allDayIsoToKey, allDayKeyToIso, diffDaysBetweenKeys, isDateKey, isTimeString } from '@shared/time/dateKeys';
import { dateKeyInZone, instantAt, timeInZone } from '@shared/time/zoned';
import { queryRangeForDays } from '@shared/time/agenda';
import { presetToRule, ruleToPreset } from '@shared/time/recurrence';
import { findConflicts } from '@shared/time/conflicts';
import { fmtRange } from '@/lib/time/format';
import { isOpen } from '@shared/tasks/filters';
import { cn } from '@/lib/utils/cn';

interface FormState {
  title: string;
  description: string;
  allDay: boolean;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  categoryId: string;
  color: string;
  priority: Priority;
  location: string;
  reminders: number[];
  recurrence: RecurrencePreset;
  recurrenceUntil: string;
  status: EventStatus;
  flexibility: Flexibility;
  taskId: string;
}

/** Próximo múltiplo de `stepMinutes` a partir de ahora (instante real). */
function roundedNow(stepMinutes: number): Date {
  const step = stepMinutes * 60000;
  return new Date(Math.ceil((Date.now() + 60000) / step) * step);
}

/** Convierte un evento (o borrador) en campos de formulario, en la zona del perfil. */
function fromEvent(src: Partial<NewEvent>, slotMinutes: number, tz: string): FormState {
  const allDay = src.allDay ?? false;
  let startDate: string;
  let endDate: string;
  let startTime: string;
  let endTime: string;
  if (allDay && src.start && src.end) {
    // Día completo: fecha flotante; el fin es exclusivo, mostramos el último día incluido.
    startDate = allDayIsoToKey(src.start);
    endDate = addDaysToKey(allDayIsoToKey(src.end), -1);
    startTime = '09:00';
    endTime = '10:00';
  } else {
    const start = src.start ? new Date(src.start) : roundedNow(slotMinutes);
    const end = src.end ? new Date(src.end) : new Date(start.getTime() + 60 * 60000);
    startDate = dateKeyInZone(start, tz);
    startTime = timeInZone(start, tz);
    endDate = dateKeyInZone(end, tz);
    endTime = timeInZone(end, tz);
  }
  return {
    title: src.title ?? '',
    description: src.description ?? '',
    allDay,
    startDate,
    startTime,
    endDate: endDate < startDate ? startDate : endDate,
    endTime,
    categoryId: src.categoryId ?? '',
    color: src.color ?? '',
    priority: src.priority ?? 'medium',
    location: src.location ?? '',
    reminders: src.reminders ?? [15],
    recurrence: ruleToPreset(src.recurrenceRule ?? null),
    recurrenceUntil: src.recurrenceUntil ?? '',
    status: src.status ?? 'confirmed',
    flexibility: src.flexibility ?? 'fixed',
    taskId: src.taskId ?? '',
  };
}

/** Instantes reales del formulario. Día completo → fechas flotantes (00:00 UTC). */
function toRange(f: FormState, tz: string): { start: Date; end: Date } | null {
  if (!isDateKey(f.startDate) || !isDateKey(f.endDate)) return null;
  if (f.allDay) {
    return { start: new Date(allDayKeyToIso(f.startDate)), end: new Date(allDayKeyToIso(addDaysToKey(f.endDate, 1))) };
  }
  if (!isTimeString(f.startTime) || !isTimeString(f.endTime)) return null;
  return { start: instantAt(f.startDate, f.startTime, tz), end: instantAt(f.endDate, f.endTime, tz) };
}

function toNewEvent(f: FormState, tz: string, keepTz?: string): NewEvent | null {
  const r = toRange(f, tz);
  if (!r) return null;
  return {
    title: f.title.trim(),
    description: f.description.trim() || null,
    start: r.start.toISOString(),
    end: r.end.toISOString(),
    allDay: f.allDay,
    categoryId: f.categoryId || null,
    color: f.color || null,
    priority: f.priority,
    location: f.location.trim() || null,
    reminders: [...f.reminders].sort((a, b) => a - b),
    recurrenceRule: presetToRule(f.recurrence),
    recurrenceUntil: f.recurrence !== 'none' && f.recurrenceUntil ? f.recurrenceUntil : null,
    status: f.status,
    flexibility: f.flexibility,
    taskId: f.taskId || null,
    // La zona con la que se editan las horas pasa a ser la del evento (sus repeticiones la usarán).
    timezone: f.allDay && keepTz ? keepTz : tz,
  };
}

export function EventDialog({
  open,
  event,
  draft,
  onClose,
}: {
  open: boolean;
  event?: CalendarEvent;
  draft?: Partial<NewEvent>;
  onClose: () => void;
}) {
  const { data: categories = [] } = useCategories();
  const { data: tasks = [] } = useTasks();
  const { profile, tz } = useProfileTz();
  const { create, update, remove } = useEventMutations();
  const toast = useUi((s) => s.toast);
  const slot = profile.slotMinutes;

  const [form, setForm] = useState<FormState>(() => fromEvent(event ?? draft ?? {}, slot, tz));
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(fromEvent(event ?? draft ?? {}, slot, tz));
    setError(null);
    setConfirmDelete(false);
    // Solo al abrir con otro origen; `slot`/`tz` no deben resetear un formulario en edición.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, event, draft]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  /** Al cambiar la hora de inicio se conserva la duración. */
  function setStartTime(value: string) {
    setForm((f) => {
      const prev = toRange(f, tz);
      if (!prev || !isTimeString(value)) return { ...f, startTime: value };
      const duration = Math.max(prev.end.getTime() - prev.start.getTime(), slot * 60000);
      const start = instantAt(f.startDate, value, tz);
      const end = new Date(start.getTime() + duration);
      return { ...f, startTime: value, endDate: dateKeyInZone(end, tz), endTime: timeInZone(end, tz) };
    });
  }

  /** Al cambiar el día de inicio, el fin se desplaza los mismos días. */
  function setStartDate(value: string) {
    setForm((f) => {
      if (!isDateKey(value) || !isDateKey(f.startDate)) return { ...f, startDate: value };
      const delta = diffDaysBetweenKeys(f.startDate, value);
      return { ...f, startDate: value, endDate: addDaysToKey(f.endDate, delta) };
    });
  }

  const range = useMemo(() => toRange(form, tz), [form, tz]);

  // Eventos de alrededor del día elegido, para detectar solapes (consulta por rango, en caché).
  const around = useMemo(() => {
    const k = isDateKey(form.startDate) ? form.startDate : dateKeyInZone(new Date(), tz);
    return queryRangeForDays(k, addDaysToKey(isDateKey(form.endDate) ? form.endDate : k, 1), tz, 1);
  }, [form.startDate, form.endDate, tz]);
  const { data: nearby = [] } = useEventsInRange(around.from, around.to, open);

  const conflicts = useMemo(() => {
    if (!open || !range || form.status === 'cancelled') return [];
    return findConflicts({ id: event?.id, start: range.start, end: range.end, allDay: form.allDay }, nearby, tz);
  }, [open, range, form.allDay, form.status, nearby, event?.id, tz]);

  const category = categories.find((c) => c.id === form.categoryId);
  const accent = form.color || category?.color || SWATCHES[0];
  const linkableTasks = tasks.filter((t) => isOpen(t) || t.id === form.taskId);
  const busy = create.isPending || update.isPending || remove.isPending;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const input = toNewEvent(form, tz, event?.timezone);
    if (!input) {
      setError('Revisa las fechas y horas');
      return;
    }
    const parsed = eventSchema.safeParse(input);
    if (!parsed.success) {
      setError(firstError(parsed.error));
      return;
    }
    try {
      if (event) {
        await update.mutateAsync({ id: event.id, patch: input });
        toast('Evento actualizado', 'success');
      } else {
        await create.mutateAsync(input);
        toast(conflicts.length ? 'Evento creado (se solapa con otro)' : 'Evento creado', conflicts.length ? 'warning' : 'success');
      }
      onClose();
    } catch {
      /* el aviso de error lo muestra la mutación */
    }
  }

  async function onDuplicate() {
    if (!event) return;
    try {
      const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = event;
      await create.mutateAsync(rest);
      toast('Evento duplicado', 'success');
      onClose();
    } catch {
      /* aviso ya mostrado */
    }
  }

  async function onDelete() {
    if (!event) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await remove.mutateAsync(event.id);
      toast('Evento eliminado', 'success');
      onClose();
    } catch {
      /* aviso ya mostrado */
    }
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={event ? 'Editar evento' : 'Nuevo evento'}
      description={range ? `${fmtRange(range.start, range.end, form.allDay, tz)} · ${tz}` : undefined}
      size="lg"
      footer={
        <>
          {event && (
            <div className="mr-auto flex gap-2">
              <Button variant="danger" size="sm" onClick={onDelete} disabled={busy}>
                <Trash2 className="size-4" aria-hidden />
                {confirmDelete ? '¿Seguro? Pulsa otra vez' : 'Eliminar'}
              </Button>
              <Button variant="ghost" size="sm" onClick={onDuplicate} disabled={busy}>
                <Copy className="size-4" aria-hidden />
                Duplicar
              </Button>
            </div>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="event-form" loading={create.isPending || update.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="event-form" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <div className="flex items-center gap-3">
          <span className="h-10 w-1.5 shrink-0 rounded-full transition-colors" style={{ background: accent }} aria-hidden />
          <Input
            aria-label="Título"
            autoFocus
            placeholder="¿Qué vas a hacer?"
            value={form.title}
            onChange={(e) => set('title', e.target.value)}
            className="text-lg font-semibold"
          />
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Switch checked={form.allDay} onChange={(v) => set('allDay', v)} label="Todo el día" />
          <Switch
            checked={form.flexibility === 'flexible'}
            onChange={(v) => set('flexibility', v ? 'flexible' : 'fixed')}
            label={`Horario ${FLEXIBILITY_LABEL[form.flexibility].toLowerCase()}`}
          />
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Inicio">
            {(id) => <Input id={id} type="date" value={form.startDate} onChange={(e) => setStartDate(e.target.value)} />}
          </Field>
          {!form.allDay && (
            <Field label="Hora">
              {(id) => (
                <Input id={id} type="time" step={slot * 60} value={form.startTime} onChange={(e) => setStartTime(e.target.value)} />
              )}
            </Field>
          )}
          <Field label="Fin">
            {(id) => <Input id={id} type="date" value={form.endDate} onChange={(e) => set('endDate', e.target.value)} />}
          </Field>
          {!form.allDay && (
            <Field label="Hora">
              {(id) => (
                <Input id={id} type="time" step={slot * 60} value={form.endTime} onChange={(e) => set('endTime', e.target.value)} />
              )}
            </Field>
          )}
        </div>

        <AnimatePresence>
          {conflicts.length > 0 && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div className="flex gap-3 rounded-2xl bg-peach-100 p-3 text-sm text-peach-700 dark:bg-peach-700/20 dark:text-peach-100">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  <p className="font-semibold">Se solapa con {conflicts.length === 1 ? 'otro evento' : `${conflicts.length} eventos`}</p>
                  <p className="opacity-90">{conflicts.slice(0, 3).map((c) => c.title).join(' · ')}</p>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Categoría</p>
          <div className="flex flex-wrap gap-2">
            <Chip active={!form.categoryId} onClick={() => set('categoryId', '')}>
              Ninguna
            </Chip>
            {categories.map((c) => (
              <Chip key={c.id} active={form.categoryId === c.id} color={c.color} onClick={() => set('categoryId', c.id)}>
                {c.name}
              </Chip>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Color</p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => set('color', '')}
              className={cn(
                'h-8 rounded-full border px-3 text-xs font-semibold',
                !form.color ? 'border-lavender-500 text-accent' : 'border-line text-muted',
              )}
            >
              De la categoría
            </button>
            {SWATCHES.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Color ${c}`}
                aria-pressed={form.color === c}
                onClick={() => set('color', c)}
                className={cn(
                  'size-8 rounded-full ring-offset-2 ring-offset-surface transition-transform hover:scale-110',
                  form.color === c && 'ring-2 ring-lavender-500',
                )}
                style={{ background: c }}
              />
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Field label="Prioridad">
            {(id) => (
              <Select id={id} value={form.priority} onChange={(e) => set('priority', e.target.value as Priority)}>
                {(Object.keys(PRIORITY_META) as Priority[]).map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_META[p].label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Estado">
            {(id) => (
              <Select id={id} value={form.status} onChange={(e) => set('status', e.target.value as EventStatus)}>
                {(Object.keys(EVENT_STATUS_LABEL) as EventStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {EVENT_STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Repetición">
            {(id) => (
              <Select id={id} value={form.recurrence} onChange={(e) => set('recurrence', e.target.value as RecurrencePreset)}>
                {(Object.keys(RECURRENCE_LABEL) as RecurrencePreset[]).map((r) => (
                  <option key={r} value={r}>
                    {RECURRENCE_LABEL[r]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        {form.recurrence !== 'none' && (
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Repetir hasta (opcional)" className="w-48">
              {(id) => (
                <Input id={id} type="date" value={form.recurrenceUntil} onChange={(e) => set('recurrenceUntil', e.target.value)} />
              )}
            </Field>
            <p className="flex items-center gap-1.5 pb-3 text-xs text-muted">
              <Repeat className="size-3.5" aria-hidden />
              Los cambios se aplican a toda la serie.
            </p>
          </div>
        )}

        <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Recordatorios</p>
          <div className="flex flex-wrap gap-2">
            {REMINDER_OPTIONS.map((r) => {
              const active = form.reminders.includes(r.minutes);
              return (
                <Chip
                  key={r.minutes}
                  active={active}
                  onClick={() =>
                    set('reminders', active ? form.reminders.filter((m) => m !== r.minutes) : [...form.reminders, r.minutes])
                  }
                >
                  {r.label}
                </Chip>
              );
            })}
          </div>
          <p className="mt-1.5 text-xs text-muted">
            Se guardan con el evento. Las notificaciones push se activarán en la Fase 4.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Ubicación">
            {(id) => (
              <Input id={id} placeholder="Opcional" value={form.location} onChange={(e) => set('location', e.target.value)} />
            )}
          </Field>
          <Field label="Tarea vinculada">
            {(id) => (
              <Select id={id} value={form.taskId} onChange={(e) => set('taskId', e.target.value)}>
                <option value="">Ninguna</option>
                {linkableTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <Field label="Descripción">
          {(id) => (
            <Textarea id={id} placeholder="Notas, enlaces…" value={form.description} onChange={(e) => set('description', e.target.value)} />
          )}
        </Field>

        {error && (
          <p role="alert" className="text-sm font-medium text-coral-700 dark:text-coral-500">
            {error}
          </p>
        )}
      </form>
    </Modal>
  );
}
