import type {
  CalendarEvent,
  Category,
  EventPatch,
  NewEvent,
  NewTask,
  Profile,
  Task,
  TaskPatch,
} from '@/types/domain';

/**
 * Contrato único de acceso a datos. La UI y, en la Fase 2, las herramientas de la IA
 * trabajan contra esta interfaz, nunca contra SQL directo.
 */
export interface Repository {
  readonly mode: 'local' | 'supabase';

  listCategories(): Promise<Category[]>;

  listEvents(): Promise<CalendarEvent[]>;
  createEvent(input: NewEvent): Promise<CalendarEvent>;
  updateEvent(id: string, patch: EventPatch): Promise<CalendarEvent>;
  deleteEvent(id: string): Promise<void>;

  listTasks(): Promise<Task[]>;
  createTask(input: NewTask): Promise<Task>;
  updateTask(id: string, patch: TaskPatch): Promise<Task>;
  deleteTask(id: string): Promise<void>;

  getProfile(): Promise<Profile>;
  updateProfile(patch: Partial<Profile>): Promise<Profile>;

  /** Exportación de datos personales (derecho de acceso). */
  exportData(): Promise<Record<string, unknown>>;
}

export class RepositoryError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = 'RepositoryError';
  }
}
