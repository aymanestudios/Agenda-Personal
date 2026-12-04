import { createLocalRepository } from './localRepository';
import { getSupabase } from './supabaseClient';
import type { Repository } from './repository';

/**
 * En modo Supabase, el repositorio real (y supabase-js) se carga bajo demanda la primera vez
 * que se usa. Cada método espera a que esté listo y delega en él.
 */
function createLazySupabaseRepository(): Repository {
  let impl: Promise<Repository> | null = null;
  const load = () =>
    (impl ??= Promise.all([getSupabase()!, import('./supabaseRepository')]).then(([sb, m]) =>
      m.createSupabaseRepository(sb),
    ));
  return {
    mode: 'supabase',
    listCategories: async () => (await load()).listCategories(),
    listEvents: async (range) => (await load()).listEvents(range),
    createEvent: async (input) => (await load()).createEvent(input),
    updateEvent: async (id, patch) => (await load()).updateEvent(id, patch),
    deleteEvent: async (id) => (await load()).deleteEvent(id),
    listTasks: async () => (await load()).listTasks(),
    createTask: async (input) => (await load()).createTask(input),
    ensureTaskOccurrence: async (input) => (await load()).ensureTaskOccurrence(input),
    updateTask: async (id, patch) => (await load()).updateTask(id, patch),
    deleteTask: async (id) => (await load()).deleteTask(id),
    getProfile: async () => (await load()).getProfile(),
    updateProfile: async (patch) => (await load()).updateProfile(patch),
    exportData: async () => (await load()).exportData(),
  };
}

export const repository: Repository = getSupabase() ? createLazySupabaseRepository() : createLocalRepository();

export const queryKeys = {
  /** Prefijo de todas las consultas de eventos (por rango). */
  eventsAll: ['events'] as const,
  events: (from: string, to: string) => ['events', from, to] as const,
  tasks: ['tasks'] as const,
  categories: ['categories'] as const,
  profile: ['profile'] as const,
};

export type { Repository } from './repository';
export { RepositoryError } from './repository';
