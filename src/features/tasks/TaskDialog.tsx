import { useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarPlus, Plus, Trash2, X } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select, Textarea } from '@/components/ui/Field';
import { Chip } from '@/components/ui/misc';
import { TaskCheck } from '@/components/ui/TaskCheck';
import { useCategories, useTaskMutations } from '@/hooks/useData';
import { useUi } from '@/stores/uiStore';
import { firstError, taskSchema } from '@shared/schemas';
import type { NewTask, Priority, RecurrencePreset, Subtask, Task, TaskStatus } from '@shared/types';
import { PRIORITY_META, RECURRENCE_LABEL, TASK_STATUS_LABEL } from '@shared/constants';
import { uid } from '@/lib/utils/cn';

interface FormState {
  title: string;
  notes: string;
  dueDate: string;
  priority: Priority;
  status: TaskStatus;
  categoryId: string;
  tags: string[];
  estimatedMinutes: string;
  recurrence: RecurrencePreset;
  seriesId: string | null;
  subtasks: Subtask[];
}

function fromTask(src: Partial<NewTask>): FormState {
  return {
    title: src.title ?? '',
    notes: src.notes ?? '',
    dueDate: src.dueDate ?? '',
    priority: src.priority ?? 'medium',
    status: src.status ?? 'pending',
    categoryId: src.categoryId ?? '',
    tags: src.tags ?? [],
    estimatedMinutes: src.estimatedMinutes ? String(src.estimatedMinutes) : '',
    recurrence: src.recurrence ?? 'none',
    seriesId: src.seriesId ?? null,
    subtasks: src.subtasks ?? [],
  };
}

function toNewTask(f: FormState, pendingTag: string): NewTask {
  const est = Number.parseInt(f.estimatedMinutes, 10);
  // Una etiqueta escrita pero sin confirmar con Intro también se guarda.
  const extra = pendingTag.trim().replace(/^#/, '');
  const tags = extra && !f.tags.includes(extra) ? [...f.tags, extra] : f.tags;
  return {
    title: f.title.trim(),
    notes: f.notes.trim() || null,
    dueDate: f.dueDate || null,
    priority: f.priority,
    status: f.status,
    categoryId: f.categoryId || null,
    tags,
    estimatedMinutes: Number.isFinite(est) && est > 0 ? est : null,
    recurrence: f.recurrence,
    // Toda tarea recurrente pertenece a una serie: así sus repeticiones no se duplican.
    seriesId: f.recurrence !== 'none' ? (f.seriesId ?? uid()) : f.seriesId,
    subtasks: f.subtasks.filter((s) => s.title.trim()),
  };
}

export function TaskDialog({
  open,
  task,
  draft,
  onClose,
}: {
  open: boolean;
  task?: Task;
  draft?: Partial<NewTask>;
  onClose: () => void;
}) {
  const { data: categories = [] } = useCategories();
  const { create, update, remove } = useTaskMutations();
  const toast = useUi((s) => s.toast);
  const openEvent = useUi((s) => s.openEvent);

  const [form, setForm] = useState<FormState>(() => fromTask(task ?? draft ?? {}));
  const [tagInput, setTagInput] = useState('');
  const [subInput, setSubInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(fromTask(task ?? draft ?? {}));
    setTagInput('');
    setSubInput('');
    setError(null);
    setConfirmDelete(false);
  }, [open, task, draft]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  function addTag() {
    const t = tagInput.trim().replace(/^#/, '');
    if (t && !form.tags.includes(t)) set('tags', [...form.tags, t]);
    setTagInput('');
  }

  function addSubtask() {
    const t = subInput.trim();
    if (!t) return;
    set('subtasks', [...form.subtasks, { id: uid(), title: t, done: false }]);
    setSubInput('');
  }

  const onEnter = (fn: () => void) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      fn();
    }
  };

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const input = toNewTask(form, tagInput);
    const parsed = taskSchema.safeParse(input);
    if (!parsed.success) {
      setError(firstError(parsed.error));
      return;
    }
    try {
      if (task) {
        const wasCompleted = task.status === 'completed';
        const isCompleted = input.status === 'completed';
        await update.mutateAsync({
          id: task.id,
          patch: {
            ...input,
            completedAt: isCompleted ? (wasCompleted ? task.completedAt : new Date().toISOString()) : null,
          },
        });
        toast('Tarea actualizada', 'success');
      } else {
        await create.mutateAsync({
          ...input,
          completedAt: input.status === 'completed' ? new Date().toISOString() : null,
        });
        toast('Tarea creada', 'success');
      }
      onClose();
    } catch {
      /* aviso ya mostrado */
    }
  }

  async function onDelete() {
    if (!task) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    try {
      await remove.mutateAsync(task.id);
      toast('Tarea eliminada', 'success');
      onClose();
    } catch {
      /* aviso ya mostrado */
    }
  }

  /** Reserva un bloque de trabajo en el calendario vinculado a esta tarea. */
  function scheduleBlock() {
    if (!task) return;
    const minutes = Math.min(task.estimatedMinutes ?? 60, 180);
    const step = 30 * 60000;
    const start = new Date(Math.ceil((Date.now() + 60000) / step) * step);
    const end = new Date(start.getTime() + minutes * 60000);
    onClose();
    openEvent({
      draft: {
        title: task.title,
        taskId: task.id,
        categoryId: task.categoryId,
        start: start.toISOString(),
        end: end.toISOString(),
        flexibility: 'flexible',
        priority: task.priority,
      },
    });
  }

  const doneSubs = form.subtasks.filter((s) => s.done).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={task ? 'Editar tarea' : 'Nueva tarea'}
      size="lg"
      footer={
        <>
          {task && (
            <div className="mr-auto flex gap-2">
              <Button variant="danger" size="sm" onClick={onDelete} disabled={remove.isPending}>
                <Trash2 className="size-4" aria-hidden />
                {confirmDelete ? '¿Seguro? Pulsa otra vez' : 'Eliminar'}
              </Button>
              <Button variant="ghost" size="sm" onClick={scheduleBlock}>
                <CalendarPlus className="size-4" aria-hidden />
                Reservar bloque
              </Button>
            </div>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="task-form" loading={create.isPending || update.isPending}>
            Guardar
          </Button>
        </>
      }
    >
      <form id="task-form" onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Input
          aria-label="Título"
          autoFocus
          placeholder="¿Qué tienes que hacer?"
          value={form.title}
          onChange={(e) => set('title', e.target.value)}
          className="text-lg font-semibold"
        />

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Entrega">
            {(id) => <Input id={id} type="date" value={form.dueDate} onChange={(e) => set('dueDate', e.target.value)} />}
          </Field>
          <Field label="Duración (min)">
            {(id) => (
              <Input
                id={id}
                type="number"
                inputMode="numeric"
                min={1}
                step={15}
                placeholder="60"
                value={form.estimatedMinutes}
                onChange={(e) => set('estimatedMinutes', e.target.value)}
              />
            )}
          </Field>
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
              <Select id={id} value={form.status} onChange={(e) => set('status', e.target.value as TaskStatus)}>
                {(Object.keys(TASK_STATUS_LABEL) as TaskStatus[]).map((s) => (
                  <option key={s} value={s}>
                    {TASK_STATUS_LABEL[s]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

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
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
            Subtareas {form.subtasks.length > 0 && `· ${doneSubs}/${form.subtasks.length}`}
          </p>
          <ul className="flex flex-col gap-1.5">
            <AnimatePresence initial={false}>
              {form.subtasks.map((s) => (
                <motion.li
                  key={s.id}
                  layout
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 8 }}
                  className="flex items-center gap-3 rounded-xl bg-surface-2/60 px-3 py-2"
                >
                  <TaskCheck
                    checked={s.done}
                    label={`Completar ${s.title}`}
                    onToggle={() =>
                      set(
                        'subtasks',
                        form.subtasks.map((x) => (x.id === s.id ? { ...x, done: !x.done } : x)),
                      )
                    }
                  />
                  <span className={s.done ? 'flex-1 text-sm text-muted line-through' : 'flex-1 text-sm'}>{s.title}</span>
                  <button
                    type="button"
                    aria-label={`Quitar ${s.title}`}
                    onClick={() => set('subtasks', form.subtasks.filter((x) => x.id !== s.id))}
                    className="text-muted hover:text-coral-500"
                  >
                    <X className="size-4" />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
          <div className="mt-2 flex gap-2">
            <Input
              aria-label="Nueva subtarea"
              placeholder="Añadir subtarea"
              value={subInput}
              onChange={(e) => setSubInput(e.target.value)}
              onKeyDown={onEnter(addSubtask)}
            />
            <Button variant="soft" size="icon" onClick={addSubtask} aria-label="Añadir subtarea" className="size-11">
              <Plus className="size-4" />
            </Button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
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
          <Field label="Etiquetas" hint="Pulsa Intro para añadir">
            {(id) => (
              <Input
                id={id}
                placeholder="#programación"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={onEnter(addTag)}
                onBlur={addTag}
              />
            )}
          </Field>
        </div>
        {form.recurrence !== 'none' && !form.dueDate && (
          <p className="-mt-2 text-xs text-muted">Pon una fecha de entrega para que se generen las repeticiones.</p>
        )}
        {form.tags.length > 0 && (
          <div className="-mt-1 flex flex-wrap gap-2">
            {form.tags.map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => set('tags', form.tags.filter((x) => x !== t))}
                className="inline-flex items-center gap-1 rounded-full bg-mint-100 px-2.5 py-1 text-xs font-semibold text-mint-700 dark:bg-mint-700/25 dark:text-mint-100"
                aria-label={`Quitar etiqueta ${t}`}
              >
                #{t} <X className="size-3" aria-hidden />
              </button>
            ))}
          </div>
        )}

        <Field label="Notas">
          {(id) => <Textarea id={id} placeholder="Detalles, enlaces…" value={form.notes} onChange={(e) => set('notes', e.target.value)} />}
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
