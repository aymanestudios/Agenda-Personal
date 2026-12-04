// Utilidades de fechas sin dependencias (fáciles de testear).
// Una "dateKey" es una fecha local en formato yyyy-MM-dd.

const pad = (n: number) => String(n).padStart(2, '0');

export function toDateKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
}

export function addDaysToKey(key: string, days: number): string {
  const d = parseDateKey(key);
  d.setDate(d.getDate() + days);
  return toDateKey(d);
}

export function startOfLocalDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addLocalDays(d: Date, days: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + days);
  return r;
}

/** "HH:mm" → Date del día indicado. */
export function atTime(day: Date, hhmm: string): Date {
  const [h, m] = hhmm.split(':').map(Number);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h ?? 0, m ?? 0);
}

/** Date → "HH:mm" local. */
export function toTimeString(d: Date): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Date → "yyyy-MM-ddTHH:mm:ss" local, sin zona (formato que entiende FullCalendar/rrule como hora local). */
export function toLocalIsoNoZone(d: Date): string {
  return `${toDateKey(d)}T${toTimeString(d)}:${pad(d.getSeconds())}`;
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

/** Lunes (weekStartsOn=1) o domingo (0) de la semana de `d`. */
export function startOfWeekLocal(d: Date, weekStartsOn: 0 | 1): Date {
  const day = startOfLocalDay(d);
  const diff = (day.getDay() - weekStartsOn + 7) % 7;
  return addLocalDays(day, -diff);
}
