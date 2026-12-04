import type { CalendarEvent, Interval, Profile } from '@/types/domain';
import { occurrencesBetween } from './recurrence';
import { addLocalDays, atTime, startOfLocalDay } from './dateKeys';
import { computeFreeSlots, totalMinutes } from './slots';

export interface AgendaItem {
  event: CalendarEvent;
  start: Date;
  end: Date;
}

/** Ocurrencias (incluidas las recurrentes) entre dos instantes, ordenadas. Excluye canceladas. */
export function agendaBetween(events: CalendarEvent[], from: Date, to: Date): AgendaItem[] {
  const items: AgendaItem[] = [];
  for (const event of events) {
    if (event.status === 'cancelled') continue;
    for (const o of occurrencesBetween(event, from, to)) items.push({ event, start: o.start, end: o.end });
  }
  return items.sort((a, b) => {
    if (a.event.allDay !== b.event.allDay) return a.event.allDay ? -1 : 1;
    return a.start.getTime() - b.start.getTime();
  });
}

export function agendaForDay(events: CalendarEvent[], day: Date): AgendaItem[] {
  const from = startOfLocalDay(day);
  return agendaBetween(events, from, addLocalDays(from, 1));
}

/** Ventana despierto del día según el perfil; si es hoy, empieza ahora. */
export function awakeWindow(day: Date, profile: Pick<Profile, 'wakeTime' | 'sleepTime'>, now = new Date()): Interval {
  const start = atTime(day, profile.wakeTime);
  let end = atTime(day, profile.sleepTime);
  if (end <= start) end = addLocalDays(end, 1); // se acuesta después de medianoche
  const effectiveStart = now > start && now < end ? now : start;
  return { start: now >= end ? end : effectiveStart, end };
}

export function freeSlotsForDay(
  events: CalendarEvent[],
  day: Date,
  profile: Pick<Profile, 'wakeTime' | 'sleepTime'>,
  now = new Date(),
  minMinutes = 30,
): Interval[] {
  const win = awakeWindow(day, profile, now);
  const busy = agendaBetween(events, win.start, win.end)
    .filter((i) => !i.event.allDay)
    .map((i) => ({ start: i.start, end: i.end }));
  return computeFreeSlots(busy, win.start, win.end, minMinutes);
}

/** Minutos planificados (eventos con hora) del día, sin contar solapes dos veces. */
export function plannedMinutesForDay(events: CalendarEvent[], day: Date): number {
  return totalMinutes(
    agendaForDay(events, day)
      .filter((i) => !i.event.allDay)
      .map((i) => ({ start: i.start, end: i.end })),
  );
}
