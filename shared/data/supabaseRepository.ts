import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import type {
  CalendarEvent,
  Category,
  EventPatch,
  EventStatus,
  Flexibility,
  NewEvent,
  NewTask,
  Priority,
  Profile,
  Subtask,
  Task,
  TaskPatch,
  TaskStatus,
} from '../types.ts';
import { defaultProfile } from '../constants.ts';
import { presetToRule, ruleToPreset } from '../time/recurrence.ts';
import { RepositoryError, type Repository } from './repository.ts';

// Compartido con las Edge Functions (Deno): solo depende de supabase-js y de /shared.

// ---------- Filas de la base de datos (snake_case) ----------

interface CategoryRow {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  position: number;
}

interface EventRow {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  category_id: string | null;
  color: string | null;
  priority: Priority;
  location: string | null;
  reminder_offsets: number[] | null;
  recurrence_rule: string | null;
  recurrence_until: string | null;
  timezone: string;
  status: EventStatus;
  flexibility: Flexibility;
  task_id: string | null;
  created_at: string;
  updated_at: string;
}

interface SubtaskRow {
  id: string;
  title: string;
  done: boolean;
  position: number;
}

interface TaskRow {
  id: string;
  title: string;
  notes: string | null;
  due_date: string | null;
  priority: Priority;
  status: TaskStatus;
  category_id: string | null;
  tags: string[] | null;
  estimated_minutes: number | null;
  recurrence_rule: string | null;
  series_id: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  subtasks?: SubtaskRow[];
}

interface ProfileRow {
  id: string;
  display_name: string | null;
  timezone: string;
  wake_time: string;
  sleep_time: string;
  week_starts_on: number;
  slot_minutes: number;
}

// ---------- Mapeos ----------

const mapCategory = (r: CategoryRow): Category => ({ ...r });

/** Postgres devuelve "2026-12-24T00:00:00+00:00"; normalizamos a ISO con milisegundos. */
const iso = (v: string) => new Date(v).toISOString();

const mapEvent = (r: EventRow): CalendarEvent => ({
  id: r.id,
  title: r.title,
  description: r.description,
  start: iso(r.starts_at),
  end: iso(r.ends_at),
  allDay: r.all_day,
  categoryId: r.category_id,
  color: r.color,
  priority: r.priority,
  location: r.location,
  reminders: r.reminder_offsets ?? [],
  recurrenceRule: r.recurrence_rule,
  recurrenceUntil: r.recurrence_until,
  status: r.status,
  flexibility: r.flexibility,
  taskId: r.task_id,
  timezone: r.timezone,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const EVENT_FIELDS: Record<keyof NewEvent, keyof EventRow> = {
  title: 'title',
  description: 'description',
  start: 'starts_at',
  end: 'ends_at',
  allDay: 'all_day',
  categoryId: 'category_id',
  color: 'color',
  priority: 'priority',
  location: 'location',
  reminders: 'reminder_offsets',
  recurrenceRule: 'recurrence_rule',
  recurrenceUntil: 'recurrence_until',
  status: 'status',
  flexibility: 'flexibility',
  taskId: 'task_id',
  timezone: 'timezone',
};

function eventToRow(patch: EventPatch): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  (Object.keys(patch) as Array<keyof NewEvent>).forEach((k) => {
    const v = patch[k];
    if (v !== undefined && k in EVENT_FIELDS) row[EVENT_FIELDS[k]] = v;
  });
  return row;
}

const mapSubtasks = (rows: SubtaskRow[] | undefined): Subtask[] =>
  (rows ?? [])
    .slice()
    .sort((a, b) => a.position - b.position)
    .map((s) => ({ id: s.id, title: s.title, done: s.done }));

const mapTask = (r: TaskRow): Task => ({
  id: r.id,
  title: r.title,
  notes: r.notes,
  dueDate: r.due_date,
  priority: r.priority,
  status: r.status,
  categoryId: r.category_id,
  tags: r.tags ?? [],
  estimatedMinutes: r.estimated_minutes,
  recurrence: ruleToPreset(r.recurrence_rule),
  seriesId: r.series_id,
  subtasks: mapSubtasks(r.subtasks),
  completedAt: r.completed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

/** Tarea → JSON con columnas para la RPC `save_task`. Solo incluye las claves presentes. */
function taskToJson(patch: TaskPatch): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  if (patch.title !== undefined) row.title = patch.title;
  if (patch.notes !== undefined) row.notes = patch.notes;
  if (patch.dueDate !== undefined) row.due_date = patch.dueDate;
  if (patch.priority !== undefined) row.priority = patch.priority;
  if (patch.status !== undefined) row.status = patch.status;
  if (patch.categoryId !== undefined) row.category_id = patch.categoryId;
  if (patch.tags !== undefined) row.tags = patch.tags;
  if (patch.estimatedMinutes !== undefined) row.estimated_minutes = patch.estimatedMinutes;
  if (patch.recurrence !== undefined) row.recurrence_rule = presetToRule(patch.recurrence);
  if (patch.seriesId !== undefined) row.series_id = patch.seriesId;
  if (patch.completedAt !== undefined) row.completed_at = patch.completedAt;
  return row;
}

const mapProfile = (r: ProfileRow | null): Profile => {
  const d = defaultProfile();
  if (!r) return d;
  return {
    displayName: r.display_name ?? '',
    timezone: r.timezone || d.timezone,
    wakeTime: r.wake_time?.slice(0, 5) || d.wakeTime,
    sleepTime: r.sleep_time?.slice(0, 5) || d.sleepTime,
    weekStartsOn: r.week_starts_on === 0 ? 0 : 1,
    slotMinutes: r.slot_minutes === 15 ? 15 : 30,
  };
};

function classify(error: PostgrestError | Error): RepositoryError['code'] {
  const code = (error as PostgrestError).code;
  if (error.message?.includes('Failed to fetch') || error.message?.includes('NetworkError')) return 'network';
  if (code === 'PGRST301' || code === '28000' || code === '42501') return 'auth';
  if (code === 'P0002' || code === 'PGRST116') return 'not_found';
  if (code === '23505') return 'conflict';
  if (code?.startsWith('22') || code?.startsWith('23')) return 'validation';
  return 'unknown';
}

function fail(error: PostgrestError | Error, message: string): never {
  const code = classify(error);
  const text =
    code === 'network'
      ? 'Sin conexión con el servidor. Revisa tu internet e inténtalo de nuevo.'
      : code === 'auth'
        ? 'Tu sesión ha caducado o no tienes permiso. Vuelve a iniciar sesión.'
        : message;
  throw new RepositoryError(text, error, code);
}

const TASK_SELECT = '*, subtasks(id,title,done,position)';

// ---------- Repositorio ----------

/**
 * `opts.userId`: en el servidor (Edge Functions) el usuario ya está verificado a partir de su JWT
 * y el cliente no guarda sesión; se pasa el id para no volver a consultarlo. RLS sigue aplicando.
 */
export function createSupabaseRepository(sb: SupabaseClient, opts: { userId?: string } = {}): Repository {
  async function userId(): Promise<string> {
    if (opts.userId) return opts.userId;
    const { data, error } = await sb.auth.getUser();
    if (error || !data.user) throw new RepositoryError('Sesión no válida. Vuelve a iniciar sesión.', error, 'auth');
    return data.user.id;
  }

  async function fetchTask(id: string): Promise<Task> {
    const { data, error } = await sb.from('tasks').select(TASK_SELECT).eq('id', id).single();
    if (error) fail(error, 'No se pudo leer la tarea.');
    return mapTask(data as TaskRow);
  }

  /** RPC transaccional: tarea + subtareas en una sola transacción de PostgreSQL. */
  async function saveTask(args: {
    id: string | null;
    task: Record<string, unknown>;
    subtasks: Subtask[] | null;
    create: boolean;
  }): Promise<{ id: string; created: boolean }> {
    const { data, error } = await sb.rpc('save_task', {
      p_id: args.id,
      p_task: args.task,
      p_subtasks: args.subtasks,
      p_create: args.create,
    });
    if (error) fail(error, 'No se pudo guardar la tarea.');
    return data as { id: string; created: boolean };
  }

  const repo: Repository = {
    mode: 'supabase',

    async listCategories() {
      const { data, error } = await sb.from('categories').select('id,name,color,icon,position').order('position');
      if (error) fail(error, 'No se pudieron cargar las categorías.');
      return (data as CategoryRow[]).map(mapCategory);
    },

    async listEvents(range) {
      // Dos consultas indexadas: eventos sueltos que se solapan + series activas.
      const untilFloor = new Date(new Date(range.from).getTime() - 86_400_000).toISOString().slice(0, 10);
      const [single, series] = await Promise.all([
        sb
          .from('events')
          .select('*')
          .is('recurrence_rule', null)
          .lt('starts_at', range.to)
          .gt('ends_at', range.from),
        sb
          .from('events')
          .select('*')
          .not('recurrence_rule', 'is', null)
          .lt('starts_at', range.to)
          .or(`recurrence_until.is.null,recurrence_until.gte.${untilFloor}`),
      ]);
      if (single.error) fail(single.error, 'No se pudieron cargar los eventos.');
      if (series.error) fail(series.error, 'No se pudieron cargar los eventos.');
      return [...(single.data as EventRow[]), ...(series.data as EventRow[])].map(mapEvent);
    },
    async getEvent(id) {
      const { data, error } = await sb.from('events').select('*').eq('id', id).maybeSingle();
      if (error) fail(error, 'No se pudo leer el evento.');
      return data ? mapEvent(data as EventRow) : null;
    },
    async createEvent(input) {
      const { id, ...rest } = input;
      const row = { ...eventToRow(rest), ...(id ? { id } : {}) };
      const { data, error } = await sb.from('events').insert(row).select().single();
      if (error) {
        // Reintento con el mismo id (doble toque, red inestable): devolvemos el existente.
        if (error.code === '23505' && id) {
          const existing = await sb.from('events').select('*').eq('id', id).single();
          if (!existing.error) return mapEvent(existing.data as EventRow);
        }
        fail(error, 'No se pudo crear el evento.');
      }
      return mapEvent(data as EventRow);
    },
    async updateEvent(id, patch) {
      const { data, error } = await sb.from('events').update(eventToRow(patch)).eq('id', id).select().single();
      if (error) fail(error, 'No se pudo actualizar el evento.');
      return mapEvent(data as EventRow);
    },
    async deleteEvent(id) {
      const { error } = await sb.from('events').delete().eq('id', id);
      if (error) fail(error, 'No se pudo eliminar el evento.');
    },

    async listTasks() {
      const { data, error } = await sb.from('tasks').select(TASK_SELECT).order('created_at');
      if (error) fail(error, 'No se pudieron cargar las tareas.');
      return (data as TaskRow[]).map(mapTask);
    },
    async createTask(input: NewTask & { id?: string }) {
      const { id, subtasks, ...rest } = input;
      const res = await saveTask({ id: id ?? null, task: taskToJson(rest), subtasks, create: true });
      return fetchTask(res.id);
    },
    async ensureTaskOccurrence(input) {
      const { subtasks, ...rest } = input;
      // ON CONFLICT DO NOTHING sobre UNIQUE (user_id, series_id, due_date): seguro entre dispositivos.
      const res = await saveTask({ id: null, task: taskToJson(rest), subtasks, create: true });
      return { task: await fetchTask(res.id), created: res.created };
    },
    async updateTask(id, patch) {
      const { subtasks, ...rest } = patch;
      await saveTask({ id, task: taskToJson(rest), subtasks: subtasks ?? null, create: false });
      return fetchTask(id);
    },
    async deleteTask(id) {
      const { error } = await sb.from('tasks').delete().eq('id', id);
      if (error) fail(error, 'No se pudo eliminar la tarea.');
    },

    async getProfile() {
      const uid = await userId();
      const { data, error } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
      if (error) fail(error, 'No se pudo cargar tu perfil.');
      return mapProfile(data as ProfileRow | null);
    },
    async updateProfile(patch) {
      const uid = await userId();
      const row: Record<string, unknown> = {};
      if (patch.displayName !== undefined) row.display_name = patch.displayName;
      if (patch.timezone !== undefined) row.timezone = patch.timezone;
      if (patch.wakeTime !== undefined) row.wake_time = patch.wakeTime;
      if (patch.sleepTime !== undefined) row.sleep_time = patch.sleepTime;
      if (patch.weekStartsOn !== undefined) row.week_starts_on = patch.weekStartsOn;
      if (patch.slotMinutes !== undefined) row.slot_minutes = patch.slotMinutes;
      const { data, error } = await sb.from('profiles').update(row).eq('id', uid).select().single();
      if (error) fail(error, 'No se pudo guardar tu perfil.');
      return mapProfile(data as ProfileRow);
    },

    async exportData() {
      const [profile, categories, events, tasks] = await Promise.all([
        repo.getProfile(),
        repo.listCategories(),
        sb.from('events').select('*'),
        repo.listTasks(),
      ]);
      if (events.error) fail(events.error, 'No se pudieron exportar los eventos.');
      return {
        exportedAt: new Date().toISOString(),
        mode: 'supabase',
        profile,
        categories,
        events: (events.data as EventRow[]).map(mapEvent),
        tasks,
      };
    },
  };
  return repo;
}
