import { describe, expect, it } from 'vitest';
import { nextDueDate, occurrencesBetween, presetToRule, ruleToPreset } from './recurrence';
import { findConflicts } from './conflicts';
import { reminderFiresBetween } from './reminders';
import { agendaForDay, freeSlotsForDay } from './agenda';
import { allDayKeyToIso } from './dateKeys';
import { instantAt, timeInZone, dateKeyInZone } from './zoned';
import type { CalendarEvent } from '../types';

const MAD = 'Europe/Madrid';
const NY = 'America/New_York';
const at = (key: string, time: string, tz = MAD) => instantAt(key, time, tz).toISOString();

function ev(partial: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: 'e1',
    title: 'Test',
    description: null,
    start: at('2026-11-02', '10:00'),
    end: at('2026-11-02', '11:00'),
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
    timezone: MAD,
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

describe('occurrencesBetween (independiente de la zona del entorno)', () => {
  it('evento único dentro y fuera del rango', () => {
    const e = ev({});
    expect(occurrencesBetween(e, new Date(at('2026-11-02', '00:00')), new Date(at('2026-11-03', '00:00')), MAD)).toHaveLength(1);
    expect(occurrencesBetween(e, new Date(at('2026-11-03', '00:00')), new Date(at('2026-11-04', '00:00')), MAD)).toHaveLength(0);
  });

  it('semanal genera una ocurrencia por semana', () => {
    const e = ev({ recurrenceRule: 'FREQ=WEEKLY' });
    const occ = occurrencesBetween(e, new Date(at('2026-11-01', '00:00')), new Date(at('2026-12-01', '00:00')), MAD);
    expect(occ.map((o) => o.dateKey)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']);
  });

  it('laborables salta fines de semana y respeta el límite', () => {
    const e = ev({ recurrenceRule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', recurrenceUntil: '2026-11-10' });
    const occ = occurrencesBetween(e, new Date(at('2026-11-01', '00:00')), new Date(at('2026-12-01', '00:00')), MAD);
    expect(occ.map((o) => o.dateKey.slice(8))).toEqual(['02', '03', '04', '05', '06', '09', '10']);
  });

  it('mantiene las 09:00 locales al pasar al horario de verano (29 mar 2026)', () => {
    const e = ev({ start: at('2026-03-20', '09:00'), end: at('2026-03-20', '10:00'), recurrenceRule: 'FREQ=WEEKLY' });
    const occ = occurrencesBetween(e, new Date(at('2026-03-01', '00:00')), new Date(at('2026-04-15', '00:00')), MAD);
    expect(occ.map((o) => timeInZone(o.start, MAD))).toEqual(['09:00', '09:00', '09:00', '09:00']);
    // En UTC la hora cambia: 08:00Z en invierno, 07:00Z en verano.
    expect(occ[0]?.start.toISOString()).toBe('2026-03-20T08:00:00.000Z');
    expect(occ[2]?.start.toISOString()).toBe('2026-04-03T07:00:00.000Z');
  });

  it('mantiene la hora al volver al horario de invierno (25 oct 2026)', () => {
    const e = ev({ start: at('2026-10-20', '22:30'), end: at('2026-10-20', '23:30'), recurrenceRule: 'FREQ=DAILY' });
    const occ = occurrencesBetween(e, new Date(at('2026-10-24', '00:00')), new Date(at('2026-10-27', '00:00')), MAD);
    expect(occ.map((o) => timeInZone(o.start, MAD))).toEqual(['22:30', '22:30', '22:30']);
  });

  it('las repeticiones usan la zona del evento aunque se vean desde otra', () => {
    const e = ev({ start: at('2026-03-02', '18:00', NY), end: at('2026-03-02', '19:00', NY), timezone: NY, recurrenceRule: 'FREQ=WEEKLY' });
    const occ = occurrencesBetween(e, new Date(at('2026-03-01', '00:00')), new Date(at('2026-03-20', '00:00')), MAD);
    expect(occ.map((o) => timeInZone(o.start, NY))).toEqual(['18:00', '18:00', '18:00']);
  });

  it('día completo conserva la fecha civil en cualquier zona', () => {
    const e = ev({ allDay: true, start: allDayKeyToIso('2026-12-24'), end: allDayKeyToIso('2026-12-25') });
    for (const tz of [MAD, NY, 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
      expect(agendaForDay([e], '2026-12-24', tz)).toHaveLength(1);
      expect(agendaForDay([e], '2026-12-23', tz)).toHaveLength(0);
      expect(agendaForDay([e], '2026-12-25', tz)).toHaveLength(0);
    }
  });

  it('día completo de varios días y repetición anual-mensual', () => {
    const e = ev({ allDay: true, start: allDayKeyToIso('2026-01-31'), end: allDayKeyToIso('2026-02-01'), recurrenceRule: 'FREQ=MONTHLY' });
    const occ = occurrencesBetween(e, new Date('2026-01-01T00:00:00Z'), new Date('2026-06-01T00:00:00Z'), MAD);
    expect(occ.map((o) => o.dateKey)).toEqual(['2026-01-31', '2026-03-31', '2026-05-31']);
  });

  it('evento cerca de medianoche pertenece al día local correcto', () => {
    const e = ev({ start: at('2026-12-04', '23:45'), end: at('2026-12-05', '00:30') });
    expect(agendaForDay([e], '2026-12-04', MAD)).toHaveLength(1);
    expect(agendaForDay([e], '2026-12-05', MAD)).toHaveLength(1); // termina pasada la medianoche
    // Visto desde Nueva York es el 4 por la tarde y no toca el 5.
    expect(agendaForDay([e], '2026-12-05', NY)).toHaveLength(0);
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
      ev({ id: 'c', start: at('2026-11-02', '11:00'), end: at('2026-11-02', '12:00') }),
    ];
    const r = findConflicts(
      { id: 'x', start: new Date(at('2026-11-02', '10:30')), end: new Date(at('2026-11-02', '11:30')), allDay: false },
      events,
      MAD,
    );
    expect(r.map((e) => e.id)).toEqual(['a', 'c']);
  });
});

describe('recordatorios', () => {
  it('calcula avisos de una serie respetando el cambio de hora', () => {
    const e = ev({ start: at('2026-03-27', '10:00'), end: at('2026-03-27', '11:00'), recurrenceRule: 'FREQ=DAILY', reminders: [15] });
    const fires = reminderFiresBetween(e, new Date(at('2026-03-27', '00:00')), new Date(at('2026-03-31', '00:00')), MAD);
    expect(fires.map((f) => timeInZone(f.remindAt, MAD))).toEqual(['09:45', '09:45', '09:45', '09:45']);
  });
});

describe('huecos libres con zona', () => {
  it('usa el horario del perfil en su zona', () => {
    const e = ev({ start: at('2026-11-26', '10:00'), end: at('2026-11-26', '12:00') });
    const slots = freeSlotsForDay([e], '2026-11-26', { wakeTime: '08:00', sleepTime: '22:00' }, MAD, new Date(at('2026-11-25', '12:00')));
    expect(slots.map((s) => `${timeInZone(s.start, MAD)}-${timeInZone(s.end, MAD)}`)).toEqual(['08:00-10:00', '12:00-22:00']);
    expect(dateKeyInZone(slots[0]!.start, MAD)).toBe('2026-11-26');
  });
});
