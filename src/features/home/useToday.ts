import { useMemo } from 'react';
import { useEvents, useProfile, useTasks } from '@/hooks/useData';
import { useNow } from '@/hooks/useNow';
import { defaultProfile } from '@/lib/constants';
import { agendaBetween, agendaForDay, awakeWindow, freeSlotsForDay, plannedMinutesForDay } from '@/lib/time/agenda';
import { addLocalDays, startOfLocalDay, toDateKey } from '@/lib/time/dateKeys';
import { getDayPeriod, greetingFor } from '@/lib/time/dayPeriod';
import { filterTasks, todayProgress } from '@/lib/tasks/filters';
import { totalMinutes } from '@/lib/time/slots';

/** Todo lo que necesita la pantalla de inicio, calculado localmente (sin IA). */
export function useToday() {
  const now = useNow(30_000);
  const events = useEvents();
  const tasks = useTasks();
  const profileQ = useProfile();
  const profile = profileQ.data ?? defaultProfile();

  const data = useMemo(() => {
    const evs = events.data ?? [];
    const tks = tasks.data ?? [];
    const today = startOfLocalDay(now);
    const todayKey = toDateKey(now);
    const period = getDayPeriod(now);

    const agenda = agendaForDay(evs, today);
    const timed = agenda.filter((i) => !i.event.allDay);
    const current = timed.find((i) => i.start <= now && i.end > now) ?? null;
    const upcoming = agendaBetween(evs, now, addLocalDays(today, 8)).filter((i) => !i.event.allDay && i.start > now);
    const next = upcoming[0] ?? null;

    const free = freeSlotsForDay(evs, today, profile, now, 15);
    const freeMinutes = totalMinutes(free);
    const awake = awakeWindow(today, profile, now);
    const plannedMinutes = plannedMinutesForDay(evs, today);

    const todayTasks = filterTasks(tks, 'today', todayKey);
    const overdue = filterTasks(tks, 'overdue', todayKey);
    const progress = todayProgress(tks, todayKey);
    const completedToday = tks.filter(
      (t) => t.status === 'completed' && t.completedAt && toDateKey(new Date(t.completedAt)) === todayKey,
    );

    // Compromisos importantes cercanos (eventos de prioridad alta/urgente y tareas urgentes) en 14 días.
    const horizon = addLocalDays(today, 15);
    const importantEvents = agendaBetween(evs, now, horizon)
      .filter((i) => i.event.priority === 'high' || i.event.priority === 'urgent')
      .map((i) => ({ id: `e-${i.event.id}-${i.start.getTime()}`, title: i.event.title, at: i.start, kind: 'event' as const }));
    const importantTasks = tks
      .filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && t.dueDate && (t.priority === 'urgent' || t.priority === 'high'))
      .filter((t) => (t.dueDate ?? '') >= todayKey && (t.dueDate ?? '') < toDateKey(horizon))
      .map((t) => ({ id: `t-${t.id}`, title: t.title, at: new Date(`${t.dueDate}T23:59:00`), kind: 'task' as const }));
    const important = [...importantEvents, ...importantTasks].sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, 4);

    const week = Array.from({ length: 7 }, (_, i) => {
      const day = addLocalDays(today, i - ((today.getDay() - profile.weekStartsOn + 7) % 7));
      const key = toDateKey(day);
      return {
        day,
        key,
        isToday: key === todayKey,
        events: agendaForDay(evs, day).length,
        tasks: tks.filter((t) => t.dueDate === key && t.status !== 'cancelled').length,
      };
    });

    return {
      now,
      today,
      todayKey,
      period,
      greeting: greetingFor(period, profile.displayName),
      agenda,
      current,
      next,
      freeMinutes,
      awakeMinutes: Math.max(0, Math.round((awake.end.getTime() - awake.start.getTime()) / 60000)),
      plannedMinutes,
      todayTasks,
      overdue,
      progress,
      completedToday,
      important,
      week,
    };
  }, [events.data, tasks.data, profile, now]);

  return {
    ...data,
    profile,
    isLoading: events.isLoading || tasks.isLoading,
    error: (events.error ?? tasks.error) as Error | null,
    refetch: () => {
      void events.refetch();
      void tasks.refetch();
    },
  };
}
