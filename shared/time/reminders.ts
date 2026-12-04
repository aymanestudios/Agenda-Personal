import type { CalendarEvent } from '../types.ts';
import { occurrencesBetween } from './recurrence.ts';

export interface ReminderFire {
  eventId: string;
  occurrenceStart: Date;
  remindAt: Date;
  offsetMinutes: number;
}

/**
 * Instantes en los que deben dispararse los recordatorios de un evento dentro de [from, to).
 * Base para el programador del servidor (Fase 4). Respeta repeticiones y cambios de hora.
 */
export function reminderFiresBetween(event: CalendarEvent, from: Date, to: Date, viewTz: string): ReminderFire[] {
  if (event.status === 'cancelled' || event.reminders.length === 0) return [];
  const maxOffset = Math.max(...event.reminders) * 60000;
  const occurrences = occurrencesBetween(event, from, new Date(to.getTime() + maxOffset), viewTz);
  const fires: ReminderFire[] = [];
  for (const o of occurrences) {
    for (const offset of event.reminders) {
      const remindAt = new Date(o.start.getTime() - offset * 60000);
      if (remindAt >= from && remindAt < to) {
        fires.push({ eventId: event.id, occurrenceStart: o.start, remindAt, offsetMinutes: offset });
      }
    }
  }
  return fires.sort((a, b) => a.remindAt.getTime() - b.remindAt.getTime());
}
