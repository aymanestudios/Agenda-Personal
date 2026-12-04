// Puente entre los instantes de Kairos y FullCalendar.
//
// FullCalendar no sabe usar zonas IANA sin un plugin extra (luxon). En su lugar le damos
// "hora de reloj" de la zona del perfil disfrazada de UTC (timeZone="UTC"): así lo que
// pinta coincide con la zona del perfil, sin depender de la zona del dispositivo y sin
// dependencias nuevas. Al recibir fechas de FullCalendar (arrastrar, seleccionar), se
// leen con getUTC* y se convierten de vuelta a instantes reales con la zona del perfil.

import { zonedParts, zonedToInstant } from '@shared/time/zoned';

const pad = (n: number) => String(n).padStart(2, '0');

/** Instante real → "yyyy-MM-ddTHH:mm:ss" (hora de reloj en `tz`) para FullCalendar. */
export function toFcWall(instant: Date, tz: string): string {
  const p = zonedParts(instant, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

/** Fecha de FullCalendar (hora de reloj disfrazada de UTC) → instante real en `tz`. */
export function fromFcDate(d: Date, tz: string): Date {
  return zonedToInstant(
    {
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    },
    tz,
  );
}

/** Fecha de FullCalendar → fecha civil yyyy-MM-dd (para días completos y rangos). */
export function fcDateToKey(d: Date): string {
  return d.toISOString().slice(0, 10);
}
