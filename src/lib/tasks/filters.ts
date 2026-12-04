import type { Task } from '@/types/domain';
import { PRIORITY_META } from '@/lib/constants';

export type TaskView = 'today' | 'upcoming' | 'overdue' | 'inbox' | 'nodate' | 'completed';

export const TASK_VIEWS: Array<{ id: TaskView; label: string }> = [
  { id: 'today', label: 'Hoy' },
  { id: 'upcoming', label: 'Próximas' },
  { id: 'overdue', label: 'Atrasadas' },
  { id: 'inbox', label: 'Bandeja' },
  { id: 'nodate', label: 'Sin fecha' },
  { id: 'completed', label: 'Completadas' },
];

export function isOpen(t: Task): boolean {
  return t.status === 'pending' || t.status === 'in_progress' || t.status === 'postponed';
}

export function matchesView(t: Task, view: TaskView, todayKey: string): boolean {
  switch (view) {
    case 'today':
      return isOpen(t) && t.dueDate === todayKey;
    case 'upcoming':
      return isOpen(t) && !!t.dueDate && t.dueDate > todayKey;
    case 'overdue':
      return isOpen(t) && !!t.dueDate && t.dueDate < todayKey;
    case 'inbox':
      return isOpen(t) && !t.dueDate && !t.categoryId;
    case 'nodate':
      return isOpen(t) && !t.dueDate;
    case 'completed':
      return t.status === 'completed';
  }
}

export function sortTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => {
    const pa = PRIORITY_META[a.priority].weight;
    const pb = PRIORITY_META[b.priority].weight;
    if (pa !== pb) return pb - pa;
    if (a.dueDate !== b.dueDate) {
      if (!a.dueDate) return 1;
      if (!b.dueDate) return -1;
      return a.dueDate < b.dueDate ? -1 : 1;
    }
    return a.createdAt < b.createdAt ? -1 : 1;
  });
}

export function sortCompleted(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => ((a.completedAt ?? '') < (b.completedAt ?? '') ? 1 : -1));
}

export function filterTasks(tasks: Task[], view: TaskView, todayKey: string): Task[] {
  const list = tasks.filter((t) => matchesView(t, view, todayKey));
  return view === 'completed' ? sortCompleted(list) : sortTasks(list);
}

/** Tareas con fecha de hoy que cuentan para el progreso diario (excluye canceladas). */
export function todayProgress(tasks: Task[], todayKey: string): { done: number; total: number } {
  const todays = tasks.filter((t) => t.dueDate === todayKey && t.status !== 'cancelled');
  return { done: todays.filter((t) => t.status === 'completed').length, total: todays.length };
}
