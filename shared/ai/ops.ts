// Operaciones de escritura del asistente. Toda modificación pasa por aquí para que:
// - se ejecute contra el Repository (las mismas reglas que la app; en Supabase, con RLS),
// - quede su operación inversa para deshacer,
// - un fallo a mitad de varias operaciones se informe con precisión (qué se hizo y qué no).
import type { CalendarEvent, EventPatch, NewEvent, NewTask, Task, TaskPatch } from '../types.ts';
import type { Repository } from '../data/repository.ts';
import { planOnComplete, planOnUncomplete } from '../tasks/recurringTasks.ts';

export type Op =
  | { op: 'create_event'; id: string; data: NewEvent }
  | { op: 'update_event'; id: string; patch: EventPatch }
  | { op: 'delete_event'; id: string }
  | { op: 'create_task'; id: string; data: NewTask }
  | { op: 'update_task'; id: string; patch: TaskPatch }
  | { op: 'delete_task'; id: string }
  | { op: 'complete_task'; id: string; completed: boolean };

export interface OpResult {
  op: Op;
  ok: boolean;
  event?: CalendarEvent;
  task?: Task;
  error?: string;
}

export interface ExecResult {
  results: OpResult[];
  /** Operaciones que deshacen lo que SÍ se aplicó, en orden de ejecución. */
  undo: Op[];
  touched: { events: boolean; tasks: boolean };
  allOk: boolean;
}

const EVENT_KEYS: Array<keyof NewEvent> = [
  'title', 'description', 'start', 'end', 'allDay', 'categoryId', 'color', 'priority', 'location', 'reminders',
  'recurrenceRule', 'recurrenceUntil', 'status', 'flexibility', 'taskId', 'timezone',
];

function eventData(e: CalendarEvent): NewEvent {
  const out = {} as Record<string, unknown>;
  for (const k of EVENT_KEYS) out[k] = e[k];
  return out as unknown as NewEvent;
}

function taskData(t: Task): NewTask {
  const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = t;
  return rest;
}

function pick<T extends object>(obj: T, keys: string[]): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const k of keys) out[k] = (obj as Record<string, unknown>)[k];
  return out as Partial<T>;
}

async function findEvent(repo: Repository, id: string): Promise<CalendarEvent | null> {
  if (repo.getEvent) return repo.getEvent(id);
  const all = await repo.listEvents({ from: '1970-01-01T00:00:00.000Z', to: '2100-01-01T00:00:00.000Z' });
  return all.find((e) => e.id === id) ?? null;
}

async function findTask(repo: Repository, id: string): Promise<{ task: Task | null; all: Task[] }> {
  const all = await repo.listTasks();
  return { task: all.find((t) => t.id === id) ?? null, all };
}

export async function getEventById(repo: Repository, id: string) {
  return findEvent(repo, id);
}

export async function executeOps(repo: Repository, ops: Op[], newId: () => string): Promise<ExecResult> {
  const results: OpResult[] = [];
  const undo: Op[] = [];
  const touched = { events: false, tasks: false };
  for (const op of ops) {
    try {
      switch (op.op) {
        case 'create_event': {
          const ev = await repo.createEvent({ ...op.data, id: op.id });
          undo.push({ op: 'delete_event', id: ev.id });
          results.push({ op, ok: true, event: ev });
          touched.events = true;
          break;
        }
        case 'update_event': {
          const prev = await findEvent(repo, op.id);
          if (!prev) throw new Error('El evento ya no existe');
          const ev = await repo.updateEvent(op.id, op.patch);
          undo.push({ op: 'update_event', id: op.id, patch: pick(prev, Object.keys(op.patch)) as EventPatch });
          results.push({ op, ok: true, event: ev });
          touched.events = true;
          break;
        }
        case 'delete_event': {
          const prev = await findEvent(repo, op.id);
          if (!prev) throw new Error('El evento ya no existe');
          await repo.deleteEvent(op.id);
          undo.push({ op: 'create_event', id: prev.id, data: eventData(prev) });
          results.push({ op, ok: true, event: prev });
          touched.events = true;
          break;
        }
        case 'create_task': {
          const t = await repo.createTask({ ...op.data, id: op.id });
          undo.push({ op: 'delete_task', id: t.id });
          results.push({ op, ok: true, task: t });
          touched.tasks = true;
          break;
        }
        case 'update_task': {
          const { task: prev } = await findTask(repo, op.id);
          if (!prev) throw new Error('La tarea ya no existe');
          const t = await repo.updateTask(op.id, op.patch);
          undo.push({ op: 'update_task', id: op.id, patch: pick(prev, Object.keys(op.patch)) as TaskPatch });
          results.push({ op, ok: true, task: t });
          touched.tasks = true;
          break;
        }
        case 'delete_task': {
          const { task: prev } = await findTask(repo, op.id);
          if (!prev) throw new Error('La tarea ya no existe');
          await repo.deleteTask(op.id);
          undo.push({ op: 'create_task', id: prev.id, data: taskData(prev) });
          results.push({ op, ok: true, task: prev });
          touched.tasks = true;
          break;
        }
        case 'complete_task': {
          const { task: prev, all } = await findTask(repo, op.id);
          if (!prev) throw new Error('La tarea ya no existe');
          const isDone = prev.status === 'completed';
          if (isDone === op.completed) {
            results.push({ op, ok: true, task: prev }); // ya estaba así: idempotente
            break;
          }
          // Mismas reglas que la app (useTaskMutations.toggleComplete): sin duplicar repeticiones.
          const t = await repo.updateTask(op.id, {
            status: op.completed ? 'completed' : 'pending',
            completedAt: op.completed ? new Date().toISOString() : null,
          });
          if (op.completed) {
            const plan = planOnComplete(prev, all, newId);
            if (plan.create) await repo.ensureTaskOccurrence(plan.create);
          } else {
            for (const id of planOnUncomplete(prev, all).deleteIds) await repo.deleteTask(id);
          }
          undo.push({ op: 'complete_task', id: op.id, completed: !op.completed });
          results.push({ op, ok: true, task: t });
          touched.tasks = true;
          break;
        }
      }
    } catch (err) {
      results.push({ op, ok: false, error: err instanceof Error ? err.message : 'Error' });
    }
  }
  return { results, undo, touched, allOk: results.every((r) => r.ok) };
}

/** Para deshacer: las inversas se aplican en orden contrario. */
export function reverseOps(undo: Op[]): Op[] {
  return [...undo].reverse();
}
