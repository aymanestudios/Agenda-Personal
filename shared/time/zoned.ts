// Conversión entre instantes (UTC) y hora de reloj en una zona IANA concreta.
// Usa solo Intl, disponible en navegadores, Node y Deno (Supabase Edge Functions).

import { addDaysToKey, formatDateKey, isTimeString, parseDateKey, parseTime } from './dateKeys.ts';

export interface ZonedParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = domingo
}

const formatters = new Map<string, Intl.DateTimeFormat>();
const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      weekday: 'short',
    });
    formatters.set(timeZone, f);
  }
  return f;
}

export function isValidTimeZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** Zona del entorno (dispositivo). Solo como valor por defecto al crear el perfil. */
export function environmentTimeZone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return isValidTimeZone(tz) ? tz : 'UTC';
  } catch {
    return 'UTC';
  }
}

export function zonedParts(instant: Date, timeZone: string): ZonedParts {
  const out: Record<string, string> = {};
  for (const p of formatterFor(timeZone).formatToParts(instant)) out[p.type] = p.value;
  const hour = Number(out.hour) % 24; // algunos motores devuelven "24" a medianoche
  return {
    year: Number(out.year),
    month: Number(out.month),
    day: Number(out.day),
    hour,
    minute: Number(out.minute),
    second: Number(out.second),
    weekday: WEEKDAYS[out.weekday ?? 'Sun'] ?? 0,
  };
}

/** Desfase de la zona respecto a UTC en ese instante (ms). Madrid en invierno = +3 600 000. */
export function timeZoneOffsetMs(instant: Date, timeZone: string): number {
  const p = zonedParts(instant, timeZone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  const truncated = Math.floor(instant.getTime() / 1000) * 1000;
  return asUtc - truncated;
}

/**
 * Hora de reloj en una zona → instante UTC.
 * - Hora inexistente (salto de primavera, p. ej. 02:30): se desplaza hacia delante (03:30).
 * - Hora ambigua (otoño, 02:30 dos veces): se elige una de las dos de forma estable.
 */
export function zonedToInstant(
  c: { year: number; month: number; day: number; hour?: number; minute?: number; second?: number },
  timeZone: string,
): Date {
  const guess = Date.UTC(c.year, c.month - 1, c.day, c.hour ?? 0, c.minute ?? 0, c.second ?? 0);
  const off1 = timeZoneOffsetMs(new Date(guess), timeZone);
  let t = guess - off1;
  const off2 = timeZoneOffsetMs(new Date(t), timeZone);
  if (off2 !== off1) t = guess - off2;
  return new Date(t);
}

/** Fecha civil (yyyy-MM-dd) de un instante en una zona. */
export function dateKeyInZone(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  return formatDateKey({ year: p.year, month: p.month, day: p.day });
}

/** "HH:mm" de un instante en una zona. */
export function timeInZone(instant: Date, timeZone: string): string {
  const p = zonedParts(instant, timeZone);
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

/** Fecha civil + "HH:mm" en una zona → instante. */
export function instantAt(dateKey: string, time: string, timeZone: string): Date {
  if (!isTimeString(time)) throw new Error(`Hora no válida: ${time}`);
  const { year, month, day } = parseDateKey(dateKey);
  const { hour, minute } = parseTime(time);
  return zonedToInstant({ year, month, day, hour, minute }, timeZone);
}

/** Instante en que empieza el día civil en una zona (00:00 local, o la primera hora válida). */
export function startOfDayInZone(dateKey: string, timeZone: string): Date {
  const { year, month, day } = parseDateKey(dateKey);
  return zonedToInstant({ year, month, day }, timeZone);
}

/** [inicio, fin) de un día civil en una zona. Dura 23, 24 o 25 h según el horario de verano. */
export function dayRangeInZone(dateKey: string, timeZone: string): { start: Date; end: Date } {
  return { start: startOfDayInZone(dateKey, timeZone), end: startOfDayInZone(addDaysToKey(dateKey, 1), timeZone) };
}

/**
 * Resuelve expresiones de día relativas ("hoy", "mañana", "+N días") a una fecha civil
 * en la zona del usuario. Base para que la IA interprete "mañana a las diez" (Fase 2).
 */
export function relativeDateKey(now: Date, timeZone: string, offsetDays: number): string {
  return addDaysToKey(dateKeyInZone(now, timeZone), offsetDays);
}

/** Próxima fecha (estrictamente posterior a hoy) que cae en ese día de la semana. */
export function nextWeekdayKey(now: Date, timeZone: string, weekday: number): string {
  const today = dateKeyInZone(now, timeZone);
  const current = zonedParts(now, timeZone).weekday;
  let diff = (weekday - current + 7) % 7;
  if (diff === 0) diff = 7;
  return addDaysToKey(today, diff);
}
