// Tarjetas estructuradas que acompañan a las respuestas del asistente. Las construye el servidor
// a partir de resultados REALES de las herramientas y el cliente las vuelve a validar antes de
// pintarlas con componentes React propios. La IA nunca genera HTML ni JavaScript.
import { z } from 'zod';

const id = z.string().min(1).max(64);
const iso = z.string().datetime({ offset: true });
const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const text = (max: number) => z.string().max(max);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/).nullable();

export const cardEventSchema = z.object({
  id,
  title: text(200),
  start: iso,
  end: iso,
  allDay: z.boolean(),
  minutes: z.number().int().nonnegative(),
  categoryName: text(40).nullable(),
  color,
  reminders: z.array(z.number().int()).max(5),
  location: text(300).nullable(),
  recurring: z.boolean(),
});

export const cardTaskSchema = z.object({
  id,
  title: text(300),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  dueDate: dateKey.nullable(),
  categoryName: text(40).nullable(),
  status: z.enum(['pending', 'in_progress', 'completed', 'postponed', 'cancelled']),
});

const changeSchema = z.object({ op: z.enum(['create', 'update', 'delete']), label: text(200), detail: text(300) });
const conflictSchema = z.object({ title: text(200), start: iso, end: iso });

export const cardSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('event'),
    action: z.enum(['created', 'updated', 'deleted']),
    event: cardEventSchema,
    actionId: id.nullable(),
  }),
  z.object({
    kind: z.literal('task'),
    action: z.enum(['created', 'updated', 'completed', 'reopened', 'deleted']),
    task: cardTaskSchema,
    actionId: id.nullable(),
  }),
  z.object({
    kind: z.literal('agenda'),
    from: dateKey,
    to: dateKey,
    events: z.array(cardEventSchema).max(60),
    tasks: z.array(cardTaskSchema).max(40),
  }),
  z.object({ kind: z.literal('tasks'), title: text(80), tasks: z.array(cardTaskSchema).max(40) }),
  z.object({
    kind: z.literal('slots'),
    date: dateKey,
    slots: z.array(z.object({ start: iso, end: iso, minutes: z.number().int().positive() })).max(20),
  }),
  z.object({
    kind: z.literal('confirmation'),
    actionId: id,
    title: text(120),
    changes: z.array(changeSchema).min(1).max(30),
    conflicts: z.array(conflictSchema).max(20),
    expiresAt: iso,
  }),
  z.object({
    kind: z.literal('plan'),
    actionId: id,
    title: text(200),
    totalMinutes: z.number().int().positive(),
    plannedMinutes: z.number().int().nonnegative(),
    blocks: z.array(z.object({ start: iso, end: iso, minutes: z.number().int().positive() })).max(30),
    conflicts: z.array(conflictSchema).max(20),
    expiresAt: iso,
  }),
  z.object({ kind: z.literal('error'), message: text(300), suggestions: z.array(text(80)).max(4) }),
]);

export type Card = z.infer<typeof cardSchema>;
export type CardEvent = z.infer<typeof cardEventSchema>;
export type CardTask = z.infer<typeof cardTaskSchema>;

/** Valida una lista de tarjetas y descarta las que no cumplan el esquema (nunca se pintan datos no validados). */
export function safeCards(input: unknown): Card[] {
  if (!Array.isArray(input)) return [];
  return input.flatMap((c) => {
    const r = cardSchema.safeParse(c);
    return r.success ? [r.data] : [];
  });
}
