// Esquemas Zod compartidos (frontend y futuras herramientas de la IA en el servidor).
import { z } from 'zod';
import { MAX_REMINDERS, MAX_REMINDER_OFFSET_MINUTES } from './constants.ts';
import { isDateKey, isTimeString } from './time/dateKeys.ts';
import { isValidTimeZone } from './time/zoned.ts';

export const prioritySchema = z.enum(['low', 'medium', 'high', 'urgent']);
export const recurrenceSchema = z.enum(['none', 'daily', 'weekdays', 'weekly', 'monthly']);
export const dateKeySchema = z.string().refine(isDateKey, 'Fecha no válida');
export const timeSchema = z.string().refine(isTimeString, 'Hora no válida (HH:mm)');
export const timeZoneSchema = z.string().refine((tz) => isValidTimeZone(tz), 'Zona horaria no válida');
export const isoInstantSchema = z.string().datetime({ offset: true });

export const remindersSchema = z
  .array(z.number().int().min(0, 'Antelación no válida').max(MAX_REMINDER_OFFSET_MINUTES, 'Máximo 4 semanas de antelación'))
  .max(MAX_REMINDERS, `Máximo ${MAX_REMINDERS} recordatorios`)
  .refine((r) => new Set(r).size === r.length, 'Recordatorios repetidos');

const ALL_DAY_ISO = /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/;

export const eventSchema = z
  .object({
    title: z.string().trim().min(1, 'Ponle un título').max(200, 'Máximo 200 caracteres'),
    description: z.string().max(5000).nullable(),
    start: isoInstantSchema,
    end: isoInstantSchema,
    allDay: z.boolean(),
    categoryId: z.string().uuid().nullable(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
    priority: prioritySchema,
    location: z.string().max(300).nullable(),
    reminders: remindersSchema,
    recurrenceRule: z.string().max(200).nullable(),
    recurrenceUntil: dateKeySchema.nullable(),
    status: z.enum(['confirmed', 'tentative', 'cancelled']),
    flexibility: z.enum(['fixed', 'flexible']),
    taskId: z.string().uuid().nullable(),
    timezone: timeZoneSchema,
  })
  .refine((e) => new Date(e.end).getTime() > new Date(e.start).getTime(), {
    message: 'La hora de fin debe ser posterior al inicio',
    path: ['end'],
  })
  .refine((e) => !e.allDay || (ALL_DAY_ISO.test(e.start) && ALL_DAY_ISO.test(e.end)), {
    message: 'Un evento de día completo debe usar fechas sin hora',
    path: ['start'],
  })
  .refine((e) => !e.recurrenceUntil || e.recurrenceUntil >= e.start.slice(0, 10), {
    message: 'La repetición no puede terminar antes de empezar',
    path: ['recurrenceUntil'],
  });

export const subtaskSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(300),
  done: z.boolean(),
});

export const taskSchema = z
  .object({
    title: z.string().trim().min(1, 'Ponle un título').max(300, 'Máximo 300 caracteres'),
    notes: z.string().max(10000).nullable(),
    dueDate: dateKeySchema.nullable(),
    priority: prioritySchema,
    status: z.enum(['pending', 'in_progress', 'completed', 'postponed', 'cancelled']),
    categoryId: z.string().uuid().nullable(),
    tags: z.array(z.string().trim().min(1).max(40)).max(20),
    estimatedMinutes: z.number().int().min(1).max(10080).nullable(),
    recurrence: recurrenceSchema,
    seriesId: z.string().uuid().nullable(),
    subtasks: z.array(subtaskSchema).max(100),
  })
  .refine((t) => t.recurrence === 'none' || t.seriesId !== null, {
    message: 'Una tarea recurrente necesita serie',
    path: ['seriesId'],
  });

export const profilePatchSchema = z
  .object({
    displayName: z.string().trim().max(60),
    timezone: timeZoneSchema,
    wakeTime: timeSchema,
    sleepTime: timeSchema,
    weekStartsOn: z.union([z.literal(0), z.literal(1)]),
    slotMinutes: z.union([z.literal(15), z.literal(30)]),
  })
  .partial();

/** Primer mensaje de error legible de una validación Zod. */
export function firstError(err: z.ZodError): string {
  return err.issues[0]?.message ?? 'Datos no válidos';
}
