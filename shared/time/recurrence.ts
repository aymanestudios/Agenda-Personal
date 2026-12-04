import type { CalendarEvent, RecurrencePreset } from '../types.ts';
import {
  addDaysToKey,
  addMonthsToKey,
  allDayIsoToKey,
  diffDaysBetweenKeys,
  parseDateKey,
  weekdayOfKey,
} from './dateKeys.ts';
import { dateKeyInZone, startOfDayInZone, zonedParts, zonedToInstant } from './zoned.ts';

const PRESET_RULES: Record<Exclude<RecurrencePreset, 'none'>, string> = {
  daily: 'FREQ=DAILY',
  weekdays: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR',
  weekly: 'FREQ=WEEKLY',
  monthly: 'FREQ=MONTHLY',
};

export function presetToRule(preset: RecurrencePreset): string | null {
  return preset === 'none' ? null : PRESET_RULES[preset];
}

export function ruleToPreset(rule: string | null | undefined): RecurrencePreset {
  if (!rule) return 'none';
  const found = (Object.keys(PRESET_RULES) as Array<keyof typeof PRESET_RULES>).find((k) => PRESET_RULES[k] === rule);
  return found ?? 'none';
}

/** Fecha civil de la repetición n (n=0 es la original) o null si no existe/no aplica. */
export function nthOccurrenceKey(baseKey: string, preset: Exclude<RecurrencePreset, 'none'>, n: number): string | null {
  switch (preset) {
    case 'daily':
      return addDaysToKey(baseKey, n);
    case 'weekdays': {
      const k = addDaysToKey(baseKey, n);
      const wd = weekdayOfKey(k);
      return wd === 0 || wd === 6 ? null : k;
    }
    case 'weekly':
      return addDaysToKey(baseKey, n * 7);
    case 'monthly':
      return addMonthsToKey(baseKey, n);
  }
}

/** Primer n que conviene probar para no recorrer años de repeticiones pasadas. */
function firstIndex(baseKey: string, preset: Exclude<RecurrencePreset, 'none'>, fromKey: string): number {
  const days = diffDaysBetweenKeys(baseKey, fromKey);
  if (days <= 0) return 0;
  switch (preset) {
    case 'daily':
    case 'weekdays':
      return Math.max(0, days - 2);
    case 'weekly':
      return Math.max(0, Math.floor(days / 7) - 1);
    case 'monthly':
      return Math.max(0, Math.floor(days / 31) - 1);
  }
}

export type RecurringLike = Pick<
  CalendarEvent,
  'start' | 'end' | 'allDay' | 'recurrenceRule' | 'recurrenceUntil' | 'timezone'
>;

export interface Occurrence {
  start: Date;
  end: Date;
  /** Fecha civil de la ocurrencia (en la zona del evento, o la fecha flotante si es de día completo). */
  dateKey: string;
}

/**
 * Ocurrencias que se solapan con [from, to).
 * - Con hora: se repiten a la misma hora local de `ev.timezone` (respeta verano/invierno).
 * - Día completo: se repiten por fecha civil y se proyectan sobre los días de `viewTz`.
 */
export function occurrencesBetween(ev: RecurringLike, from: Date, to: Date, viewTz: string, cap = 2000): Occurrence[] {
  const preset = ruleToPreset(ev.recurrenceRule);

  if (ev.allDay) {
    const startKey = allDayIsoToKey(ev.start);
    const spanDays = Math.max(1, diffDaysBetweenKeys(startKey, allDayIsoToKey(ev.end)));
    const make = (key: string): Occurrence => ({
      dateKey: key,
      start: startOfDayInZone(key, viewTz),
      end: startOfDayInZone(addDaysToKey(key, spanDays), viewTz),
    });
    if (preset === 'none') {
      const o = make(startKey);
      return o.start < to && o.end > from ? [o] : [];
    }
    const fromKey = addDaysToKey(dateKeyInZone(from, viewTz), -spanDays);
    const out: Occurrence[] = [];
    for (let n = firstIndex(startKey, preset, fromKey), i = 0; i < cap; n++, i++) {
      const key = nthOccurrenceKey(startKey, preset, n);
      if (!key) continue;
      if (ev.recurrenceUntil && key > ev.recurrenceUntil) break;
      const o = make(key);
      if (o.start >= to) break;
      if (o.end > from) out.push(o);
    }
    return out;
  }

  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const duration = end.getTime() - start.getTime();
  const tz = ev.timezone;

  if (preset === 'none') {
    return start < to && end > from ? [{ start, end, dateKey: dateKeyInZone(start, tz) }] : [];
  }

  const local = zonedParts(start, tz);
  const baseKey = dateKeyInZone(start, tz);
  const fromKey = addDaysToKey(dateKeyInZone(new Date(from.getTime() - duration), tz), -1);
  const out: Occurrence[] = [];
  for (let n = firstIndex(baseKey, preset, fromKey), i = 0; i < cap; n++, i++) {
    const key = nthOccurrenceKey(baseKey, preset, n);
    if (!key) continue;
    if (ev.recurrenceUntil && key > ev.recurrenceUntil) break;
    const { year, month, day } = parseDateKey(key);
    const s = zonedToInstant({ year, month, day, hour: local.hour, minute: local.minute, second: local.second }, tz);
    if (s >= to) break;
    const e = new Date(s.getTime() + duration);
    if (e > from) out.push({ start: s, end: e, dateKey: key });
  }
  return out;
}

/** Próxima fecha de entrega para una tarea recurrente (dateKey → dateKey). */
export function nextDueDate(dateKey: string, preset: RecurrencePreset): string | null {
  if (preset === 'none') return null;
  for (let n = 1; n < 40; n++) {
    const k = nthOccurrenceKey(dateKey, preset, n);
    if (k) return k;
  }
  return null;
}
