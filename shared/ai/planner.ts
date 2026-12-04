// Reparto determinista de horas de trabajo en huecos REALES del calendario.
// No inventa tiempo: si no cabe todo, devuelve lo que cabe y cuánto falta.
import type { CalendarEvent, Interval, Profile } from '../types.ts';
import { addDaysToKey, compareKeys } from '../time/dateKeys.ts';
import { freeSlotsForDay } from '../time/agenda.ts';
import { instantAt } from '../time/zoned.ts';

export interface PlanRequest {
  fromKey: string;
  toKey: string;
  totalMinutes: number;
  blockMinutes: number;
  /** Ventana diaria preferida (HH:mm), dentro de las horas en que el usuario está despierto. */
  earliest?: string;
  latest?: string;
  /** Margen libre alrededor de los eventos existentes. */
  bufferMinutes?: number;
}

export interface PlanResult {
  blocks: Interval[];
  plannedMinutes: number;
  missingMinutes: number;
}

const MIN_BLOCK = 30;
const GRID = 15 * 60_000;

const ceilGrid = (d: Date) => new Date(Math.ceil(d.getTime() / GRID) * GRID);

export function planBlocks(
  events: CalendarEvent[],
  profile: Pick<Profile, 'wakeTime' | 'sleepTime'>,
  tz: string,
  now: Date,
  req: PlanRequest,
): PlanResult {
  const days: string[] = [];
  for (let k = req.fromKey; compareKeys(k, req.toKey) <= 0 && days.length < 14; k = addDaysToKey(k, 1)) days.push(k);
  const buffer = (req.bufferMinutes ?? 10) * 60_000;
  const block = Math.max(MIN_BLOCK, req.blockMinutes) * 60_000;

  // Huecos utilizables por día (recortados a la ventana preferida, con margen y en la rejilla de 15 min).
  const free = days.map((key) => {
    const slots = freeSlotsForDay(events, key, profile, tz, now, MIN_BLOCK);
    const lo = req.earliest ? instantAt(key, req.earliest, tz).getTime() : -Infinity;
    const hi = req.latest ? instantAt(key, req.latest, tz).getTime() : Infinity;
    return slots
      .map((s) => {
        const touchesBusyStart = s.start.getTime() > now.getTime();
        const start = ceilGrid(new Date(Math.max(s.start.getTime() + (touchesBusyStart ? buffer : 0), lo)));
        const end = new Date(Math.min(s.end.getTime() - buffer, hi));
        return { start, end };
      })
      .filter((s) => s.end.getTime() - s.start.getTime() >= MIN_BLOCK * 60_000);
  });

  let remaining = req.totalMinutes * 60_000;
  const blocks: Interval[] = [];
  // Reparto equilibrado: cada pasada coloca como mucho un bloque por día, empezando por los primeros días.
  let progress = true;
  while (remaining >= MIN_BLOCK * 60_000 && progress) {
    progress = false;
    for (const slots of free) {
      if (remaining < MIN_BLOCK * 60_000) break;
      const slot = slots.find((s) => s.end.getTime() - s.start.getTime() >= MIN_BLOCK * 60_000);
      if (!slot) continue;
      const len = Math.min(block, remaining, slot.end.getTime() - slot.start.getTime());
      const rounded = Math.floor(len / GRID) * GRID;
      if (rounded < MIN_BLOCK * 60_000) continue;
      const b = { start: new Date(slot.start), end: new Date(slot.start.getTime() + rounded) };
      blocks.push(b);
      remaining -= rounded;
      // Deja un descanso de 15 minutos antes del siguiente bloque del mismo hueco.
      slot.start = new Date(b.end.getTime() + GRID);
      progress = true;
    }
  }
  blocks.sort((a, b) => a.start.getTime() - b.start.getTime());
  const planned = Math.round(blocks.reduce((acc, b) => acc + (b.end.getTime() - b.start.getTime()), 0) / 60_000);
  return { blocks, plannedMinutes: planned, missingMinutes: Math.max(0, req.totalMinutes - planned) };
}
