import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { queryKeys, repository } from '@/data';
import type { CalendarEvent, EventPatch, NewEvent, NewTask, Profile, Task, TaskPatch } from '@shared/types';
import { defaultProfile } from '@shared/constants';
import { dateKeyInZone, environmentTimeZone, isValidTimeZone } from '@shared/time/zoned';
import { planOnComplete, planOnUncomplete } from '@shared/tasks/recurringTasks';
import { todayProgress } from '@shared/tasks/filters';
import { useUi } from '@/stores/uiStore';
import { uid } from '@/lib/utils/cn';
import { logError } from '@/lib/utils/logger';

const errorMessage = (e: unknown) => (e instanceof Error ? e.message : 'Algo ha fallado');

// ---------- Lecturas ----------

export const useCategories = () =>
  useQuery({ queryKey: queryKeys.categories, queryFn: () => repository.listCategories(), staleTime: Infinity });

/** Eventos con posibles ocurrencias en [from, to). Mantiene los datos anteriores al cambiar de rango. */
export const useEventsInRange = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: queryKeys.events(from, to),
    queryFn: () => repository.listEvents({ from, to }),
    placeholderData: keepPreviousData,
    enabled,
  });

export const useTasks = () => useQuery({ queryKey: queryKeys.tasks, queryFn: () => repository.listTasks() });

export const useProfile = () =>
  useQuery({ queryKey: queryKeys.profile, queryFn: () => repository.getProfile(), staleTime: 5 * 60_000 });

/** Perfil (o valores por defecto mientras carga) y su zona horaria IANA validada. */
export function useProfileTz(): { profile: Profile; tz: string; ready: boolean } {
  const { data } = useProfile();
  const profile = data ?? defaultProfile();
  const tz = isValidTimeZone(profile.timezone) ? profile.timezone : environmentTimeZone();
  return { profile, tz, ready: !!data };
}

// ---------- Eventos ----------

function patchEventCaches(qc: QueryClient, fn: (list: CalendarEvent[]) => CalendarEvent[]) {
  qc.setQueriesData<CalendarEvent[]>({ queryKey: queryKeys.eventsAll }, (old) => (old ? fn(old) : old));
}

export function useEventMutations() {
  const qc = useQueryClient();
  const toast = useUi((s) => s.toast);
  const markCreated = useUi((s) => s.markEventCreated);
  const invalidate = () => qc.invalidateQueries({ queryKey: queryKeys.eventsAll });

  const create = useMutation({
    mutationFn: (input: NewEvent) => repository.createEvent({ ...input, id: uid() }),
    onSuccess: (ev) => {
      markCreated(ev.id);
      patchEventCaches(qc, (list) => (list.some((e) => e.id === ev.id) ? list : [...list, ev]));
    },
    onError: (e) => {
      logError('event.create', e);
      toast(errorMessage(e), 'error');
    },
    onSettled: invalidate,
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: EventPatch }) => repository.updateEvent(id, patch),
    // Optimista: arrastrar y soltar se siente instantáneo en todos los rangos en caché.
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: queryKeys.eventsAll });
      const snapshot = qc.getQueriesData<CalendarEvent[]>({ queryKey: queryKeys.eventsAll });
      patchEventCaches(qc, (list) => list.map((e) => (e.id === id ? { ...e, ...patch } : e)));
      return { snapshot };
    },
    onError: (e, _v, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data));
      logError('event.update', e);
      toast(errorMessage(e), 'error');
    },
    onSuccess: (ev) => patchEventCaches(qc, (list) => list.map((e) => (e.id === ev.id ? ev : e))),
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => repository.deleteEvent(id),
    onSuccess: (_r, id) => patchEventCaches(qc, (list) => list.filter((e) => e.id !== id)),
    onError: (e) => {
      logError('event.delete', e);
      toast(errorMessage(e), 'error');
    },
    onSettled: invalidate,
  });

  return { create, update, remove };
}

// ---------- Tareas ----------

export function useTaskMutations() {
  const qc = useQueryClient();
  const toast = useUi((s) => s.toast);
  const celebrate = useUi((s) => s.celebrate);
  const { tz } = useProfileTz();
  const inFlight = useRef(new Set<string>());

  const setTasks = (fn: (old: Task[]) => Task[]) => qc.setQueryData<Task[]>(queryKeys.tasks, (old = []) => fn(old));

  const create = useMutation({
    mutationFn: (input: NewTask) => repository.createTask({ ...input, id: uid() }),
    onSuccess: (t) => setTasks((old) => (old.some((x) => x.id === t.id) ? old : [...old, t])),
    onError: (e) => {
      logError('task.create', e);
      toast(errorMessage(e), 'error');
    },
  });

  const update = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: TaskPatch }) => repository.updateTask(id, patch),
    onMutate: async ({ id, patch }) => {
      await qc.cancelQueries({ queryKey: queryKeys.tasks });
      const prev = qc.getQueryData<Task[]>(queryKeys.tasks);
      setTasks((old) => old.map((t) => (t.id === id ? { ...t, ...patch } : t)));
      return { prev };
    },
    onError: (e, _v, ctx) => {
      if (ctx?.prev) qc.setQueryData(queryKeys.tasks, ctx.prev);
      logError('task.update', e);
      toast(errorMessage(e), 'error');
    },
    onSuccess: (t) => setTasks((old) => old.map((x) => (x.id === t.id ? t : x))),
  });

  const remove = useMutation({
    mutationFn: (id: string) => repository.deleteTask(id),
    onSuccess: (_r, id) => {
      setTasks((old) => old.filter((t) => t.id !== id));
      void qc.invalidateQueries({ queryKey: queryKeys.eventsAll });
    },
    onError: (e) => {
      logError('task.delete', e);
      toast(errorMessage(e), 'error');
    },
  });

  /**
   * Marca/desmarca. Idempotente:
   * - Ignora toques repetidos mientras la operación anterior sigue en curso.
   * - Al completar una recurrente, crea la siguiente repetición solo si no existe (también en BD).
   * - Al desmarcar, retira esa repetición solo si sigue intacta.
   */
  async function toggleComplete(task: Task) {
    if (inFlight.current.has(task.id)) return;
    inFlight.current.add(task.id);
    try {
      const current = qc.getQueryData<Task[]>(queryKeys.tasks)?.find((t) => t.id === task.id) ?? task;
      const completing = current.status !== 'completed';
      try {
        await update.mutateAsync({
          id: current.id,
          patch: completing
            ? { status: 'completed', completedAt: new Date().toISOString() }
            : { status: 'pending', completedAt: null },
        });
      } catch {
        return; // el aviso ya lo muestra la mutación y el estado se ha revertido
      }
      const all = qc.getQueryData<Task[]>(queryKeys.tasks) ?? [];

      if (completing) {
        const plan = planOnComplete(current, all, uid);
        if (plan.create) {
          const { task: next } = await repository.ensureTaskOccurrence(plan.create);
          setTasks((old) => (old.some((x) => x.id === next.id) ? old : [...old, next]));
        }
        const { done, total } = todayProgress(qc.getQueryData<Task[]>(queryKeys.tasks) ?? [], dateKeyInZone(new Date(), tz));
        if (total > 0 && done === total) celebrate();
      } else {
        const plan = planOnUncomplete(current, all);
        for (const id of plan.deleteIds) {
          await repository.deleteTask(id);
          setTasks((old) => old.filter((x) => x.id !== id));
        }
      }
    } catch (e) {
      logError('task.toggle', e);
      toast(errorMessage(e), 'error');
      void qc.invalidateQueries({ queryKey: queryKeys.tasks });
    } finally {
      inFlight.current.delete(task.id);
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
    onError: (e) => {
      logError('profile.update', e);
      toast(errorMessage(e), 'error');
    },
  });
}
