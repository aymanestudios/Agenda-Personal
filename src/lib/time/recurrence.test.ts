import { describe, expect, it } from 'vitest';
import { nextDueDate, occurrencesBetween, presetToRule, ruleToPreset } from './recurrence';
import { findConflicts } from './conflicts';
import type { CalendarEvent } from '@/types/domain';

const iso = (y: number, mo: number, d: number, h: number, mi = 0) => new Date(y, mo, d, h, mi).toISOString();

function ev(partial: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: 'e1',
    title: 'Test',
    description: null,
    start: iso(2026, 10, 2, 10),
    end: iso(2026, 10, 2, 11),
    allDay: false,
    categoryId: null,
    color: null,
    priority: 'medium',
    location: null,
    reminders: [],
    recurrenceRule: null,
    recurrenceUntil: null,
    status: 'confirmed',
    flexibility: 'fixed',
    taskId: null,
    createdAt: '',
    updatedAt: '',
    ...partial,
  };
}

describe('presets de recurrencia', () => {
  it('convierte preset ↔ regla', () => {
    expect(presetToRule('weekly')).toBe('FREQ=WEEKLY');
    expect(ruleToPreset('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR')).toBe('weekdays');
    expect(ruleToPreset(null)).toBe('none');
  });
});

describe('occurrencesBetween', () => {
  it('evento único dentro y fuera del rango', () => {
    const e = ev({});
    expect(occurrencesBetween(e, new Date(2026, 10, 2), new Date(2026, 10, 3))).toHaveLength(1);
    expect(occurrencesBetween(e, new Date(2026, 10, 3), new Date(2026, 10, 4))).toHaveLength(0);
  });

  it('semanal genera una ocurrencia por semana', () => {
    const e = ev({ recurrenceRule: 'FREQ=WEEKLY' });
    const occ = occurrencesBetween(e, new Date(2026, 10, 1), new Date(2026, 11, 1));
    expect(occ.map((o) => o.start.getDate())).toEqual([2, 9, 16, 23, 30]);
  });

  it('laborables salta fines de semana y respeta el límite', () => {
    // 2 nov 2026 es lunes
    const e = ev({ recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', recurrenceUntil: '2026-11-10' });
    const occ = occurrencesBetween(e, new Date(2026, 10, 1), new Date(2026, 11, 1));
    expect(occ.map((o) => o.start.getDate())).toEqual([2, 3, 4, 5, 6, 9, 10]);
  });

  it('mantiene la hora local aunque cambie el horario de verano', () => {
    const e = ev({ start: iso(2026, 2, 20, 9), end: iso(2026, 2, 20, 10), recurrenceRule: 'FREQ=WEEKLY' });
    const occ = occurrencesBetween(e, new Date(2026, 2, 1), new Date(2026, 3, 15));
    expect(occ.every((o) => o.start.getHours() === 9)).toBe(true);
  });
});

describe('nextDueDate', () => {
  it('calcula la siguiente fecha', () => {
    expect(nextDueDate('2026-11-26', 'daily')).toBe('2026-11-27');
    expect(nextDueDate('2026-11-27', 'weekdays')).toBe('2026-11-30');
    expect(nextDueDate('2026-01-31', 'monthly')).toBe('2026-03-31');
    expect(nextDueDate('2026-11-26', 'none')).toBeNull();
  });
});

describe('findConflicts', () => {
  it('detecta solapes e ignora el propio evento y los cancelados', () => {
    const events = [
      ev({ id: 'a' }),
      ev({ id: 'b', status: 'cancelled' }),
      ev({ id: 'c', start: iso(2026, 10, 2, 11), end: iso(2026, 10, 2, 12) }),
    ];
    const r = findConflicts(
      { id: 'x', start: new Date(2026, 10, 2, 10, 30), end: new Date(2026, 10, 2, 11, 30), allDay: false },
      events,
    );
    expect(r.map((e) => e.id)).toEqual(['a', 'c']);
  });
});
