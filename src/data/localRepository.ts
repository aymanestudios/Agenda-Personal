import type { CalendarEvent, Category, NewEvent, NewTask, Profile, Task } from '@shared/types';
import { DEFAULT_CATEGORIES, defaultProfile } from '@shared/constants';
import { allDayKeyToIso } from '@shared/time/dateKeys';
import { dateKeyInZone, environmentTimeZone, isValidTimeZone } from '@shared/time/zoned';
import { seriesIdOf } from '@shared/tasks/recurringTasks';
import { uid } from '@/lib/utils/cn';
import { RepositoryError, eventMayOverlap, type Repository } from './repository';

// "Modo local": todo se guarda en localStorage de este navegador.
// Útil sin Supabase y para desarrollo. La UI lo señaliza siempre.

export const LOCAL_KEYS = {
  events: 'kairos:v1:events',
  tasks: 'kairos:v1:tasks',
  categories: 'kairos:v1:categories',
  profile: 'kairos:v1:profile',
  schema: 'kairos:v1:schema',
  backup: 'kairos:backup:pre-v2',
} as const;

const SCHEMA_VERSION = 2;

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (err) {
    throw new RepositoryError('No se pudo guardar en este dispositivo (¿almacenamiento lleno?).', err);
  }
}

const now = () => new Date().toISOString();

/**
 * Migra los datos locales al esquema v2 sin perder nada:
 * - Hace copia de seguridad del estado anterior.
 * - Eventos: añade `timezone`; los de día completo pasan a fecha flotante (sin desplazamientos).
 * - Tareas: añade `seriesId` a las recurrentes.
 */
export function migrateLocalData(): void {
  if (read<number>(LOCAL_KEYS.schema, 1) >= SCHEMA_VERSION) return;
  const rawEvents = localStorage.getItem(LOCAL_KEYS.events);
  const rawTasks = localStorage.getItem(LOCAL_KEYS.tasks);
  if (rawEvents || rawTasks) {
    write(LOCAL_KEYS.backup, { at: now(), events: rawEvents, tasks: rawTasks });
  }
  const profile = read<Partial<Profile>>(LOCAL_KEYS.profile, {});
  // Los datos v1 se crearon con la zona del dispositivo.
  const deviceTz = environmentTimeZone();
  const tz = isValidTimeZone(profile.timezone) ? profile.timezone : deviceTz;

  type V1Event = Omit<CalendarEvent, 'timezone'> & { timezone?: string };
  const events = read<V1Event[]>(LOCAL_KEYS.events, []).map((e): CalendarEvent => {
    const base = { ...e, timezone: e.timezone && isValidTimeZone(e.timezone) ? e.timezone : tz };
    if (!e.allDay || e.start.endsWith('T00:00:00.000Z')) return base;
    return {
      ...base,
      start: allDayKeyToIso(dateKeyInZone(new Date(e.start), deviceTz)),
      end: allDayKeyToIso(dateKeyInZone(new Date(e.end), deviceTz)),
    };
  });
  type V1Task = Omit<Task, 'seriesId'> & { seriesId?: string | null };
  const tasks = read<V1Task[]>(LOCAL_KEYS.tasks, []).map(
    (t): Task => ({ ...t, seriesId: t.seriesId ?? (t.recurrence !== 'none' ? t.id : null) }),
  );
  if (rawEvents) write(LOCAL_KEYS.events, events);
  if (rawTasks) write(LOCAL_KEYS.tasks, tasks);
  write(LOCAL_KEYS.schema, SCHEMA_VERSION);
}

/** Lee los datos locales sin modificarlos (para la importación a Supabase). */
export function readLocalSnapshot() {
  migrateLocalData();
  return {
    events: read<CalendarEvent[]>(LOCAL_KEYS.events, []),
    tasks: read<Task[]>(LOCAL_KEYS.tasks, []),
    categories: read<Category[]>(LOCAL_KEYS.categories, []),
    profile: read<Partial<Profile>>(LOCAL_KEYS.profile, {}),
  };
}

export function clearLocalData(): void {
  Object.values(LOCAL_KEYS).forEach((k) => localStorage.removeItem(k));
}

export function createLocalRepository(): Repository {
  migrateLocalData();
  const getEvents = () => read<CalendarEvent[]>(LOCAL_KEYS.events, []);
  const getTasks = () => read<Task[]>(LOCAL_KEYS.tasks, []);

  return {
    mode: 'local',

    async listCategories() {
      const stored = read<Category[] | null>(LOCAL_KEYS.categories, null);
      if (stored) return stored;
      const seeded = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }));
      write(LOCAL_KEYS.categories, seeded);
      return seeded;
    },

    async listEvents(range) {
      return getEvents().filter((e) => eventMayOverlap(e, range));
    },
    async createEvent(input: NewEvent & { id?: string }) {
      const events = getEvents();
      const existing = input.id ? events.find((e) => e.id === input.id) : undefined;
      if (existing) return existing; // idempotente
      const ts = now();
      const ev: CalendarEvent = { ...input, id: input.id ?? uid(), createdAt: ts, updatedAt: ts };
      write(LOCAL_KEYS.events, [...events, ev]);
      return ev;
    },
    async updateEvent(id, patch) {
      const events = getEvents();
      const idx = events.findIndex((e) => e.id === id);
      const current = events[idx];
      if (!current) throw new RepositoryError('El evento ya no existe.', undefined, 'not_found');
      const updated: CalendarEvent = { ...current, ...patch, id, updatedAt: now() };
      events[idx] = updated;
      write(LOCAL_KEYS.events, events);
      return updated;
    },
    async deleteEvent(id) {
      write(LOCAL_KEYS.events, getEvents().filter((e) => e.id !== id));
    },

    async listTasks() {
      return getTasks();
    },
    async createTask(input: NewTask & { id?: string }) {
      const tasks = getTasks();
      const existing = input.id ? tasks.find((t) => t.id === input.id) : undefined;
      if (existing) return existing;
      const ts = now();
      const task: Task = { completedAt: null, ...input, id: input.id ?? uid(), createdAt: ts, updatedAt: ts };
      write(LOCAL_KEYS.tasks, [...tasks, task]);
      return task;
    },
    async ensureTaskOccurrence(input) {
      const tasks = getTasks();
      const existing = tasks.find((t) => seriesIdOf(t) === input.seriesId && t.dueDate === input.dueDate);
      if (existing) return { task: existing, created: false };
      const ts = now();
      const task: Task = { completedAt: null, ...input, id: uid(), createdAt: ts, updatedAt: ts };
      write(LOCAL_KEYS.tasks, [...tasks, task]);
      return { task, created: true };
    },
    async updateTask(id, patch) {
      // Una sola escritura de localStorage: la tarea y sus subtareas cambian a la vez o no cambian.
      const tasks = getTasks();
      const idx = tasks.findIndex((t) => t.id === id);
      const current = tasks[idx];
      if (!current) throw new RepositoryError('La tarea ya no existe.', undefined, 'not_found');
      const updated: Task = { ...current, ...patch, id, updatedAt: now() };
      tasks[idx] = updated;
      write(LOCAL_KEYS.tasks, tasks);
      return updated;
    },
    async deleteTask(id) {
      const tasks = getTasks().filter((t) => t.id !== id);
      const events = getEvents().map((e) => (e.taskId === id ? { ...e, taskId: null } : e));
      write(LOCAL_KEYS.tasks, tasks);
      write(LOCAL_KEYS.events, events);
    },

    async getProfile() {
      return { ...defaultProfile(), ...read<Partial<Profile>>(LOCAL_KEYS.profile, {}) };
    },
    async updateProfile(patch) {
      const merged = { ...defaultProfile(), ...read<Partial<Profile>>(LOCAL_KEYS.profile, {}), ...patch };
      write(LOCAL_KEYS.profile, merged);
      return merged;
    },

    async exportData() {
      return {
        exportedAt: now(),
        mode: 'local',
        profile: read(LOCAL_KEYS.profile, {}),
        categories: read(LOCAL_KEYS.categories, []),
        events: getEvents(),
        tasks: getTasks(),
      };
    },
  };
}
