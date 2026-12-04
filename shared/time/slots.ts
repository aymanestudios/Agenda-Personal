import type { Interval } from '../types.ts';

/** Une intervalos solapados o contiguos. Devuelve una copia ordenada. */
export function mergeIntervals(intervals: Interval[]): Interval[] {
  const sorted = intervals
    .filter((i) => i.end.getTime() > i.start.getTime())
    .map((i) => ({ start: new Date(i.start), end: new Date(i.end) }))
    .sort((a, b) => a.start.getTime() - b.start.getTime());

  const out: Interval[] = [];
  for (const cur of sorted) {
    const last = out[out.length - 1];
    if (last && cur.start.getTime() <= last.end.getTime()) {
      if (cur.end.getTime() > last.end.getTime()) last.end = cur.end;
    } else {
      out.push(cur);
    }
  }
  return out;
}

/**
 * Huecos libres dentro de [windowStart, windowEnd) que duren al menos `minMinutes`.
 * Lógica determinista: nunca inventa huecos.
 */
export function computeFreeSlots(
  busy: Interval[],
  windowStart: Date,
  windowEnd: Date,
  minMinutes = 15,
): Interval[] {
  if (windowEnd.getTime() <= windowStart.getTime()) return [];
  const clipped = busy
    .map((b) => ({
      start: new Date(Math.max(b.start.getTime(), windowStart.getTime())),
      end: new Date(Math.min(b.end.getTime(), windowEnd.getTime())),
    }))
    .filter((b) => b.end.getTime() > b.start.getTime());

  const merged = mergeIntervals(clipped);
  const free: Interval[] = [];
  let cursor = windowStart.getTime();
  for (const b of merged) {
    if (b.start.getTime() > cursor) free.push({ start: new Date(cursor), end: new Date(b.start) });
    cursor = Math.max(cursor, b.end.getTime());
  }
  if (cursor < windowEnd.getTime()) free.push({ start: new Date(cursor), end: new Date(windowEnd) });

  const minMs = minMinutes * 60000;
  return free.filter((f) => f.end.getTime() - f.start.getTime() >= minMs);
}

/** Redondea un instante HACIA ARRIBA al siguiente múltiplo de `step` minutos (19:58 → 20:00). Si ya es múltiplo exacto no cambia. */
export function roundUpToMinutes(d: Date, step = 15): Date {
  const ms = step * 60000;
  return new Date(Math.ceil(d.getTime() / ms) * ms);
}

export function totalMinutes(intervals: Interval[]): number {
  return Math.round(
    mergeIntervals(intervals).reduce((acc, i) => acc + (i.end.getTime() - i.start.getTime()), 0) / 60000,
  );
}

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start.getTime() < b.end.getTime() && b.start.getTime() < a.end.getTime();
}
