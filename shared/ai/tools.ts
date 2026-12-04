// Herramientas del asistente: esquemas estrictos + validación independiente del modelo + ejecución
// contra el Repository. El usuario NUNCA viene en los argumentos: el Repository ya está ligado a
// la sesión autenticada (en Supabase, RLS aplica a cada consulta).
import { z } from 'zod/v4';
import type { CalendarEvent, Category, EventPatch, NewEvent, Profile, Task, TaskPatch } from '../types.ts';
import type { Repository } from '../data/repository.ts';
import { addDaysToKey, allDayIsoToKey, allDayKeyToIso, compareKeys, diffDaysBetweenKeys, isDateKey } from '../time/dateKeys.ts';
import { dateKeyInZone, instantAt, timeInZone } from '../time/zoned.ts';
import { agendaBetween, freeSlotsForDay, queryRangeForDays } from '../time/agenda.ts';
import { dayRangeInZone } from '../time/zoned.ts';
import { findConflicts } from '../time/conflicts.ts';
import { presetToRule, ruleToPreset } from '../time/recurrence.ts';
import { filterTasks, isOpen, sortTasks, type TaskView } from '../tasks/filters.ts';
import { eventSchema, taskSchema, firstError as firstV3Error } from '../schemas.ts';
import type { Card, CardEvent, CardTask } from './cards.ts';
import { executeOps, getEventById, reverseOps, type Op } from './ops.ts';
import { planBlocks } from './planner.ts';
import type { ActionStore, PreferenceStore, StoredAction } from './store.ts';
import type { ToolSpec } from './provider.ts';

// ---------- Contexto ----------

export interface Ref {
  type: 'event' | 'task';
  id: string;
  title: string;
}

export interface ToolContext {
  repo: Repository;
  actions: ActionStore;
  prefs: PreferenceStore;
  now: Date;
  profile: Profile;
  conversationId: string | null;
  newId: () => string;
  /** Id determinista para esta petición: un reintento produce los mismos ids. */
  stableId: (key: string) => Promise<string>;
  state: {
    autoWrites: number;
    cards: Card[];
    touched: { events: boolean; tasks: boolean };
    categories?: Category[];
  };
}

export type ToolResult = Record<string, unknown>;

interface ToolDef<S extends z.ZodType> {
  name: string;
  description: string;
  /** Texto de actividad real que ve el usuario mientras se ejecuta. */
  label: string;
  schema: S;
  run: (ctx: ToolContext, input: z.infer<S>, toolUseId: string) => Promise<ToolResult>;
}

const def = <S extends z.ZodType>(d: ToolDef<S>) => d as unknown as ToolDef<z.ZodType>;

/** Escrituras automáticas por petición antes de exigir confirmación (evita cambios masivos sin revisar). */
export const AUTO_WRITE_LIMIT = 5;
/** Un evento creado hace menos de esto se puede mover sin confirmar («mejor a las once»). */
const FRESH_EVENT_MS = 30 * 60_000;
const PROPOSAL_TTL_MS = 30 * 60_000;

// ---------- Esquemas reutilizables ----------

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isDateKey).describe('Fecha yyyy-MM-dd');
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).describe('Hora local HH:mm (24 h)');
const uuid = z.string().regex(/^[0-9a-f-]{36}$/i).describe('Id devuelto por otra herramienta');
const title = (max: number) => z.string().trim().min(1).max(max);
const priority = z.enum(['low', 'medium', 'high', 'urgent']);
const recurrence = z.enum(['none', 'daily', 'weekdays', 'weekly', 'monthly']);

// ---------- Utilidades ----------

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim();

async function categories(ctx: ToolContext) {
  ctx.state.categories ??= await ctx.repo.listCategories();
  return ctx.state.categories;
}

async function categoryId(ctx: ToolContext, name: string | undefined | null): Promise<string | null | { error: string }> {
  if (name === undefined || name === null || name === '') return null;
  const list = await categories(ctx);
  const found = list.find((c) => norm(c.name) === norm(name));
  if (!found) return { error: `No existe la categoría «${name}». Disponibles: ${list.map((c) => c.name).join(', ')}` };
  return found.id;
}

const fail = (code: string, message: string): ToolResult => ({ ok: false, code, message });
const tz = (ctx: ToolContext) => ctx.profile.timezone;

function minutes(a: Date | string, b: Date | string) {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000);
}

function toCardEvent(e: CalendarEvent, cats: Category[], occ?: { start: Date; end: Date }): CardEvent {
  const cat = cats.find((c) => c.id === e.categoryId);
  const start = occ?.start ?? new Date(e.start);
  const end = occ?.end ?? new Date(e.end);
  return {
    id: e.id,
    title: e.title,
    start: start.toISOString(),
    end: end.toISOString(),
    allDay: e.allDay,
    minutes: e.allDay ? 0 : minutes(start, end),
    categoryName: cat?.name ?? null,
    color: e.color ?? cat?.color ?? null,
    reminders: e.reminders.slice(0, 5),
    location: e.location,
    recurring: !!e.recurrenceRule,
  };
}

function toCardTask(t: Task, cats: Category[]): CardTask {
  return {
    id: t.id,
    title: t.title,
    priority: t.priority,
    dueDate: t.dueDate,
    categoryName: cats.find((c) => c.id === t.categoryId)?.name ?? null,
    status: t.status,
  };
}

/** Resumen compacto para el modelo (menos tokens que el objeto completo). */
function eventForModel(e: CalendarEvent, zone: string, occ?: { start: Date; end: Date }) {
  const s = occ?.start ?? new Date(e.start);
  const en = occ?.end ?? new Date(e.end);
  return {
    id: e.id,
    title: e.title,
    date: e.allDay ? allDayIsoToKey(s.toISOString()) : dateKeyInZone(s, zone),
    ...(e.allDay ? { allDay: true } : { start: timeInZone(s, zone), end: timeInZone(en, zone) }),
    ...(e.recurrenceRule ? { repeats: ruleToPreset(e.recurrenceRule) } : {}),
    ...(e.flexibility === 'fixed' ? {} : { flexible: true }),
    ...(e.location ? { location: e.location } : {}),
  };
}

const taskForModel = (t: Task) => ({
  id: t.id,
  title: t.title,
  due: t.dueDate,
  priority: t.priority,
  status: t.status,
  ...(t.recurrence !== 'none' ? { repeats: t.recurrence } : {}),
  ...(t.subtasks.length ? { subtasks: `${t.subtasks.filter((s) => s.done).length}/${t.subtasks.length}` } : {}),
});

async function eventsBetweenKeys(ctx: ToolContext, fromKey: string, toKey: string) {
  return ctx.repo.listEvents(queryRangeForDays(fromKey, toKey, tz(ctx)));
}

interface Window {
  start: string;
  end: string;
  allDay: boolean;
}

function windowFor(
  zone: string,
  w: { date: string; start?: string; end?: string; durationMinutes?: number; allDay?: boolean },
  defaultMinutes = 60,
): Window {
  if (w.allDay || !w.start) {
    const days = w.durationMinutes && w.allDay ? Math.max(1, Math.round(w.durationMinutes / 1440)) : 1;
    return { start: allDayKeyToIso(w.date), end: allDayKeyToIso(addDaysToKey(w.date, days)), allDay: true };
  }
  const s = instantAt(w.date, w.start, zone);
  let e: Date;
  if (w.end) {
    e = instantAt(w.date, w.end, zone);
    if (e <= s) e = instantAt(addDaysToKey(w.date, 1), w.end, zone); // cruza medianoche
  } else {
    e = new Date(s.getTime() + (w.durationMinutes ?? defaultMinutes) * 60_000);
  }
  return { start: s.toISOString(), end: e.toISOString(), allDay: false };
}

async function conflictsOf(ctx: ToolContext, win: Window, excludeId?: string) {
  if (win.allDay) return [];
  const zone = tz(ctx);
  const from = dateKeyInZone(new Date(win.start), zone);
  const to = dateKeyInZone(new Date(win.end), zone);
  const events = await eventsBetweenKeys(ctx, from, to);
  return findConflicts({ id: excludeId, start: new Date(win.start), end: new Date(win.end), allDay: false }, events, zone).map((e) => {
    const occ = agendaBetween([e], new Date(win.start), new Date(win.end), zone)[0];
    return { title: e.title, start: (occ?.start ?? new Date(e.start)).toISOString(), end: (occ?.end ?? new Date(e.end)).toISOString() };
  });
}

const conflictSig = (c: Array<{ title: string; start: string }>) =>
  c
    .map((x) => `${x.start}|${x.title}`)
    .sort()
    .join(';');

/** Guarda una propuesta pendiente de confirmación y prepara su tarjeta. */
async function propose(
  ctx: ToolContext,
  toolName: string,
  toolUseId: string,
  ops: Op[],
  title: string,
  changes: Array<{ op: 'create' | 'update' | 'delete'; label: string; detail: string }>,
  conflicts: Array<{ title: string; start: string; end: string }>,
  plan?: { totalMinutes: number; plannedMinutes: number; blocks: Array<{ start: string; end: string; minutes: number }> },
): Promise<ToolResult> {
  const id = await ctx.stableId(`proposal:${toolUseId}`);
  const expiresAt = new Date(ctx.now.getTime() + PROPOSAL_TTL_MS).toISOString();
  const preview: Card = plan
    ? { kind: 'plan', actionId: id, title, ...plan, conflicts, expiresAt }
    : { kind: 'confirmation', actionId: id, title, changes, conflicts, expiresAt };
  const action: StoredAction = {
    id,
    conversationId: ctx.conversationId,
    toolName,
    status: 'proposed',
    ops,
    undo: null,
    preview,
    conflictSignature: conflictSig(conflicts),
    idempotencyKey: `proposal:${id}`,
    expiresAt,
    createdAt: ctx.now.toISOString(),
  };
  await ctx.actions.save(action);
  ctx.state.cards.push(preview);
  return {
    status: 'needs_confirmation',
    actionId: id,
    message: 'Pendiente: el usuario debe confirmarlo en la tarjeta. No digas que está hecho.',
    ...(conflicts.length ? { conflicts: conflicts.map((c) => c.title) } : {}),
  };
}

/** Ejecuta escrituras automáticas y las registra (con su deshacer). */
async function apply(ctx: ToolContext, toolName: string, toolUseId: string, ops: Op[]) {
  const id = await ctx.stableId(`action:${toolUseId}`);
  const existing = await ctx.actions.findByKey(`action:${id}`);
  const exec = await executeOps(ctx.repo, ops, ctx.newId);
  ctx.state.touched.events ||= exec.touched.events;
  ctx.state.touched.tasks ||= exec.touched.tasks;
  if (exec.allOk && !exec.undo.length) return { actionId: null, exec }; // nada cambió (idempotente): no se registra
  const action: StoredAction = {
    id,
    conversationId: ctx.conversationId,
    toolName,
    status: exec.undo.length ? 'applied' : 'failed',
    ops,
    undo: exec.undo,
    preview: null,
    conflictSignature: null,
    idempotencyKey: `action:${id}`,
    expiresAt: null,
    createdAt: existing?.createdAt ?? ctx.now.toISOString(),
  };
  await ctx.actions.save(action);
  ctx.state.autoWrites += 1;
  return { actionId: id as string | null, exec };
}

const needsConfirmationForVolume = (ctx: ToolContext) => ctx.state.autoWrites >= AUTO_WRITE_LIMIT;

async function loadTask(ctx: ToolContext, id: string) {
  const all = await ctx.repo.listTasks();
  return all.find((t) => t.id === id) ?? null;
}

function validateEvent(data: NewEvent): string | null {
  const r = eventSchema.safeParse(data);
  return r.success ? null : firstV3Error(r.error);
}

function validateTask(data: Parameters<typeof taskSchema.safeParse>[0]): string | null {
  const r = taskSchema.safeParse(data);
  return r.success ? null : firstV3Error(r.error);
}

// ---------- Definiciones ----------

export const TOOLS: ToolDef<z.ZodType>[] = [
  def({
    name: 'get_current_datetime',
    description: 'Fecha, hora y zona horaria actuales del usuario (ya están en el contexto; úsala solo si dudas).',
    label: 'Mirando la hora',
    schema: z.object({}).strict(),
    async run(ctx) {
      const zone = tz(ctx);
      return { ok: true, today: dateKeyInZone(ctx.now, zone), time: timeInZone(ctx.now, zone), timezone: zone };
    },
  }),
  def({
    name: 'get_agenda',
    description: 'Eventos (con repeticiones) y tareas con fecha entre dos días, ambos incluidos. Máximo 14 días. Úsala para «¿qué tengo hoy/mañana/esta semana?».',
    label: 'Consultando tu calendario',
    schema: z.object({ from: dateKey, to: dateKey.optional() }).strict(),
    async run(ctx, input) {
      const to = input.to ?? input.from;
      if (compareKeys(to, input.from) < 0) return fail('validation', '«to» es anterior a «from»');
      if (diffDaysBetweenKeys(input.from, to) > 13) return fail('validation', 'Máximo 14 días por consulta');
      const zone = tz(ctx);
      const events = await eventsBetweenKeys(ctx, input.from, to);
      const items = agendaBetween(events, dayRangeInZone(input.from, zone).start, dayRangeInZone(to, zone).end, zone);
      const tasks = sortTasks((await ctx.repo.listTasks()).filter((t) => t.dueDate && t.dueDate >= input.from && t.dueDate <= to && isOpen(t)));
      const cats = await categories(ctx);
      ctx.state.cards.push({
        kind: 'agenda',
        from: input.from,
        to,
        events: items.slice(0, 60).map((i) => toCardEvent(i.event, cats, i)),
        tasks: tasks.slice(0, 40).map((t) => toCardTask(t, cats)),
      });
      return {
        ok: true,
        events: items.slice(0, 60).map((i) => eventForModel(i.event, zone, i)),
        tasks: tasks.slice(0, 40).map(taskForModel),
      };
    },
  }),
  def({
    name: 'search_events',
    description: 'Busca eventos por texto (título, lugar o descripción). Por defecto de hace 7 días a dentro de 60. Úsala para encontrar el id de «lo de programación», «el médico»…',
    label: 'Buscando en tu calendario',
    schema: z.object({ query: title(100), from: dateKey.optional(), to: dateKey.optional() }).strict(),
    async run(ctx, input) {
      const zone = tz(ctx);
      const today = dateKeyInZone(ctx.now, zone);
      const from = input.from ?? addDaysToKey(today, -7);
      const to = input.to ?? addDaysToKey(today, 60);
      if (diffDaysBetweenKeys(from, to) > 120) return fail('validation', 'Rango máximo de 120 días');
      const q = norm(input.query);
      const events = (await eventsBetweenKeys(ctx, from, to)).filter((e) =>
        [e.title, e.location ?? '', e.description ?? ''].some((f) => norm(f).includes(q)),
      );
      const items = agendaBetween(events, dayRangeInZone(from, zone).start, dayRangeInZone(to, zone).end, zone);
      // Una entrada por evento (la próxima ocurrencia a partir de hoy si es una serie).
      const seen = new Set<string>();
      const firstUpcoming = items
        .filter((i) => i.end.getTime() >= ctx.now.getTime() || !i.event.recurrenceRule)
        .filter((i) => (seen.has(i.event.id) ? false : (seen.add(i.event.id), true)));
      return { ok: true, matches: firstUpcoming.slice(0, 15).map((i) => eventForModel(i.event, zone, i)) };
    },
  }),
  def({
    name: 'get_tasks',
    description: 'Lista tareas. view: today (de hoy y atrasadas), upcoming, overdue, inbox (sin categoría), nodate, completed o all. query filtra por texto; category por nombre de categoría.',
    label: 'Buscando tareas',
    schema: z
      .object({
        view: z.enum(['today', 'upcoming', 'overdue', 'inbox', 'nodate', 'completed', 'all']).optional(),
        query: z.string().max(100).optional(),
        category: z.string().max(40).optional(),
      })
      .strict(),
    async run(ctx, input) {
      const today = dateKeyInZone(ctx.now, tz(ctx));
      let tasks = await ctx.repo.listTasks();
      tasks = !input.view || input.view === 'all' ? sortTasks(tasks.filter(isOpen)) : filterTasks(tasks, input.view as TaskView, today);
      if (input.query) {
        const q = norm(input.query);
        tasks = tasks.filter((t) => norm(t.title).includes(q) || t.tags.some((g) => norm(g).includes(q)) || norm(t.notes ?? '').includes(q));
      }
      if (input.category) {
        const cid = await categoryId(ctx, input.category);
        if (typeof cid === 'object' && cid) return fail('not_found', cid.error);
        tasks = tasks.filter((t) => t.categoryId === cid);
      }
      const cats = await categories(ctx);
      ctx.state.cards.push({ kind: 'tasks', title: 'Tareas', tasks: tasks.slice(0, 40).map((t) => toCardTask(t, cats)) });
      return { ok: true, count: tasks.length, tasks: tasks.slice(0, 30).map(taskForModel) };
    },
  }),
  def({
    name: 'get_upcoming_deadlines',
    description: 'Tareas pendientes con fecha límite en los próximos N días (incluye atrasadas) y eventos de día completo (exámenes, entregas).',
    label: 'Revisando fechas límite',
    schema: z.object({ days: z.number().int().min(1).max(60).optional() }).strict(),
    async run(ctx, input) {
      const zone = tz(ctx);
      const today = dateKeyInZone(ctx.now, zone);
      const end = addDaysToKey(today, (input.days ?? 7) - 1);
      const tasks = sortTasks((await ctx.repo.listTasks()).filter((t) => isOpen(t) && t.dueDate && t.dueDate <= end));
      const events = await eventsBetweenKeys(ctx, today, end);
      const allDay = agendaBetween(events, dayRangeInZone(today, zone).start, dayRangeInZone(end, zone).end, zone).filter((i) => i.event.allDay);
      const cats = await categories(ctx);
      ctx.state.cards.push({ kind: 'tasks', title: 'Próximas fechas límite', tasks: tasks.slice(0, 40).map((t) => toCardTask(t, cats)) });
      return { ok: true, tasks: tasks.slice(0, 30).map(taskForModel), allDayEvents: allDay.slice(0, 20).map((i) => eventForModel(i.event, zone, i)) };
    },
  }),
  def({
    name: 'get_available_slots',
    description: 'Huecos libres reales de un día (entre que el usuario se levanta y se acuesta, desde ahora si es hoy). Opcional: duración mínima y franja.',
    label: 'Comprobando disponibilidad',
    schema: z
      .object({ date: dateKey, minMinutes: z.number().int().min(15).max(600).optional(), between: z.object({ start: hhmm, end: hhmm }).strict().optional() })
      .strict(),
    async run(ctx, input) {
      const zone = tz(ctx);
      const events = await eventsBetweenKeys(ctx, input.date, input.date);
      let slots = freeSlotsForDay(events, input.date, ctx.profile, zone, ctx.now, input.minMinutes ?? 30);
      if (input.between) {
        const lo = instantAt(input.date, input.between.start, zone).getTime();
        const hi = instantAt(input.date, input.between.end, zone).getTime();
        slots = slots
          .map((s) => ({ start: new Date(Math.max(lo, s.start.getTime())), end: new Date(Math.min(hi, s.end.getTime())) }))
          .filter((s) => minutes(s.start, s.end) >= (input.minMinutes ?? 30));
      }
      const out = slots.slice(0, 20).map((s) => ({ start: s.start.toISOString(), end: s.end.toISOString(), minutes: minutes(s.start, s.end) }));
      ctx.state.cards.push({ kind: 'slots', date: input.date, slots: out });
      return { ok: true, slots: slots.slice(0, 20).map((s) => ({ start: timeInZone(s.start, zone), end: timeInZone(s.end, zone), minutes: minutes(s.start, s.end) })) };
    },
  }),
  def({
    name: 'detect_conflicts',
    description: 'Comprueba si una franja choca con eventos existentes.',
    label: 'Detectando conflictos',
    schema: z.object({ date: dateKey, start: hhmm, end: hhmm, excludeEventId: uuid.optional() }).strict(),
    async run(ctx, input) {
      const conflicts = await conflictsOf(ctx, windowFor(tz(ctx), input), input.excludeEventId);
      return { ok: true, conflicts: conflicts.map((c) => ({ title: c.title, start: timeInZone(new Date(c.start), tz(ctx)), end: timeInZone(new Date(c.end), tz(ctx)) })) };
    },
  }),
  def({
    name: 'get_categories',
    description: 'Categorías del usuario (nombre y color).',
    label: 'Mirando tus categorías',
    schema: z.object({}).strict(),
    async run(ctx) {
      return { ok: true, categories: (await categories(ctx)).map((c) => c.name) };
    },
  }),
  def({
    name: 'get_user_preferences',
    description: 'Preferencias guardadas del usuario (horarios, hábitos) que ha pedido recordar.',
    label: 'Revisando tus preferencias',
    schema: z.object({}).strict(),
    async run(ctx) {
      const prefs = await ctx.prefs.list();
      return {
        ok: true,
        wakeTime: ctx.profile.wakeTime,
        sleepTime: ctx.profile.sleepTime,
        preferences: prefs.filter((p) => p.source === 'explicit').map((p) => ({ key: p.key, value: p.value })),
      };
    },
  }),
  def({
    name: 'save_preference',
    description: 'Guarda una preferencia que el usuario ha pedido EXPLÍCITAMENTE recordar (p. ej. «estudio mejor por la tarde»). Nunca guardes deducciones ni datos sensibles (salud, etc.). Dile al usuario qué has guardado.',
    label: 'Guardando preferencia',
    schema: z.object({ key: z.string().trim().min(1).max(80), value: z.string().trim().min(1).max(300) }).strict(),
    async run(ctx, input) {
      await ctx.prefs.save({ key: input.key, value: input.value, source: 'explicit' });
      return { ok: true, saved: input };
    },
  }),
  def({
    name: 'create_event',
    description: 'Crea un evento. Sin start = día completo. Sin end se usa durationMinutes (por defecto 60). category por nombre. reminders = minutos de antelación.',
    label: 'Creando el evento',
    schema: z
      .object({
        title: title(200),
        date: dateKey,
        start: hhmm.optional(),
        end: hhmm.optional(),
        durationMinutes: z.number().int().min(5).max(1440).optional(),
        allDay: z.boolean().optional(),
        category: z.string().max(40).optional(),
        reminders: z.array(z.number().int().min(0).max(40320)).max(5).optional(),
        recurrence: recurrence.optional(),
        until: dateKey.optional(),
        location: z.string().max(300).optional(),
        description: z.string().max(2000).optional(),
        flexible: z.boolean().optional(),
      })
      .strict(),
    async run(ctx, input, toolUseId) {
      const zone = tz(ctx);
      const cid = await categoryId(ctx, input.category);
      if (cid && typeof cid === 'object') return fail('not_found', cid.error);
      const win = windowFor(zone, input);
      const data: NewEvent = {
        title: input.title,
        description: input.description ?? null,
        start: win.start,
        end: win.end,
        allDay: win.allDay,
        categoryId: cid as string | null,
        color: null,
        priority: 'medium',
        location: input.location ?? null,
        reminders: [...new Set(input.reminders ?? [])],
        recurrenceRule: presetToRule(input.recurrence ?? 'none'),
        recurrenceUntil: input.until ?? null,
        status: 'confirmed',
        flexibility: input.flexible ? 'flexible' : 'fixed',
        taskId: null,
        timezone: zone,
      };
      const invalid = validateEvent(data);
      if (invalid) return fail('validation', invalid);
      const id = await ctx.stableId(`event:${toolUseId}`);
      const ops: Op[] = [{ op: 'create_event', id, data }];
      const conflicts = await conflictsOf(ctx, win);
      const recurring = !!data.recurrenceRule;
      if (conflicts.length || recurring || needsConfirmationForVolume(ctx)) {
        return propose(
          ctx,
          'create_event',
          toolUseId,
          ops,
          conflicts.length ? 'Crear evento con conflicto' : recurring ? 'Crear evento que se repite' : 'Crear evento',
          [{ op: 'create', label: data.title, detail: describeWindow(win, zone, data.recurrenceRule) }],
          conflicts,
        );
      }
      const { actionId, exec } = await apply(ctx, 'create_event', toolUseId, ops);
      const r = exec.results[0]!;
      if (!r.ok || !r.event) return fail('internal', r.error ?? 'No se pudo crear el evento');
      ctx.state.cards.push({ kind: 'event', action: 'created', event: toCardEvent(r.event, await categories(ctx)), actionId });
      return { ok: true, ref: { type: 'event', id: r.event.id, title: r.event.title }, event: eventForModel(r.event, zone) };
    },
  }),
  def({
    name: 'update_event',
    description: 'Modifica o mueve un evento existente (por id). Si solo das start, conserva la duración. Para series cambia toda la serie.',
    label: 'Actualizando tu agenda',
    schema: z
      .object({
        eventId: uuid,
        title: title(200).optional(),
        date: dateKey.optional(),
        start: hhmm.optional(),
        end: hhmm.optional(),
        durationMinutes: z.number().int().min(5).max(1440).optional(),
        category: z.string().max(40).optional(),
        reminders: z.array(z.number().int().min(0).max(40320)).max(5).optional(),
        location: z.string().max(300).nullable().optional(),
        description: z.string().max(2000).nullable().optional(),
      })
      .strict(),
    async run(ctx, input, toolUseId) {
      const zone = tz(ctx);
      const ev = await getEventById(ctx.repo, input.eventId);
      if (!ev) return fail('not_found', 'No encuentro ese evento. Búscalo con search_events.');
      const patch: EventPatch = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.location !== undefined) patch.location = input.location;
      if (input.description !== undefined) patch.description = input.description;
      if (input.reminders !== undefined) patch.reminders = [...new Set(input.reminders)];
      if (input.category !== undefined) {
        const cid = await categoryId(ctx, input.category);
        if (cid && typeof cid === 'object') return fail('not_found', cid.error);
        patch.categoryId = cid as string | null;
      }
      const moves = input.date !== undefined || input.start !== undefined || input.end !== undefined || input.durationMinutes !== undefined;
      let win: Window | null = null;
      if (moves) {
        const curStart = new Date(ev.start);
        const curDate = ev.allDay ? allDayIsoToKey(ev.start) : dateKeyInZone(curStart, zone);
        const dur = ev.allDay ? 60 : minutes(ev.start, ev.end);
        win = windowFor(zone, {
          date: input.date ?? curDate,
          start: input.start ?? (ev.allDay ? undefined : timeInZone(curStart, zone)),
          end: input.end,
          durationMinutes: input.durationMinutes ?? dur,
          allDay: ev.allDay && !input.start,
        });
        patch.start = win.start;
        patch.end = win.end;
        patch.allDay = win.allDay;
      }
      if (!Object.keys(patch).length) return fail('validation', 'No hay cambios');
      const invalid = validateEvent({ ...ev, ...patch });
      if (invalid) return fail('validation', invalid);
      const ops: Op[] = [{ op: 'update_event', id: ev.id, patch }];
      const conflicts = win ? await conflictsOf(ctx, win, ev.id) : [];
      const fresh = ctx.now.getTime() - new Date(ev.createdAt).getTime() < FRESH_EVENT_MS;
      const movingFixed = moves && ev.flexibility === 'fixed' && !fresh;
      if (conflicts.length || movingFixed || ev.recurrenceRule || needsConfirmationForVolume(ctx)) {
        return propose(
          ctx,
          'update_event',
          toolUseId,
          ops,
          ev.recurrenceRule ? 'Cambiar toda la serie' : movingFixed ? 'Mover un evento fijo' : 'Modificar evento',
          [{ op: 'update', label: ev.title, detail: win ? describeWindow(win, zone, null) : 'Cambia detalles del evento' }],
          conflicts,
        );
      }
      const { actionId, exec } = await apply(ctx, 'update_event', toolUseId, ops);
      const r = exec.results[0]!;
      if (!r.ok || !r.event) return fail('internal', r.error ?? 'No se pudo actualizar');
      ctx.state.cards.push({ kind: 'event', action: 'updated', event: toCardEvent(r.event, await categories(ctx)), actionId });
      return { ok: true, ref: { type: 'event', id: r.event.id, title: r.event.title }, event: eventForModel(r.event, zone) };
    },
  }),
  def({
    name: 'add_reminder',
    description: 'Añade un recordatorio a un evento: minutos antes del inicio.',
    label: 'Configurando el recordatorio',
    schema: z.object({ eventId: uuid, minutesBefore: z.number().int().min(0).max(40320) }).strict(),
    async run(ctx, input, toolUseId) {
      const ev = await getEventById(ctx.repo, input.eventId);
      if (!ev) return fail('not_found', 'No encuentro ese evento');
      if (ev.reminders.includes(input.minutesBefore)) return { ok: true, alreadyExisted: true };
      if (ev.reminders.length >= 5) return fail('validation', 'Máximo 5 recordatorios por evento');
      const ops: Op[] = [{ op: 'update_event', id: ev.id, patch: { reminders: [...ev.reminders, input.minutesBefore] } }];
      const { actionId, exec } = await apply(ctx, 'add_reminder', toolUseId, ops);
      const r = exec.results[0]!;
      if (!r.ok || !r.event) return fail('internal', r.error ?? 'No se pudo añadir');
      ctx.state.cards.push({ kind: 'event', action: 'updated', event: toCardEvent(r.event, await categories(ctx)), actionId });
      return { ok: true, ref: { type: 'event', id: ev.id, title: ev.title }, reminders: r.event.reminders };
    },
  }),
  def({
    name: 'delete_event',
    description: 'Elimina un evento (siempre requiere confirmación del usuario).',
    label: 'Preparando la eliminación',
    schema: z.object({ eventId: uuid }).strict(),
    async run(ctx, input, toolUseId) {
      const ev = await getEventById(ctx.repo, input.eventId);
      if (!ev) return fail('not_found', 'No encuentro ese evento');
      const win = { start: ev.start, end: ev.end, allDay: ev.allDay };
      return propose(ctx, 'delete_event', toolUseId, [{ op: 'delete_event', id: ev.id }], ev.recurrenceRule ? 'Eliminar toda la serie' : 'Eliminar evento', [
        { op: 'delete', label: ev.title, detail: describeWindow(win, tz(ctx), ev.recurrenceRule) },
      ], []);
    },
  }),
  def({
    name: 'create_task',
    description: 'Crea una tarea. Para varias tareas, llama una vez por tarea. category por nombre.',
    label: 'Creando la tarea',
    schema: z
      .object({
        title: title(300),
        dueDate: dateKey.optional(),
        priority: priority.optional(),
        category: z.string().max(40).optional(),
        estimatedMinutes: z.number().int().min(1).max(10080).optional(),
        recurrence: recurrence.optional(),
        subtasks: z.array(title(300)).max(20).optional(),
        tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
        notes: z.string().max(2000).optional(),
      })
      .strict(),
    async run(ctx, input, toolUseId) {
      const cid = await categoryId(ctx, input.category);
      if (cid && typeof cid === 'object') return fail('not_found', cid.error);
      const id = await ctx.stableId(`task:${toolUseId}`);
      const rec = input.recurrence ?? 'none';
      if (rec !== 'none' && !input.dueDate) return fail('validation', 'Una tarea que se repite necesita fecha');
      const data = {
        title: input.title,
        notes: input.notes ?? null,
        dueDate: input.dueDate ?? null,
        priority: input.priority ?? 'medium',
        status: 'pending' as const,
        categoryId: cid as string | null,
        tags: input.tags ?? [],
        estimatedMinutes: input.estimatedMinutes ?? null,
        recurrence: rec,
        seriesId: rec === 'none' ? null : id,
        subtasks: await Promise.all((input.subtasks ?? []).map(async (t: string, i: number) => ({ id: await ctx.stableId(`sub:${toolUseId}:${i}`), title: t, done: false }))),
      };
      const invalid = validateTask(data);
      if (invalid) return fail('validation', invalid);
      const ops: Op[] = [{ op: 'create_task', id, data }];
      if (needsConfirmationForVolume(ctx)) {
        return propose(ctx, 'create_task', toolUseId, ops, 'Crear tarea', [{ op: 'create', label: data.title, detail: data.dueDate ?? 'Sin fecha' }], []);
      }
      const { actionId, exec } = await apply(ctx, 'create_task', toolUseId, ops);
      const r = exec.results[0]!;
      if (!r.ok || !r.task) return fail('internal', r.error ?? 'No se pudo crear la tarea');
      ctx.state.cards.push({ kind: 'task', action: 'created', task: toCardTask(r.task, await categories(ctx)), actionId });
      return { ok: true, ref: { type: 'task', id: r.task.id, title: r.task.title }, task: taskForModel(r.task) };
    },
  }),
  def({
    name: 'update_task',
    description: 'Modifica o reprograma una tarea (por id). dueDate null = sin fecha. status cancelled requiere confirmación.',
    label: 'Actualizando la tarea',
    schema: z
      .object({
        taskId: uuid,
        title: title(300).optional(),
        dueDate: dateKey.nullable().optional(),
        priority: priority.optional(),
        category: z.string().max(40).nullable().optional(),
        estimatedMinutes: z.number().int().min(1).max(10080).nullable().optional(),
        status: z.enum(['pending', 'in_progress', 'postponed', 'cancelled']).optional(),
        notes: z.string().max(2000).nullable().optional(),
      })
      .strict(),
    async run(ctx, input, toolUseId) {
      const t = await loadTask(ctx, input.taskId);
      if (!t) return fail('not_found', 'No encuentro esa tarea. Búscala con get_tasks.');
      const patch: TaskPatch = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.dueDate !== undefined) patch.dueDate = input.dueDate;
      if (input.priority !== undefined) patch.priority = input.priority;
      if (input.estimatedMinutes !== undefined) patch.estimatedMinutes = input.estimatedMinutes;
      if (input.status !== undefined) {
        patch.status = input.status;
        patch.completedAt = null;
      }
      if (input.notes !== undefined) patch.notes = input.notes;
      if (input.category !== undefined) {
        const cid = await categoryId(ctx, input.category);
        if (cid && typeof cid === 'object') return fail('not_found', cid.error);
        patch.categoryId = cid as string | null;
      }
      if (!Object.keys(patch).length) return fail('validation', 'No hay cambios');
      if (t.recurrence !== 'none' && patch.dueDate === null) return fail('validation', 'Una tarea que se repite necesita fecha');
      const invalid = validateTask({ ...t, ...patch });
      if (invalid) return fail('validation', invalid);
      const ops: Op[] = [{ op: 'update_task', id: t.id, patch }];
      if (patch.status === 'cancelled' || (input.notes !== undefined && t.notes) || needsConfirmationForVolume(ctx)) {
        return propose(ctx, 'update_task', toolUseId, ops, patch.status === 'cancelled' ? 'Cancelar tarea' : 'Modificar tarea', [
          { op: 'update', label: t.title, detail: Object.keys(patch).join(', ') },
        ], []);
      }
      const { actionId, exec } = await apply(ctx, 'update_task', toolUseId, ops);
      const r = exec.results[0]!;
      if (!r.ok || !r.task) return fail('internal', r.error ?? 'No se pudo actualizar');
      ctx.state.cards.push({ kind: 'task', action: 'updated', task: toCardTask(r.task, await categories(ctx)), actionId });
      return { ok: true, ref: { type: 'task', id: r.task.id, title: r.task.title }, task: taskForModel(r.task) };
    },
  }),
  def({
    name: 'complete_task',
    description: 'Marca una tarea como completada (o la reabre con completed:false). Las repetitivas generan la siguiente sin duplicados.',
    label: 'Completando la tarea',
    schema: z.object({ taskId: uuid, completed: z.boolean().optional() }).strict(),
    async run(ctx, input, toolUseId) {
      const t = await loadTask(ctx, input.taskId);
      if (!t) return fail('not_found', 'No encuentro esa tarea');
      const completed = input.completed ?? true;
      const { actionId, exec } = await apply(ctx, 'complete_task', toolUseId, [{ op: 'complete_task', id: t.id, completed }]);
      const r = exec.results[0]!;
      if (!r.ok || !r.task) return fail('internal', r.error ?? 'No se pudo completar');
      ctx.state.cards.push({ kind: 'task', action: completed ? 'completed' : 'reopened', task: toCardTask(r.task, await categories(ctx)), actionId });
      return { ok: true, ref: { type: 'task', id: t.id, title: t.title }, status: r.task.status };
    },
  }),
  def({
    name: 'delete_task',
    description: 'Elimina una tarea (siempre requiere confirmación del usuario).',
    label: 'Preparando la eliminación',
    schema: z.object({ taskId: uuid }).strict(),
    async run(ctx, input, toolUseId) {
      const t = await loadTask(ctx, input.taskId);
      if (!t) return fail('not_found', 'No encuentro esa tarea');
      return propose(ctx, 'delete_task', toolUseId, [{ op: 'delete_task', id: t.id }], 'Eliminar tarea', [
        { op: 'delete', label: t.title, detail: t.dueDate ?? 'Sin fecha' },
      ], []);
    },
  }),
  def({
    name: 'create_task_time_block',
    description: 'Reserva un bloque de tiempo en el calendario para trabajar en una tarea (evento flexible enlazado a la tarea).',
    label: 'Reservando el bloque',
    schema: z
      .object({ taskId: uuid.optional(), title: title(200).optional(), date: dateKey, start: hhmm, end: hhmm.optional(), durationMinutes: z.number().int().min(15).max(480).optional() })
      .strict(),
    async run(ctx, input, toolUseId) {
      const zone = tz(ctx);
      const task = input.taskId ? await loadTask(ctx, input.taskId) : null;
      if (input.taskId && !task) return fail('not_found', 'No encuentro esa tarea');
      const name = input.title ?? (task ? task.title : null);
      if (!name) return fail('validation', 'Indica la tarea o un título');
      const win = windowFor(zone, { ...input, durationMinutes: input.durationMinutes ?? task?.estimatedMinutes ?? 60 });
      const data: NewEvent = {
        title: name,
        description: null,
        start: win.start,
        end: win.end,
        allDay: false,
        categoryId: task?.categoryId ?? null,
        color: null,
        priority: task?.priority ?? 'medium',
        location: null,
        reminders: [],
        recurrenceRule: null,
        recurrenceUntil: null,
        status: 'confirmed',
        flexibility: 'flexible',
        taskId: task?.id ?? null,
        timezone: zone,
      };
      const invalid = validateEvent(data);
      if (invalid) return fail('validation', invalid);
      const ops: Op[] = [{ op: 'create_event', id: await ctx.stableId(`block:${toolUseId}`), data }];
      const conflicts = await conflictsOf(ctx, win);
      if (conflicts.length || needsConfirmationForVolume(ctx)) {
        return propose(ctx, 'create_task_time_block', toolUseId, ops, 'Reservar bloque con conflicto', [
          { op: 'create', label: name, detail: describeWindow(win, zone, null) },
        ], conflicts);
      }
      const { actionId, exec } = await apply(ctx, 'create_task_time_block', toolUseId, ops);
      const r = exec.results[0]!;
      if (!r.ok || !r.event) return fail('internal', r.error ?? 'No se pudo reservar');
      ctx.state.cards.push({ kind: 'event', action: 'created', event: toCardEvent(r.event, await categories(ctx)), actionId });
      return { ok: true, ref: { type: 'event', id: r.event.id, title: name }, event: eventForModel(r.event, zone) };
    },
  }),
  def({
    name: 'propose_task_schedule',
    description:
      'Reparte horas de trabajo/estudio en huecos libres REALES entre dos fechas (máx. 14 días) y muestra una propuesta para que el usuario la acepte. Para «examen el viernes», usa to = el día anterior al examen. Ventana opcional earliest/latest.',
    label: 'Preparando una propuesta',
    schema: z
      .object({
        title: title(200),
        taskId: uuid.optional(),
        totalMinutes: z.number().int().min(30).max(1200),
        from: dateKey,
        to: dateKey,
        blockMinutes: z.number().int().min(30).max(180).optional(),
        earliest: hhmm.optional(),
        latest: hhmm.optional(),
      })
      .strict(),
    async run(ctx, input, toolUseId) {
      const zone = tz(ctx);
      const today = dateKeyInZone(ctx.now, zone);
      if (compareKeys(input.to, input.from) < 0) return fail('validation', '«to» es anterior a «from»');
      if (compareKeys(input.to, today) < 0) return fail('validation', 'Ese periodo ya ha pasado');
      if (diffDaysBetweenKeys(input.from, input.to) > 13) return fail('validation', 'Máximo 14 días');
      const from = compareKeys(input.from, today) < 0 ? today : input.from;
      const task = input.taskId ? await loadTask(ctx, input.taskId) : null;
      const events = await eventsBetweenKeys(ctx, from, input.to);
      const plan = planBlocks(events, ctx.profile, zone, ctx.now, {
        fromKey: from,
        toKey: input.to,
        totalMinutes: input.totalMinutes,
        blockMinutes: input.blockMinutes ?? 60,
        earliest: input.earliest,
        latest: input.latest,
      });
      if (!plan.blocks.length) return fail('no_slots', 'No hay huecos libres suficientes en ese periodo');
      const ops: Op[] = await Promise.all(
        plan.blocks.map(async (b, i) => ({
          op: 'create_event' as const,
          id: await ctx.stableId(`plan:${toolUseId}:${i}`),
          data: {
            title: input.title,
            description: null,
            start: b.start.toISOString(),
            end: b.end.toISOString(),
            allDay: false,
            categoryId: task?.categoryId ?? null,
            color: null,
            priority: task?.priority ?? 'medium',
            location: null,
            reminders: [],
            recurrenceRule: null,
            recurrenceUntil: null,
            status: 'confirmed' as const,
            flexibility: 'flexible' as const,
            taskId: task?.id ?? null,
            timezone: zone,
          },
        })),
      );
      const blocks = plan.blocks.map((b) => ({ start: b.start.toISOString(), end: b.end.toISOString(), minutes: minutes(b.start, b.end) }));
      const res = await propose(ctx, 'propose_task_schedule', toolUseId, ops, input.title, [], [], {
        totalMinutes: input.totalMinutes,
        plannedMinutes: plan.plannedMinutes,
        blocks,
      });
      return {
        ...res,
        blocks: plan.blocks.map((b) => ({ date: dateKeyInZone(b.start, zone), start: timeInZone(b.start, zone), end: timeInZone(b.end, zone) })),
        plannedMinutes: plan.plannedMinutes,
        missingMinutes: plan.missingMinutes,
      };
    },
  }),
  def({
    name: 'undo_last_action',
    description: 'Deshace la última acción que aplicaste en esta conversación.',
    label: 'Deshaciendo el último cambio',
    schema: z.object({}).strict(),
    async run(ctx) {
      const last = await ctx.actions.lastApplied(ctx.conversationId);
      if (!last) return fail('not_found', 'No hay ninguna acción reciente que deshacer');
      const r = await undoAction(ctx, last.id);
      return r.ok ? { ok: true, undone: last.toolName } : fail(r.code, r.message);
    },
  }),
];

function describeWindow(win: Window, zone: string, rule: string | null): string {
  const s = new Date(win.start);
  const day = win.allDay ? allDayIsoToKey(win.start) : dateKeyInZone(s, zone);
  const time = win.allDay ? 'todo el día' : `${timeInZone(s, zone)}–${timeInZone(new Date(win.end), zone)}`;
  const rep = rule ? ` · se repite (${ruleToPreset(rule)})` : '';
  return `${day} · ${time}${rep}`;
}

// ---------- Ejecución de herramientas ----------

export const TOOL_LABELS: Record<string, string> = Object.fromEntries(TOOLS.map((t) => [t.name, t.label]));

export function toolSpecs(): ToolSpec[] {
  return TOOLS.map((t) => {
    const { $schema: _s, ...schema } = z.toJSONSchema(t.schema) as Record<string, unknown>;
    return { name: t.name, description: t.description, inputSchema: schema };
  });
}

/** Valida (independientemente del modelo) y ejecuta una herramienta. Nunca lanza: devuelve un resultado. */
export async function runTool(ctx: ToolContext, name: string, input: unknown, toolUseId: string): Promise<ToolResult> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return fail('unknown_tool', `Herramienta desconocida: ${name}`);
  const parsed = tool.schema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail('validation', `Argumentos no válidos${issue ? ` (${issue.path.join('.') || 'entrada'}: ${issue.message})` : ''}`);
  }
  try {
    return await tool.run(ctx, parsed.data, toolUseId);
  } catch (err) {
    // Sin trazas internas hacia el modelo.
    const message = err instanceof Error && /no existe|not_found/i.test(err.message) ? err.message : 'Error interno al ejecutar la herramienta';
    return fail('internal', message);
  }
}

// ---------- Confirmar, rechazar y deshacer (llamadas del usuario, sin modelo) ----------

export type DecisionResult =
  | { ok: true; status: 'applied' | 'rejected' | 'undone'; cards: Card[]; summary: string; touched: { events: boolean; tasks: boolean } }
  | { ok: false; code: string; message: string; cards?: Card[] };

export async function decideAction(ctx: ToolContext, actionId: string, decision: 'accept' | 'reject'): Promise<DecisionResult> {
  const action = await ctx.actions.get(actionId);
  if (!action) return { ok: false, code: 'not_found', message: 'Esa propuesta ya no existe' };
  if (action.status !== 'proposed') {
    return action.status === 'applied' && decision === 'accept'
      ? { ok: true, status: 'applied', cards: [], summary: 'Ya estaba aplicado', touched: { events: false, tasks: false } }
      : { ok: false, code: 'not_pending', message: 'Esa propuesta ya no está pendiente' };
  }
  if (action.expiresAt && new Date(action.expiresAt).getTime() < ctx.now.getTime()) {
    await ctx.actions.save({ ...action, status: 'rejected' });
    return { ok: false, code: 'expired', message: 'La propuesta ha caducado. Pídemelo otra vez.' };
  }
  if (decision === 'reject') {
    await ctx.actions.save({ ...action, status: 'rejected' });
    return { ok: true, status: 'rejected', cards: [], summary: 'Propuesta descartada', touched: { events: false, tasks: false } };
  }

  // La agenda puede haber cambiado desde que se mostró: se recalculan los conflictos.
  const conflicts: Array<{ title: string; start: string; end: string }> = [];
  for (const op of action.ops) {
    if (op.op === 'create_event' && !op.data.allDay) conflicts.push(...(await conflictsOf(ctx, op.data)));
    if (op.op === 'update_event' && op.patch.start && op.patch.end && !op.patch.allDay) {
      conflicts.push(...(await conflictsOf(ctx, { start: op.patch.start, end: op.patch.end, allDay: false }, op.id)));
    }
  }
  const external = conflicts;
  if (conflictSig(external) !== (action.conflictSignature ?? '')) {
    const preview = action.preview ? { ...action.preview, conflicts: external } : null;
    await ctx.actions.save({ ...action, conflictSignature: conflictSig(external), preview: preview as Card | null });
    return {
      ok: false,
      code: 'stale',
      message: 'Tu agenda ha cambiado desde la propuesta. Revisa los conflictos y vuelve a confirmar.',
      cards: preview ? [preview as Card] : [],
    };
  }

  const exec = await executeOps(ctx.repo, action.ops, ctx.newId);
  const okCount = exec.results.filter((r) => r.ok).length;
  await ctx.actions.save({ ...action, status: okCount ? 'applied' : 'failed', undo: exec.undo });
  const cats = await categories(ctx);
  const cards: Card[] = [];
  for (const r of exec.results) {
    if (!r.ok) continue;
    if (r.event) cards.push({ kind: 'event', action: r.op.op === 'delete_event' ? 'deleted' : r.op.op === 'update_event' ? 'updated' : 'created', event: toCardEvent(r.event, cats), actionId: action.id });
    else if (r.task) cards.push({ kind: 'task', action: r.op.op === 'delete_task' ? 'deleted' : 'updated', task: toCardTask(r.task, cats), actionId: action.id });
  }
  if (!okCount) return { ok: false, code: 'failed', message: 'No se pudo aplicar ningún cambio' };
  const failed = exec.results.length - okCount;
  return {
    ok: true,
    status: 'applied',
    cards: cards.slice(0, 10),
    summary: failed ? `Aplicados ${okCount} de ${exec.results.length} cambios; ${failed} fallaron` : `Aplicados ${okCount} cambio${okCount === 1 ? '' : 's'}`,
    touched: exec.touched,
  };
}

export async function undoAction(ctx: ToolContext, actionId: string): Promise<DecisionResult> {
  const action = await ctx.actions.get(actionId);
  if (!action || action.status !== 'applied' || !action.undo?.length) {
    return { ok: false, code: 'not_undoable', message: 'Esa acción no se puede deshacer' };
  }
  const exec = await executeOps(ctx.repo, reverseOps(action.undo), ctx.newId);
  ctx.state.touched.events ||= exec.touched.events;
  ctx.state.touched.tasks ||= exec.touched.tasks;
  if (!exec.allOk) {
    await ctx.actions.save({ ...action, status: 'failed' });
    return { ok: false, code: 'partial', message: 'Solo se pudo deshacer una parte del cambio' };
  }
  await ctx.actions.save({ ...action, status: 'undone' });
  return { ok: true, status: 'undone', cards: [], summary: 'Cambio deshecho', touched: exec.touched };
}
