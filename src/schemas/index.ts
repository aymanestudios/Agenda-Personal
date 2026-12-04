import { z } from 'zod';

const priority = z.enum(['low', 'medium', 'high', 'urgent']);
const recurrence = z.enum(['none', 'daily', 'weekdays', 'weekly', 'monthly']);
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha no válida');

export const eventSchema = z
  .object({
    title: z.string().trim().min(1, 'Ponle un título').max(200, 'Máximo 200 caracteres'),
    description: z.string().max(5000).nullable(),
    start: z.string().datetime({ offset: true }),
    end: z.string().datetime({ offset: true }),
    allDay: z.boolean(),
    categoryId: z.string().uuid().nullable(),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable(),
    priority,
    location: z.string().max(300).nullable(),
    reminders: z.array(z.number().int().min(0).max(40320)).max(5, 'Máximo 5 recordatorios'),
    recurrenceRule: z.string().max(200).nullable(),
    recurrenceUntil: dateKey.nullable(),
    status: z.enum(['confirmed', 'tentative', 'cancelled']),
    flexibility: z.enum(['fixed', 'flexible']),
    taskId: z.string().uuid().nullable(),
  })
  .refine((e) => new Date(e.end).getTime() > new Date(e.start).getTime(), {
    message: 'La hora de fin debe ser posterior al inicio',
    path: ['end'],
  });

export const taskSchema = z.object({
  title: z.string().trim().min(1, 'Ponle un título').max(300, 'Máximo 300 caracteres'),
  notes: z.string().max(10000).nullable(),
  dueDate: dateKey.nullable(),
  priority,
  status: z.enum(['pending', 'in_progress', 'completed', 'postponed', 'cancelled']),
  categoryId: z.string().uuid().nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  estimatedMinutes: z.number().int().min(1).max(10080).nullable(),
  recurrence,
  subtasks: z.array(z.object({ id: z.string().uuid(), title: z.string().trim().min(1).max(300), done: z.boolean() })).max(100),
});

/** Primer mensaje de error legible de una validación Zod. */
export function firstError(err: z.ZodError): string {
  return err.issues[0]?.message ?? 'Datos no válidos';
}
