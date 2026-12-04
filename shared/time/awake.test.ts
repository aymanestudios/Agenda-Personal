import { describe, expect, it } from 'vitest';
import { awakeWindow, freeSlotsForDay } from './agenda.ts';
import { instantAt } from './zoned.ts';
import { roundUpToMinutes } from './slots.ts';

const TZ = 'Europe/Madrid';
const profile = { wakeTime: '08:00', sleepTime: '23:00' };
const at = (hhmm: string) => instantAt('2026-12-04', hhmm, TZ);

describe('ventana despierto: el inicio «ahora» se redondea hacia arriba', () => {
  it('19:58 → 20:00 (el evento nuevo desde el hueco libre empieza a hora redonda)', () => {
    expect(awakeWindow('2026-12-04', profile, TZ, at('19:58')).start.toISOString()).toBe(at('20:00').toISOString());
  });
  it('una hora ya redonda no cambia', () => {
    expect(awakeWindow('2026-12-04', profile, TZ, at('20:00')).start.toISOString()).toBe(at('20:00').toISOString());
  });
  it('19:31 → 19:45', () => {
    expect(awakeWindow('2026-12-04', profile, TZ, at('19:31')).start.toISOString()).toBe(at('19:45').toISOString());
  });
  it('antes de despertar empieza a la hora de despertar', () => {
    expect(awakeWindow('2026-12-04', profile, TZ, at('06:10')).start.toISOString()).toBe(at('08:00').toISOString());
  });
  it('a las 22:55 ya no queda hueco (redondea a la hora de dormir)', () => {
    expect(freeSlotsForDay([], '2026-12-04', profile, TZ, at('22:55'))).toHaveLength(0);
  });
  it('el primer hueco de hoy empieza a hora redonda', () => {
    const slots = freeSlotsForDay([], '2026-12-04', profile, TZ, at('19:58'));
    expect(slots[0]!.start.toISOString()).toBe(at('20:00').toISOString());
  });
});

describe('roundUpToMinutes', () => {
  it('redondea a múltiplos de 15 y de 5', () => {
    expect(roundUpToMinutes(new Date('2026-12-04T18:58:10.000Z'), 15).toISOString()).toBe('2026-12-04T19:00:00.000Z');
    expect(roundUpToMinutes(new Date('2026-12-04T18:31:00.000Z'), 5).toISOString()).toBe('2026-12-04T18:35:00.000Z');
  });
});
