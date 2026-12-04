import type { CalendarEvent, Category, NewEvent, NewTask, Profile, Task } from '@/types/domain';
import { DEFAULT_CATEGORIES, defaultProfile } from '@/lib/constants';
import { uid } from '@/lib/utils/cn';
import { RepositoryError, type Repository } from './repository';

// "Modo local": todo se guarda en localStorage de este navegador.
// Útil sin Supabase y para desarrollo. La UI lo señaliza siempre.

const KEYS = {
  events: 'kairos:v1:events',
  tasks: 'kairos:v1:tasks',
  categories: 'kairos:v1:categories',
  profile: 'kairos:v1:profile',
} as const;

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

export function clearLocalData(): void {
  Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
}

export function createLocalRepository(): Repository {
  const getEvents = () => read<CalendarEvent[]>(KEYS.events, []);
  const getTasks = () => read<Task[]>(KEYS.tasks, []);

  return {
    mode: 'local',

    async listCategories() {
      const stored = read<Category[] | null>(KEYS.categories, null);
      if (stored) return stored;
      const seeded = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }));
      write(KEYS.categories, seeded);
      return seeded;
    },

    async listEvents() {
      return getEvents();
    },
    async createEvent(input: NewEvent) {
      const ev: CalendarEvent = { ...input, id: uid(), createdAt: now(), updatedAt: now() };
      write(KEYS.events, [...getEvents(), ev]);
      return ev;
    },
    async updateEvent(id, patch) {
      const events = getEvents();
      const idx = events.findIndex((e) => e.id === id);
      const current = events[idx];
      if (!current) throw new RepositoryError('El evento ya no existe.');
      const updated: CalendarEvent = { ...current, ...patch, id, updatedAt: now() };
      events[idx] = updated;
      write(KEYS.events, events);
      return updated;
    },
    async deleteEvent(id) {
      write(KEYS.events, getEvents().filter((e) => e.id !== id));
    },

    async listTasks() {
      return getTasks();
    },
    async createTask(input: NewTask) {
      const task: Task = { completedAt: null, ...input, id: uid(), createdAt: now(), updatedAt: now() };
      write(KEYS.tasks, [...getTasks(), task]);
      return task;
    },
    async updateTask(id, patch) {
      const tasks = getTasks();
      const idx = tasks.findIndex((t) => t.id === id);
      const current = tasks[idx];
      if (!current) throw new RepositoryError('La tarea ya no existe.');
      const updated: Task = { ...current, ...patch, id, updatedAt: now() };
      tasks[idx] = updated;
      write(KEYS.tasks, tasks);
      return updated;
    },
    async deleteTask(id) {
      write(KEYS.tasks, getTasks().filter((t) => t.id !== id));
      // Desvincula eventos que apuntaban a la tarea (equivale a ON DELETE SET NULL).
      write(
        KEYS.events,
        getEvents().map((e) => (e.taskId === id ? { ...e, taskId: null } : e)),
      );
    },

    async getProfile() {
      return { ...defaultProfile(), ...read<Partial<Profile>>(KEYS.profile, {}) };
    },
    async updateProfile(patch) {
      const merged = { ...defaultProfile(), ...read<Partial<Profile>>(KEYS.profile, {}), ...patch };
      write(KEYS.profile, merged);
      return merged;
    },

    async exportData() {
      return {
        exportedAt: now(),
        mode: 'local',
        profile: read(KEYS.profile, {}),
        categories: read(KEYS.categories, []),
        events: getEvents(),
        tasks: getTasks(),
      };
    },
  };
}
