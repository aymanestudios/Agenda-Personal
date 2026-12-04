import { formatMinutes } from '@/lib/time/duration';

export interface DailySummaryInput {
  greeting: string;
  eventCount: number;
  pendingTasks: number;
  nextEventTitle: string | null;
  nextEventTime: string | null;
  freeMinutes: number;
  importantSoon: Array<{ title: string; daysAway: number }>;
  period: 'morning' | 'afternoon' | 'night';
  completedToday: number;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Resumen del día generado con plantillas locales. No consume tokens de IA. */
export function buildDailySummary(i: DailySummaryInput): string {
  const parts: string[] = [`${i.greeting}.`];

  if (i.period === 'night') {
    parts.push(
      i.completedToday > 0
        ? `Hoy has completado ${plural(i.completedToday, 'tarea', 'tareas')}.`
        : 'Hoy ha sido un día tranquilo en tus tareas.',
    );
    if (i.pendingTasks > 0) {
      parts.push(`Quedan ${plural(i.pendingTasks, 'tarea pendiente', 'tareas pendientes')}; puedes moverlas a mañana si lo necesitas.`);
    }
  } else {
    if (i.eventCount === 0 && i.pendingTasks === 0) {
      parts.push('No tienes compromisos ni tareas para hoy.');
    } else {
      parts.push(
        `Hoy tienes ${plural(i.pendingTasks, 'tarea pendiente', 'tareas pendientes')} y ${plural(i.eventCount, 'evento', 'eventos')}.`,
      );
    }
    if (i.nextEventTitle && i.nextEventTime) {
      parts.push(`Tu próximo compromiso es «${i.nextEventTitle}» a las ${i.nextEventTime}.`);
    }
    if (i.freeMinutes >= 30) {
      parts.push(`Te quedan ${formatMinutes(i.freeMinutes)} libres.`);
    }
  }

  const soon = i.importantSoon[0];
  if (soon) {
    const when = soon.daysAway <= 0 ? 'hoy' : soon.daysAway === 1 ? 'mañana' : `dentro de ${soon.daysAway} días`;
    parts.push(`Recuerda: «${soon.title}» es ${when}.`);
  }
  return parts.join(' ');
}
