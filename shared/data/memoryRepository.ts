// Repositorio en memoria (sin localStorage). Lo usan las pruebas del asistente para ejecutar
// las herramientas contra la misma interfaz que la app, sin red ni costes.
import type { CalendarEvent, Category, NewEvent, NewTask, Profile, Task } from '../types.ts';
import { DEFAULT_CATEGORIES, defaultProfile } from '../constants.ts';
import { seriesIdOf } from '../tasks/recurringTasks.ts';
import { RepositoryError, eventMayOverlap, type Repository } from './repository.ts';

export interface MemoryState {
  events: CalendarEvent[];
  tasks: Task[];
  categories: Category[];
  profile: Profile;
}

export function createMemoryRepository(init: Partial<MemoryState> = {}, clock: () => Date = () => new Date()): Repository & {
  state: MemoryState;
} {
  let seq = 0;
  const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;
  const state: MemoryState = {
    events: init.events ?? [],
    tasks: init.tasks ?? [],
    categories: init.categories ?? DEFAULT_CATEGORIES.map((c, i) => ({ ...c, id: `c0000000-0000-4000-8000-00000000000${i}` })),
    profile: init.profile ?? defaultProfile(),
  };
  const now = () => clock().toISOString();

  return {
    mode: 'local',
    state,
    async listCategories() {
      return state.categories;
    },
    async listEvents(range) {
      return state.events.filter((e) => eventMayOverlap(e, range));
    },
    async getEvent(id) {
      return state.events.find((e) => e.id === id) ?? null;
    },
    async createEvent(input: NewEvent & { id?: string }) {
      const existing = input.id ? state.events.find((e) => e.id === input.id) : undefined;
      if (existing) return existing;
      const ts = now();
      const ev: CalendarEvent = { ...input, id: input.id ?? uid(), createdAt: ts, updatedAt: ts };
      state.events.push(ev);
      return ev;
    },
    async updateEvent(id, patch) {
      const idx = state.events.findIndex((e) => e.id === id);
      const cur = state.events[idx];
      if (!cur) throw new RepositoryError('El evento ya no existe.', undefined, 'not_found');
      const updated = { ...cur, ...patch, id, updatedAt: now() };
      state.events[idx] = updated;
      return updated;
    },
    async deleteEvent(id) {
      state.events = state.events.filter((e) => e.id !== id);
    },
    async listTasks() {
      return state.tasks;
    },
    async createTask(input: NewTask & { id?: string }) {
      const existing = input.id ? state.tasks.find((t) => t.id === input.id) : undefined;
      if (existing) return existing;
      const ts = now();
      const task: Task = { completedAt: null, ...input, id: input.id ?? uid(), createdAt: ts, updatedAt: ts };
      state.tasks.push(task);
      return task;
    },
    async ensureTaskOccurrence(input) {
      const existing = state.tasks.find((t) => seriesIdOf(t) === input.seriesId && t.dueDate === input.dueDate);
      if (existing) return { task: existing, created: false };
      const ts = now();
      const task: Task = { completedAt: null, ...input, id: uid(), createdAt: ts, updatedAt: ts };
      state.tasks.push(task);
      return { task, created: true };
    },
    async updateTask(id, patch) {
      const idx = state.tasks.findIndex((t) => t.id === id);
      const cur = state.tasks[idx];
      if (!cur) throw new RepositoryError('La tarea ya no existe.', undefined, 'not_found');
      const updated = { ...cur, ...patch, id, updatedAt: now() };
      state.tasks[idx] = updated;
      return updated;
    },
    async deleteTask(id) {
      state.tasks = state.tasks.filter((t) => t.id !== id);
      state.events = state.events.map((e) => (e.taskId === id ? { ...e, taskId: null } : e));
    },
    async getProfile() {
      return state.profile;
    },
    async updateProfile(patch) {
      state.profile = { ...state.profile, ...patch };
      return state.profile;
    },
    async exportData() {
      return { ...state };
    },
  };
}
