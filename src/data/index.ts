import { createLocalRepository } from './localRepository';
import { createSupabaseRepository } from './supabaseRepository';
import { supabase } from './supabaseClient';
import type { Repository } from './repository';

export const repository: Repository = supabase ? createSupabaseRepository(supabase) : createLocalRepository();

export const queryKeys = {
  events: ['events'] as const,
  tasks: ['tasks'] as const,
  categories: ['categories'] as const,
  profile: ['profile'] as const,
};

export type { Repository } from './repository';
export { RepositoryError } from './repository';
