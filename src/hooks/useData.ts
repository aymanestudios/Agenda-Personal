import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys, repository } from '@/data';
import type { CalendarEvent, EventPatch, NewEvent, NewTask, Profile, Task, TaskPatch } from '@/types/domain';
import { useUi } from '@/stores/uiStore';
import { nextDueDate } from '@/lib/time/recurrence';
import { todayProgress } from '@/lib/tasks/filters';
import { toDateKey } from '@/lib/time/dateKeys';
import { uid } from '@/lib/utils/cn';

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Algo ha fallado');

// ---------- Lecturas ----------

export const useCategories = () =>
  useQuery({ queryKey: queryKeys.categories, queryFn: () => repository.listCategories(), staleTime: Infinity });

export const useEvents = () => useQuery({ queryKey: queryKeys.events, queryFn: () => repository.listEvents() });

export const useTasks = () => useQuery({ queryKey: queryKeys.tasks, queryFn: () => repository.listTasks() });

export const useProfile = () =>
  useQuery({ queryKey: queryKeys.profile, queryFn: () => repository.getProfile(), staleTime: 5 * 60_000 });

// ---------- Eventos ----------

export function useEventMutations() {
  const qc = useQueryClient();
  const toast = useUi((s) => s.toast);

  const create = useMutation({
    mutationFn: (input: NewEvent) => repository.createEvent(input),
    onSuccess: (ev) => qc.setQueryData<CalendarEvent[]>(queryKeys.events, (old = []) => [...old, ev]),
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: EventPatch }) => repository.updateEvent(id, patch),
    // Actualización optimista: arrastrar y soltar se siente instantáneo.
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: queryKeys.events });
      const prev = qc.getQueryData<CalendarEvent[]>(queryKeys.events);
      qc.setQueryData<CalendarEvent[]>(queryKeys.events, (old = []) =>
        old.map((e) => (e.id === id ? { ...e, ...patch } : e)),
      );
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.events, ctx.prev);
      toast(errorMessage(e), 'error');
    },
    onSuccess: (ev) =>
      qc.setQueryData<CalendarEvent[]>(queryKeys.events, (old = []) => old.map((e) => (e.id === ev.id ? ev : e))),
  });

  const remove = useMutation({
    mutationFn: (id: string) => repository.deleteEvent(id),
    onSuccess: (_r, id) =>
      qc.setQueryData<CalendarEvent[]>(queryKeys.events, (old = []) => old.filter((e) => e.id !== id)),
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  return { create, update, remove };
}

// ---------- Tareas ----------

export function useTaskMutations() {
  const qc = useQueryClient();
  const toast = useUi((s) => s.toast);
  const celebrate = useUi((s) => s.celebrate);

  const create = useMutation({
    mutationFn: (input: NewTask) => repository.createTask(input),
    onSuccess: (t) => qc.setQueryData<Task[]>(queryKeys.tasks, (old = []) => [...old, t]),
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TaskPatch }) => repository.updateTask(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: queryKeys.tasks });
      const prev = qc.getQueryData<Task[]>(queryKeys.tasks);
      qc.setQueryData<Task[]>(queryKeys.tasks, (old = []) => old.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.tasks, ctx.prev);
      toast(errorMessage(e), 'error');
    },
    onSuccess: (t) => qc.setQueryData<Task[]>(queryKeys.tasks, (old = []) => old.map((x) => (x.id === t.id ? t : x))),
  });

  const remove = useMutation({
    mutationFn: (id: string) => repository.deleteTask(id),
    onSuccess: (_r, id) => {
      qc.setQueryData<Task[]>(queryKeys.tasks, (old = []) => old.filter((t) => t.id !== id));
      void qc.invalidateQueries({ queryKey: queryKeys.events });
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });

  /** Marca/desmarca. Si es recurrente, crea la siguiente repetición. Celebra si se cierra el día. */
  async function toggleComplete(task: Task) {
    try {
      await toggleCompleteUnsafe(task);
    } catch {
      // El error ya se ha mostrado en un aviso (onError).
    }
  }

  async function toggleCompleteUnsafe(task: Task) {
    const completing = task.status !== 'completed';
    await update.mutateAsync({
      id: task.id,
      patch: completing
        ? { status: 'completed', completedAt: new Date().toISOString() }
        : { status: 'pending', completedAt: null },
    });

    if (completing && task.recurrence !== 'none' && task.dueDate) {
      const next = nextDueDate(task.dueDate, task.recurrence);
      if (next) {
        await create.mutateAsync({
          title: task.title,
          notes: task.notes,
          dueDate: next,
          priority: task.priority,
          status: 'pending',
          categoryId: task.categoryId,
          tags: task.tags,
          estimatedMinutes: task.estimatedMinutes,
          recurrence: task.recurrence,
          subtasks: task.subtasks.map((s) => ({ ...s, id: uid(), done: false })),
        });
      }
    }

    if (completing) {
      const all = qc.getQueryData<Task[]>(queryKeys.tasks) ?? [];
      const { done, total } = todayProgress(all, toDateKey(new Date()));
      if (total > 0 && done === total) celebrate();
    }
  }

  return { create, update, remove, toggleComplete };
}

// ---------- Perfil ----------

export function useUpdateProfile() {
  const qc = useQueryClient();
  const toast = useUi((s) => s.toast);
  return useMutation({
    mutationFn: (patch: Partial<Profile>) => repository.updateProfile(patch),
    onSuccess: (p) => {
      qc.setQueryData(queryKeys.profile, p);
      toast('Preferencias guardadas', 'success');
    },
    onError: (e) => toast(errorMessage(e), 'error'),
  });
}
