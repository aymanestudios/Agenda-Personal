import { format, isSameDay } from 'date-fns';
import { es } from 'date-fns/locale';
import { addDaysToKey, parseDateKey } from './dateKeys';

export const fmtTime = (d: Date) => format(d, 'HH:mm');
export const fmtDayLong = (d: Date) => format(d, "EEEE, d 'de' MMMM", { locale: es });
export const fmtDayShort = (d: Date) => format(d, 'EEE d MMM', { locale: es });
export const fmtWeekdayShort = (d: Date) => format(d, 'EEEEEE', { locale: es });
export const fmtMonthYear = (d: Date) => format(d, 'MMMM yyyy', { locale: es });

export function fmtRange(start: Date, end: Date, allDay: boolean): string {
  if (allDay) return 'Todo el día';
  if (isSameDay(start, end)) return `${fmtTime(start)} – ${fmtTime(end)}`;
  return `${fmtDayShort(start)} ${fmtTime(start)} – ${fmtDayShort(end)} ${fmtTime(end)}`;
}

/** Etiqueta de fecha de entrega relativa a hoy. */
export function fmtDue(dueKey: string, todayKey: string): string {
  if (dueKey === todayKey) return 'Hoy';
  if (dueKey === addDaysToKey(todayKey, 1)) return 'Mañana';
  if (dueKey === addDaysToKey(todayKey, -1)) return 'Ayer';
  return fmtDayShort(parseDateKey(dueKey));
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
