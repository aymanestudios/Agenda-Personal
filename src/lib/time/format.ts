// Formateo de fechas para la interfaz con Intl, siempre en la zona del perfil.
// (Sustituye a date-fns: una dependencia menos y sin depender de la zona del dispositivo.)

import { addDaysToKey, dateKeyToUtcDate } from '@shared/time/dateKeys';
import { dateKeyInZone } from '@shared/time/zoned';

const LOCALE = 'es-ES';
const cache = new Map<string, Intl.DateTimeFormat>();

function fmt(timeZone: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = `${timeZone}|${JSON.stringify(options)}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(LOCALE, { timeZone, ...options });
    cache.set(key, f);
  }
  return f;
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** "09:30" de un instante en la zona dada. */
export const fmtTime = (d: Date, tz: string) => fmt(tz, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d);

/** "jueves, 4 de diciembre" de una fecha civil. */
export const fmtKeyLong = (key: string) =>
  fmt('UTC', { weekday: 'long', day: 'numeric', month: 'long' }).format(dateKeyToUtcDate(key));

/** "jue, 4 dic" de una fecha civil. */
export const fmtKeyShort = (key: string) =>
  fmt('UTC', { weekday: 'short', day: 'numeric', month: 'short' }).format(dateKeyToUtcDate(key));

/** "JUE" de una fecha civil. */
export const fmtKeyWeekday = (key: string) =>
  fmt('UTC', { weekday: 'short' }).format(dateKeyToUtcDate(key)).replace('.', '').toUpperCase();

export function fmtRange(start: Date, end: Date, allDay: boolean, tz: string): string {
  if (allDay) return 'Todo el día';
  const sk = dateKeyInZone(start, tz);
  // Un evento que termina justo a medianoche se considera del mismo día.
  const ek = dateKeyInZone(new Date(end.getTime() - 1), tz);
  if (sk === ek) return `${fmtTime(start, tz)} – ${fmtTime(end, tz)}`;
  return `${fmtKeyShort(sk)} ${fmtTime(start, tz)} – ${fmtKeyShort(dateKeyInZone(end, tz))} ${fmtTime(end, tz)}`;
}

/** Etiqueta de fecha de entrega relativa a hoy. */
export function fmtDue(dueKey: string, todayKey: string): string {
  if (dueKey === todayKey) return 'Hoy';
  if (dueKey === addDaysToKey(todayKey, 1)) return 'Mañana';
  if (dueKey === addDaysToKey(todayKey, -1)) return 'Ayer';
  return fmtKeyShort(dueKey);
}
