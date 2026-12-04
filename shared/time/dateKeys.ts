// Fechas civiles ("dateKey" = yyyy-MM-dd) y horas de reloj ("HH:mm").
// Toda la aritmética se hace en UTC para que NUNCA dependa de la zona del entorno
// (navegador, Node o Deno en el servidor).

const pad = (n: number) => String(n).padStart(2, '0');

export interface CivilDate {
  year: number;
  month: number; // 1-12
  day: number;
}

export function isDateKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const { year, month, day } = parseDateKey(key);
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

export function parseDateKey(key: string): CivilDate {
  const [y, m, d] = key.split('-').map(Number);
  return { year: y ?? 1970, month: m ?? 1, day: d ?? 1 };
}

export function formatDateKey(c: CivilDate): string {
  return `${String(c.year).padStart(4, '0')}-${pad(c.month)}-${pad(c.day)}`;
}

/** Fecha civil → Date a las 00:00 UTC (solo para aritmética/formateo con timeZone 'UTC'). */
export function dateKeyToUtcDate(key: string): Date {
  const { year, month, day } = parseDateKey(key);
  return new Date(Date.UTC(year, month - 1, day));
}

export function addDaysToKey(key: string, days: number): string {
  const d = dateKeyToUtcDate(key);
  d.setUTCDate(d.getUTCDate() + days);
  return formatDateKey({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });
}

/** Suma meses conservando el día; devuelve null si ese día no existe (31 de febrero…), como RFC 5545. */
export function addMonthsToKey(key: string, months: number): string | null {
  const { year, month, day } = parseDateKey(key);
  const d = new Date(Date.UTC(year, month - 1 + months, day));
  if (d.getUTCDate() !== day) return null;
  return formatDateKey({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day });
}

/** 0 = domingo … 6 = sábado. */
export function weekdayOfKey(key: string): number {
  return dateKeyToUtcDate(key).getUTCDay();
}

export function diffDaysBetweenKeys(a: string, b: string): number {
  return Math.round((dateKeyToUtcDate(b).getTime() - dateKeyToUtcDate(a).getTime()) / 86_400_000);
}

export function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Primer día de la semana (lunes=1 o domingo=0) que contiene `key`. */
export function startOfWeekKey(key: string, weekStartsOn: 0 | 1): string {
  const diff = (weekdayOfKey(key) - weekStartsOn + 7) % 7;
  return addDaysToKey(key, -diff);
}

export function isTimeString(t: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
}

export function parseTime(t: string): { hour: number; minute: number } {
  const [h, m] = t.split(':').map(Number);
  return { hour: h ?? 0, minute: m ?? 0 };
}

export function minutesBetween(a: Date, b: Date): number {
  return Math.round((b.getTime() - a.getTime()) / 60000);
}

// ---------- Eventos de día completo ----------
// Se guardan como fechas "flotantes": 00:00 UTC del día civil. Así un cambio de
// zona horaria nunca desplaza el día. El fin es exclusivo (día siguiente).

export function allDayKeyToIso(key: string): string {
  return `${key}T00:00:00.000Z`;
}

export function allDayIsoToKey(iso: string): string {
  return new Date(iso).toISOString().slice(0, 10);
}
