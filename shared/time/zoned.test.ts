import { describe, expect, it } from 'vitest';
import {
  dateKeyInZone,
  dayRangeInZone,
  instantAt,
  isValidTimeZone,
  nextWeekdayKey,
  relativeDateKey,
  timeInZone,
  zonedParts,
} from './zoned';
import { addDaysToKey, addMonthsToKey, allDayIsoToKey, allDayKeyToIso, isDateKey, weekdayOfKey } from './dateKeys';

describe('zonas horarias IANA', () => {
  it('valida identificadores', () => {
    expect(isValidTimeZone('Europe/Madrid')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
    expect(isValidTimeZone('')).toBe(false);
  });

  it('convierte hora local ↔ UTC en invierno y verano', () => {
    expect(instantAt('2026-01-15', '10:00', 'Europe/Madrid').toISOString()).toBe('2026-01-15T09:00:00.000Z');
    expect(instantAt('2026-07-15', '10:00', 'Europe/Madrid').toISOString()).toBe('2026-07-15T08:00:00.000Z');
    expect(instantAt('2026-07-15', '10:00', 'America/New_York').toISOString()).toBe('2026-07-15T14:00:00.000Z');
    expect(timeInZone(new Date('2026-07-15T08:00:00Z'), 'Europe/Madrid')).toBe('10:00');
  });

  it('hora inexistente (salto de primavera) se desplaza hacia delante', () => {
    const t = instantAt('2026-03-29', '02:30', 'Europe/Madrid');
    expect(timeInZone(t, 'Europe/Madrid')).toBe('03:30');
  });

  it('hora repetida (otoño) devuelve una de las dos de forma estable', () => {
    const t = instantAt('2026-10-25', '02:30', 'Europe/Madrid');
    expect(timeInZone(t, 'Europe/Madrid')).toBe('02:30');
  });

  it('los días con cambio de hora duran 23 o 25 h', () => {
    const spring = dayRangeInZone('2026-03-29', 'Europe/Madrid');
    const fall = dayRangeInZone('2026-10-25', 'Europe/Madrid');
    expect((spring.end.getTime() - spring.start.getTime()) / 3_600_000).toBe(23);
    expect((fall.end.getTime() - fall.start.getTime()) / 3_600_000).toBe(25);
  });

  it('la fecha civil depende de la zona del usuario, no del entorno', () => {
    const instant = new Date('2026-12-04T23:30:00Z');
    expect(dateKeyInZone(instant, 'Europe/Madrid')).toBe('2026-12-05');
    expect(dateKeyInZone(instant, 'America/New_York')).toBe('2026-12-04');
    expect(zonedParts(instant, 'Asia/Tokyo').hour).toBe(8);
  });

  it('interpreta «mañana a las diez» en la zona del perfil', () => {
    // Son las 23:30 en Madrid (22:30 UTC): «mañana» es el día 5 en Madrid.
    const now = new Date('2026-12-04T22:30:00Z');
    const key = relativeDateKey(now, 'Europe/Madrid', 1);
    expect(key).toBe('2026-12-05');
    expect(instantAt(key, '10:00', 'Europe/Madrid').toISOString()).toBe('2026-12-05T09:00:00.000Z');
    // El mismo instante en Nueva York (17:30 del día 4): «mañana» es el 5 a las 10:00 de NY.
    expect(instantAt(relativeDateKey(now, 'America/New_York', 1), '10:00', 'America/New_York').toISOString()).toBe(
      '2026-12-05T15:00:00.000Z',
    );
  });

  it('«el viernes» siempre apunta al siguiente', () => {
    const thursday = new Date('2026-12-03T12:00:00Z');
    expect(nextWeekdayKey(thursday, 'Europe/Madrid', 5)).toBe('2026-12-04');
    expect(nextWeekdayKey(thursday, 'Europe/Madrid', 4)).toBe('2026-12-10');
  });
});

describe('fechas civiles', () => {
  it('aritmética sin depender de la zona del entorno', () => {
    expect(addDaysToKey('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDaysToKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonthsToKey('2026-01-31', 1)).toBeNull();
    expect(weekdayOfKey('2026-12-04')).toBe(5);
    expect(isDateKey('2026-02-30')).toBe(false);
  });

  it('día completo se guarda como fecha flotante', () => {
    expect(allDayKeyToIso('2026-12-24')).toBe('2026-12-24T00:00:00.000Z');
    expect(allDayIsoToKey('2026-12-24T00:00:00.000Z')).toBe('2026-12-24');
  });
});
