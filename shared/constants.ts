import type { Category, EventStatus, Flexibility, Priority, Profile, RecurrencePreset, TaskStatus } from './types.ts';
import { environmentTimeZone } from './time/zoned.ts';

export const PALETTE = {
  lavender: '#8174E8',
  lavenderStrong: '#6553C7',
  mint: '#52C5AB',
  peach: '#F4B878',
  sun: '#F6D779',
  coral: '#EC7D8D',
  sky: '#6FA8EE',
} as const;

/** Colores elegibles para categorías y eventos. */
export const SWATCHES = [
  PALETTE.lavender,
  PALETTE.mint,
  PALETTE.peach,
  PALETTE.sun,
  PALETTE.coral,
  PALETTE.sky,
  PALETTE.lavenderStrong,
  '#9AA0B8',
];

/** Categorías iniciales (configuración, no datos de ejemplo). En Supabase las crea un trigger. */
export const DEFAULT_CATEGORIES: Array<Omit<Category, 'id'>> = [
  { name: 'Estudios', color: PALETTE.lavender, icon: 'graduation-cap', position: 0 },
  { name: 'Trabajo', color: PALETTE.mint, icon: 'briefcase', position: 1 },
  { name: 'Personal', color: PALETTE.peach, icon: 'heart', position: 2 },
  { name: 'Deporte', color: PALETTE.coral, icon: 'dumbbell', position: 3 },
  { name: 'Ocio', color: PALETTE.sun, icon: 'sparkles', position: 4 },
];

export function defaultProfile(): Profile {
  return {
    displayName: '',
    // Zona del dispositivo solo como valor inicial; después manda la del perfil.
    timezone: environmentTimeZone(),
    wakeTime: '07:30',
    sleepTime: '23:30',
    weekStartsOn: 1,
    slotMinutes: 30,
  };
}

export const PRIORITY_META: Record<Priority, { label: string; weight: number; color: string }> = {
  low: { label: 'Baja', weight: 0, color: '#9AA0B8' },
  medium: { label: 'Media', weight: 1, color: PALETTE.sky },
  high: { label: 'Alta', weight: 2, color: PALETTE.peach },
  urgent: { label: 'Urgente', weight: 3, color: PALETTE.coral },
};

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = {
  pending: 'Pendiente',
  in_progress: 'En progreso',
  completed: 'Completada',
  postponed: 'Pospuesta',
  cancelled: 'Cancelada',
};

export const EVENT_STATUS_LABEL: Record<EventStatus, string> = {
  confirmed: 'Confirmado',
  tentative: 'Provisional',
  cancelled: 'Cancelado',
};

export const FLEXIBILITY_LABEL: Record<Flexibility, string> = {
  fixed: 'Fijo',
  flexible: 'Flexible',
};

export const RECURRENCE_LABEL: Record<RecurrencePreset, string> = {
  none: 'No se repite',
  daily: 'Cada día',
  weekdays: 'De lunes a viernes',
  weekly: 'Cada semana',
  monthly: 'Cada mes',
};

export const MAX_REMINDERS = 5;
/** 4 semanas: antelación máxima de un recordatorio. */
export const MAX_REMINDER_OFFSET_MINUTES = 40320;

export const REMINDER_OPTIONS = [
  { minutes: 0, label: 'Al empezar' },
  { minutes: 5, label: '5 min' },
  { minutes: 10, label: '10 min' },
  { minutes: 15, label: '15 min' },
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 h' },
  { minutes: 1440, label: '1 día' },
];
