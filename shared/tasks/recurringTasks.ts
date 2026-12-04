// Reglas de las tareas recurrentes. Puras e idempotentes: dado el mismo estado,
// devuelven siempre el mismo plan. La base de datos refuerza la unicidad con
// UNIQUE (user_id, series_id, due_date), así que ni dos dispositivos a la vez
// pueden crear la misma repetición.

import type { NewTask, Task } from '../types.ts';
import { nextDueDate } from '../time/recurrence.ts';

export function seriesIdOf(task: Pick<Task, 'id' | 'seriesId'>): string {
  return task.seriesId ?? task.id;
}

/** Una repetición está "intacta" si nadie la ha tocado desde que se generó. */
export function isPristineOccurrence(t: Task): boolean {
  return t.status === 'pending' && t.createdAt === t.updatedAt && t.subtasks.every((s) => !s.done);
}

export interface CompletionPlan {
  /** Repetición a crear (o null si no procede / ya existe). */
  create: (NewTask & { seriesId: string; dueDate: string }) | null;
}

/**
 * Qué hacer al completar `task`. Crea la siguiente repetición solo si:
 * - la tarea es recurrente y tiene fecha,
 * - no existe ya ninguna tarea de la serie en esa fecha (sea cual sea su estado).
 */
export function planOnComplete(task: Task, allTasks: Task[], newSubtaskId: () => string): CompletionPlan {
  if (task.recurrence === 'none' || !task.dueDate) return { create: null };
  const next = nextDueDate(task.dueDate, task.recurrence);
  if (!next) return { create: null };
  const series = seriesIdOf(task);
  const exists = allTasks.some((t) => t.id !== task.id && seriesIdOf(t) === series && t.dueDate === next);
  if (exists) return { create: null };
  return {
    create: {
      title: task.title,
      notes: task.notes,
      dueDate: next,
      priority: task.priority,
      status: 'pending',
      categoryId: task.categoryId,
      tags: [...task.tags],
      estimatedMinutes: task.estimatedMinutes,
      recurrence: task.recurrence,
      seriesId: series,
      subtasks: task.subtasks.map((s) => ({ id: newSubtaskId(), title: s.title, done: false })),
    },
  };
}

export interface UncompletePlan {
  /** Repeticiones generadas que se pueden quitar sin perder nada del usuario. */
  deleteIds: string[];
}

/**
 * Qué hacer al desmarcar `task`. Solo se elimina la repetición siguiente si sigue intacta
 * (pendiente, sin editar y sin subtareas hechas). Nunca se tocan repeticiones editadas o completadas.
 */
export function planOnUncomplete(task: Task, allTasks: Task[]): UncompletePlan {
  if (task.recurrence === 'none' || !task.dueDate) return { deleteIds: [] };
  const next = nextDueDate(task.dueDate, task.recurrence);
  if (!next) return { deleteIds: [] };
  const series = seriesIdOf(task);
  const deleteIds = allTasks
    .filter((t) => t.id !== task.id && seriesIdOf(t) === series && t.dueDate === next && isPristineOccurrence(t))
    .map((t) => t.id);
  return { deleteIds };
}
