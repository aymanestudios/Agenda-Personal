// Contexto temporal de cada petición. Se calcula con el reloj del servidor y la zona del perfil:
// el modelo nunca adivina la fecha. Incluye una tira de 15 días con su día de la semana para que
// «este viernes», «el próximo lunes» o «dentro de dos semanas» se resuelvan sin aritmética del modelo.
import type { Profile } from '../types.ts';
import { addDaysToKey, startOfWeekKey, weekdayOfKey } from '../time/dateKeys.ts';
import { dateKeyInZone, timeInZone } from '../time/zoned.ts';

const WEEKDAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export interface TemporalContext {
  now: string;
  today: string;
  time: string;
  timezone: string;
  weekday: string;
  weekStart: string;
  weekEnd: string;
  locale: string;
}

export function temporalContext(now: Date, profile: Pick<Profile, 'timezone' | 'weekStartsOn'>, locale = 'es-ES'): TemporalContext {
  const tz = profile.timezone;
  const today = dateKeyInZone(now, tz);
  const weekStart = startOfWeekKey(today, profile.weekStartsOn);
  return {
    now: now.toISOString(),
    today,
    time: timeInZone(now, tz),
    timezone: tz,
    weekday: WEEKDAYS[weekdayOfKey(today)]!,
    weekStart,
    weekEnd: addDaysToKey(weekStart, 6),
    locale,
  };
}

/** Texto compacto para el prompt dinámico (cambia en cada petición, por eso no se cachea). */
export function renderTemporalContext(
  ctx: TemporalContext,
  profile: Pick<Profile, 'displayName' | 'wakeTime' | 'sleepTime'>,
  extra: string[] = [],
): string {
  const strip: string[] = [];
  for (let i = 0; i < 15; i++) {
    const key = addDaysToKey(ctx.today, i);
    const label = i === 0 ? ' (hoy)' : i === 1 ? ' (mañana)' : i === 2 ? ' (pasado mañana)' : '';
    strip.push(`${WEEKDAYS[weekdayOfKey(key)]} ${key}${label}`);
  }
  return [
    `<contexto_temporal>`,
    `Ahora: ${ctx.weekday} ${ctx.today}, ${ctx.time} (zona ${ctx.timezone}). Semana actual: ${ctx.weekStart} a ${ctx.weekEnd}.`,
    `Próximos días: ${strip.join(' · ')}`,
    `Usuario: ${profile.displayName ? profile.displayName : 'sin nombre'} · se levanta ${profile.wakeTime} · se acuesta ${profile.sleepTime}.`,
    ...extra,
    `</contexto_temporal>`,
  ].join('\n');
}
