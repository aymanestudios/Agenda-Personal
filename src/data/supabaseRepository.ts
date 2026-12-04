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
} from '@/types/domain';
import { defaultProfile } from '@/lib/constants';
import { presetToRule, ruleToPreset } from '@/lib/time/recurrence';
import { RepositoryError, type Repository } from './repository';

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
  status: EventStatus;
  flexibility: Flexibility;
  task_id: string | null;
  created_at: string;
  updated_at: string;
}

interface SubtaskRow {
  id: string;
  task_id: string;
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

const mapEvent = (r: EventRow): CalendarEvent => ({
  id: r.id,
  title: r.title,
  description: r.description,
  start: r.starts_at,
  end: r.ends_at,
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
};

function eventToRow(patch: EventPatch): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  (Object.keys(patch) as Array<keyof NewEvent>).forEach((k) => {
    const v = patch[k];
    if (v !== undefined) row[EVENT_FIELDS[k]] = v;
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
  subtasks: mapSubtasks(r.subtasks),
  completedAt: r.completed_at,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

function taskToRow(patch: TaskPatch): Record<string, unknown> {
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

function fail(error: PostgrestError | Error, message: string): never {
  throw new RepositoryError(message, error);
}

// ---------- Repositorio ----------

export function createSupabaseRepository(sb: SupabaseClient): Repository {
  async function userId(): Promise<string> {
    const { data, error } = await sb.auth.getUser();
    if (error || !data.user) throw new RepositoryError('Sesión no válida. Vuelve a iniciar sesión.', error);
    return data.user.id;
  }

  async function replaceSubtasks(taskId: string, subtasks: Subtask[]) {
    const del = await sb.from('subtasks').delete().eq('task_id', taskId);
    if (del.error) fail(del.error, 'No se pudieron actualizar las subtareas.');
    if (subtasks.length === 0) return;
    const ins = await sb.from('subtasks').insert(
      subtasks.map((s, position) => ({ id: s.id, task_id: taskId, title: s.title, done: s.done, position })),
    );
    if (ins.error) fail(ins.error, 'No se pudieron guardar las subtareas.');
  }

  async function fetchTask(id: string): Promise<Task> {
    const { data, error } = await sb.from('tasks').select('*, subtasks(*)').eq('id', id).single();
    if (error) fail(error, 'No se pudo leer la tarea.');
    return mapTask(data as TaskRow);
  }

  const repo: Repository = {
    mode: 'supabase',

    async listCategories() {
      const { data, error } = await sb.from('categories').select('id,name,color,icon,position').order('position');
      if (error) fail(error, 'No se pudieron cargar las categorías.');
      return (data as CategoryRow[]).map(mapCategory);
    },

    async listEvents() {
      const { data, error } = await sb.from('events').select('*').order('starts_at');
      if (error) fail(error, 'No se pudieron cargar los eventos.');
      return (data as EventRow[]).map(mapEvent);
    },
    async createEvent(input) {
      const { data, error } = await sb.from('events').insert(eventToRow(input)).select().single();
      if (error) fail(error, 'No se pudo crear el evento.');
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
      const { data, error } = await sb.from('tasks').select('*, subtasks(*)').order('created_at');
      if (error) fail(error, 'No se pudieron cargar las tareas.');
      return (data as TaskRow[]).map(mapTask);
    },
    async createTask(input: NewTask) {
      const { subtasks, ...rest } = input;
      const { data, error } = await sb.from('tasks').insert(taskToRow(rest)).select().single();
      if (error) fail(error, 'No se pudo crear la tarea.');
      const created = data as TaskRow;
      if (subtasks.length) await replaceSubtasks(created.id, subtasks);
      return fetchTask(created.id);
    },
    async updateTask(id, patch) {
      const { subtasks, ...rest } = patch;
      const row = taskToRow(rest);
      if (Object.keys(row).length) {
        const { error } = await sb.from('tasks').update(row).eq('id', id);
        if (error) fail(error, 'No se pudo actualizar la tarea.');
      }
      if (subtasks) await replaceSubtasks(id, subtasks);
      return fetchTask(id);
    },
    async deleteTask(id) {
      const { error } = await sb.from('tasks').delete().eq('id', id);
      if (error) fail(error, 'No se pudo eliminar la tarea.');
    },

    async getProfile() {
      const id = await userId();
      const { data, error } = await sb.from('profiles').select('*').eq('id', id).maybeSingle();
      if (error) fail(error, 'No se pudo cargar tu perfil.');
      return mapProfile(data as ProfileRow | null);
    },
    async updateProfile(patch) {
      const id = await userId();
      const row: Record<string, unknown> = {};
      if (patch.displayName !== undefined) row.display_name = patch.displayName;
      if (patch.timezone !== undefined) row.timezone = patch.timezone;
      if (patch.wakeTime !== undefined) row.wake_time = patch.wakeTime;
      if (patch.sleepTime !== undefined) row.sleep_time = patch.sleepTime;
      if (patch.weekStartsOn !== undefined) row.week_starts_on = patch.weekStartsOn;
      if (patch.slotMinutes !== undefined) row.slot_minutes = patch.slotMinutes;
      const { data, error } = await sb.from('profiles').update(row).eq('id', id).select().single();
      if (error) fail(error, 'No se pudo guardar tu perfil.');
      return mapProfile(data as ProfileRow);
    },

    async exportData() {
      const [profile, categories, events, tasks] = await Promise.all([
        repo.getProfile(),
        repo.listCategories(),
        repo.listEvents(),
        repo.listTasks(),
      ]);
      return { exportedAt: new Date().toISOString(), mode: 'supabase', profile, categories, events, tasks };
    },
  };
  return repo;
}
