import { useMemo } from 'react';
import { useEventsInRange, useProfileTz, useTasks } from '@/hooks/useData';
import { useNow } from '@/hooks/useNow';
import { agendaBetween, agendaForDay, awakeWindow, freeSlotsForDay, plannedMinutesForDay, queryRangeForDays } from '@shared/time/agenda';
import { addDaysToKey, startOfWeekKey } from '@shared/time/dateKeys';
import { dateKeyInZone, dayRangeInZone } from '@shared/time/zoned';
import { getDayPeriod, greetingFor } from '@shared/time/dayPeriod';
import { filterTasks, todayProgress } from '@shared/tasks/filters';
import { totalMinutes } from '@shared/time/slots';

/** Todo lo que necesita la pantalla de inicio, calculado localmente (sin IA) en la zona del perfil. */
export function useToday() {
  const now = useNow(30_000);
  const { profile, tz } = useProfileTz();
  const todayKey = dateKeyInZone(now, tz);
  const weekStartKey = startOfWeekKey(todayKey, profile.weekStartsOn);
  const horizonKey = addDaysToKey(todayKey, 15);

  // Una sola consulta: desde el inicio de la semana hasta dentro de 15 días.
  const range = useMemo(
    () => queryRangeForDays(weekStartKey < todayKey ? weekStartKey : todayKey, horizonKey, tz, 0),
    [weekStartKey, todayKey, horizonKey, tz],
  );
  const events = useEventsInRange(range.from, range.to);
  const tasks = useTasks();

  const data = useMemo(() => {
    const evs = events.data ?? [];
    const tks = tasks.data ?? [];
    const period = getDayPeriod(now, tz);

    const agenda = agendaForDay(evs, todayKey, tz);
    const timed = agenda.filter((i) => !i.event.allDay);
    const current = timed.find((i) => i.start <= now && i.end > now) ?? null;
    const upcoming = agendaBetween(evs, now, dayRangeInZone(addDaysToKey(todayKey, 7), tz).end, tz).filter(
      (i) => !i.event.allDay && i.start > now,
    );
    const next = upcoming[0] ?? null;

    const free = freeSlotsForDay(evs, todayKey, profile, tz, now, 15);
    const freeMinutes = totalMinutes(free);
    const awake = awakeWindow(todayKey, profile, tz, now);
    const plannedMinutes = plannedMinutesForDay(evs, todayKey, tz);

    const todayTasks = filterTasks(tks, 'today', todayKey);
    const overdue = filterTasks(tks, 'overdue', todayKey);
    const progress = todayProgress(tks, todayKey);
    const completedToday = tks.filter(
      (t) => t.status === 'completed' && t.completedAt && dateKeyInZone(new Date(t.completedAt), tz) === todayKey,
    );

    // Compromisos importantes cercanos (eventos de prioridad alta/urgente y tareas importantes) en 14 días.
    const importantEvents = agendaBetween(evs, now, dayRangeInZone(horizonKey, tz).start, tz)
      .filter((i) => i.event.priority === 'high' || i.event.priority === 'urgent')
      .map((i) => ({ id: `e-${i.key}`, title: i.event.title, dateKey: dateKeyInZone(i.start, tz), at: i.start, kind: 'event' as const }));
    const importantTasks = tks
      .filter((t) => t.status !== 'completed' && t.status !== 'cancelled' && t.dueDate && (t.priority === 'urgent' || t.priority === 'high'))
      .filter((t) => (t.dueDate ?? '') >= todayKey && (t.dueDate ?? '') < horizonKey)
      .map((t) => ({ id: `t-${t.id}`, title: t.title, dateKey: t.dueDate as string, at: dayRangeInZone(t.dueDate as string, tz).end, kind: 'task' as const }));
    const important = [...importantEvents, ...importantTasks].sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, 4);

    const week = Array.from({ length: 7 }, (_, i) => {
      const key = addDaysToKey(weekStartKey, i);
      return {
        key,
        isToday: key === todayKey,
        events: agendaForDay(evs, key, tz).length,
        tasks: tks.filter((t) => t.dueDate === key && t.status !== 'cancelled').length,
      };
    });

    return {
      now,
      tz,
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
  }, [events.data, tasks.data, profile, tz, now, todayKey, weekStartKey, horizonKey]);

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
