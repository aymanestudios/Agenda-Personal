import type { CalendarEvent } from '../types.ts';
import { occurrencesBetween } from './recurrence.ts';

export interface ConflictCandidate {
  id?: string;
  start: Date;
  end: Date;
  allDay: boolean;
}

/**
 * Eventos (u ocurrencias de eventos recurrentes) que se solapan con el candidato.
 * Ignora eventos de día completo y cancelados: no bloquean horas concretas.
 */
export function findConflicts(candidate: ConflictCandidate, events: CalendarEvent[], viewTz: string): CalendarEvent[] {
  if (candidate.allDay) return [];
  if (candidate.end.getTime() <= candidate.start.getTime()) return [];
  return events.filter((ev) => {
    if (ev.id === candidate.id || ev.allDay || ev.status === 'cancelled') return false;
    return occurrencesBetween(ev, candidate.start, candidate.end, viewTz).length > 0;
  });
}
