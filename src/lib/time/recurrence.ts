import type { RecurrencePreset } from '@/types/domain';
import { parseDateKey } from './dateKeys';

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
  const found = (Object.keys(PRESET_RULES) as Array<keyof typeof PRESET_RULES>).find(
    (k) => PRESET_RULES[k] === rule,
  );
  return found ?? 'none';
}

interface RecurringLike {
  start: string;
  end: string;
  recurrenceRule: string | null;
  recurrenceUntil: string | null;
}

export interface Occurrence {
  start: Date;
  end: Date;
}

/** Siguiente fecha candidata según el preset, conservando la hora local (seguro frente a cambios de hora). */
function nthOccurrence(base: Date, preset: Exclude<RecurrencePreset, 'none'>, n: number): Date | null {
  const y = base.getFullYear();
  const m = base.getMonth();
  const d = base.getDate();
  const h = base.getHours();
  const min = base.getMinutes();
  switch (preset) {
    case 'daily':
    case 'weekdays':
      return new Date(y, m, d + n, h, min);
    case 'weekly':
      return new Date(y, m, d + n * 7, h, min);
    case 'monthly': {
      const c = new Date(y, m + n, d, h, min);
      // Si el día no existe en ese mes (31 de febrero…), se omite, igual que RFC 5545.
      return c.getDate() === d ? c : null;
    }
  }
}

/**
 * Ocurrencias de un evento (recurrente o no) que se solapan con [from, to).
 * Soporta los presets que ofrece la interfaz; reglas desconocidas se tratan como evento único.
 */
export function occurrencesBetween(ev: RecurringLike, from: Date, to: Date, cap = 5000): Occurrence[] {
  const start = new Date(ev.start);
  const end = new Date(ev.end);
  const duration = end.getTime() - start.getTime();
  const preset = ruleToPreset(ev.recurrenceRule);

  if (preset === 'none') {
    return start < to && end > from ? [{ start, end }] : [];
  }

  const until = ev.recurrenceUntil ? parseDateKey(ev.recurrenceUntil) : null;
  if (until) until.setHours(23, 59, 59, 999);

  const out: Occurrence[] = [];
  for (let n = 0; n < cap; n++) {
    const s = nthOccurrence(start, preset, n);
    if (!s) continue;
    if (s >= to) break;
    if (until && s > until) break;
    if (preset === 'weekdays' && (s.getDay() === 0 || s.getDay() === 6)) continue;
    const e = new Date(s.getTime() + duration);
    if (e > from) out.push({ start: s, end: e });
  }
  return out;
}

/** Próxima fecha de entrega para una tarea recurrente (dateKey → dateKey). */
export function nextDueDate(dateKey: string, preset: RecurrencePreset): string | null {
  if (preset === 'none') return null;
  const base = parseDateKey(dateKey);
  let next: Date | null = null;
  for (let n = 1; n < 40 && !next; n++) {
    const c = nthOccurrence(base, preset, n);
    if (!c) continue;
    if (preset === 'weekdays' && (c.getDay() === 0 || c.getDay() === 6)) continue;
    next = c;
  }
  if (!next) return null;
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
}

/** Objeto rrule que entiende @fullcalendar/rrule (dtstart local sin zona → respeta cambios de hora). */
export function toFullCalendarRrule(rule: string, dtstartLocal: string, until: string | null) {
  const parts = Object.fromEntries(rule.split(';').map((p) => p.split('=') as [string, string]));
  const freq = (parts.FREQ ?? 'DAILY').toLowerCase();
  const byweekday = parts.BYDAY ? parts.BYDAY.split(',').map((d) => d.toLowerCase()) : undefined;
  return {
    freq,
    dtstart: dtstartLocal,
    ...(byweekday ? { byweekday } : {}),
    ...(until ? { until: `${until}T23:59:59` } : {}),
  };
}
