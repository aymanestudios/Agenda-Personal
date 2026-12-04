import { describe, expect, it } from 'vitest';
import { computeFreeSlots, mergeIntervals, totalMinutes } from './slots';

const t = (h: number, m = 0) => new Date(2026, 10, 26, h, m);

describe('mergeIntervals', () => {
  it('une intervalos solapados y contiguos', () => {
    const r = mergeIntervals([
      { start: t(10), end: t(11) },
      { start: t(9), end: t(10) },
      { start: t(10, 30), end: t(12) },
      { start: t(14), end: t(15) },
    ]);
    expect(r).toHaveLength(2);
    expect(r[0]?.start.getHours()).toBe(9);
    expect(r[0]?.end.getHours()).toBe(12);
  });
});

describe('computeFreeSlots', () => {
  it('devuelve los huecos entre eventos dentro de la ventana', () => {
    const free = computeFreeSlots(
      [
        { start: t(10), end: t(12) },
        { start: t(13), end: t(14) },
      ],
      t(8),
      t(20),
      30,
    );
    expect(free.map((f) => [f.start.getHours(), f.end.getHours()])).toEqual([
      [8, 10],
      [12, 13],
      [14, 20],
    ]);
  });

  it('descarta huecos más cortos que el mínimo', () => {
    const free = computeFreeSlots(
      [
        { start: t(8), end: t(10) },
        { start: t(10, 10), end: t(20) },
      ],
      t(8),
      t(20),
      15,
    );
    expect(free).toHaveLength(0);
  });

  it('no inventa huecos si la ventana es inválida', () => {
    expect(computeFreeSlots([], t(20), t(8))).toEqual([]);
  });

  it('recorta eventos que salen de la ventana', () => {
    const free = computeFreeSlots([{ start: t(6), end: t(9) }], t(8), t(10), 15);
    expect(free).toHaveLength(1);
    expect(free[0]?.start.getHours()).toBe(9);
  });
});

describe('totalMinutes', () => {
  it('no cuenta dos veces los solapes', () => {
    expect(
      totalMinutes([
        { start: t(9), end: t(11) },
        { start: t(10), end: t(12) },
      ]),
    ).toBe(180);
  });
});
