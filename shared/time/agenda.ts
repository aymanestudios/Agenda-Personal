import type { CalendarEvent, Interval, Profile } from '../types.ts';
import { occurrencesBetween } from './recurrence.ts';
import { addDaysToKey } from './dateKeys.ts';
import { dayRangeInZone, instantAt } from './zoned.ts';
import { computeFreeSlots, roundUpToMinutes, totalMinutes } from './slots.ts';

export interface AgendaItem {
  event: CalendarEvent;
  start: Date;
  end: Date;
  /** Identificador único de la ocurrencia (evento + inicio). */
  key: string;
}

/** Ocurrencias (incluidas las recurrentes) entre dos instantes, ordenadas. Excluye canceladas. */
export function agendaBetween(events: CalendarEvent[], from: Date, to: Date, viewTz: string): AgendaItem[] {
  const items: AgendaItem[] = [];
  for (const event of events) {
    if (event.status === 'cancelled') continue;
    for (const o of occurrencesBetween(event, from, to, viewTz)) {
      items.push({ event, start: o.start, end: o.end, key: `${event.id}::${o.start.toISOString()}` });
    }
  }
  return items.sort((a, b) => {
    if (a.event.allDay !== b.event.allDay) return a.event.allDay ? -1 : 1;
    return a.start.getTime() - b.start.getTime();
  });
}

export function agendaForDay(events: CalendarEvent[], dateKey: string, tz: string): AgendaItem[] {
  const { start, end } = dayRangeInZone(dateKey, tz);
  return agendaBetween(events, start, end, tz);
}

/** Ventana despierto de un día civil según el perfil; si `now` cae dentro, empieza ahora. */
export function awakeWindow(
  dateKey: string,
  profile: Pick<Profile, 'wakeTime' | 'sleepTime'>,
  tz: string,
  now = new Date(),
): Interval {
  const start = instantAt(dateKey, profile.wakeTime, tz);
  let end = instantAt(dateKey, profile.sleepTime, tz);
  if (end <= start) end = instantAt(addDaysToKey(dateKey, 1), profile.sleepTime, tz); // se acuesta tras medianoche
  if (now >= end) return { start: end, end };
  if (now <= start) return { start, end };
  // Empieza «ahora», pero en una hora redonda (19:58 → 20:00): es la que se propone al crear un evento en un hueco.
  const from = roundUpToMinutes(now, 15);
  return from >= end ? { start: end, end } : { start: from, end };
}

export function freeSlotsForDay(
  events: CalendarEvent[],
  dateKey: string,
  profile: Pick<Profile, 'wakeTime' | 'sleepTime'>,
  tz: string,
  now = new Date(),
  minMinutes = 30,
): Interval[] {
  const win = awakeWindow(dateKey, profile, tz, now);
  const busy = agendaBetween(events, win.start, win.end, tz)
    .filter((i) => !i.event.allDay)
    .map((i) => ({ start: i.start, end: i.end }));
  return computeFreeSlots(busy, win.start, win.end, minMinutes);
}

/** Minutos planificados (eventos con hora) del día, sin contar solapes dos veces. */
export function plannedMinutesForDay(events: CalendarEvent[], dateKey: string, tz: string): number {
  return totalMinutes(
    agendaForDay(events, dateKey, tz)
      .filter((i) => !i.event.allDay)
      .map((i) => ({ start: i.start, end: i.end })),
  );
}

/** Rango de consulta que cubre ±`padDays` días alrededor de [fromKey, toKey) en la zona dada. */
export function queryRangeForDays(fromKey: string, toKey: string, tz: string, padDays = 1): { from: string; to: string } {
  return {
    from: dayRangeInZone(addDaysToKey(fromKey, -padDays), tz).start.toISOString(),
    to: dayRangeInZone(addDaysToKey(toKey, padDays), tz).start.toISOString(),
  };
}
