import type {
  CalendarEvent,
  Category,
  DateRange,
  EventPatch,
  NewEvent,
  NewTask,
  Profile,
  Task,
  TaskPatch,
} from '../types.ts';

/**
 * Contrato único de acceso a datos. La UI y, en la Fase 2, las herramientas de la IA
 * trabajan contra esta interfaz, nunca contra SQL directo.
 *
 * Idempotencia: las creaciones aceptan un `id` generado en el cliente. Repetir la misma
 * creación (doble toque, reintento de red) devuelve el registro existente en vez de duplicarlo.
 */
export interface Repository {
  readonly mode: 'local' | 'supabase';

  listCategories(): Promise<Category[]>;

  /** Eventos que pueden tener ocurrencias en [from, to): los que se solapan y todas las series activas. */
  listEvents(range: DateRange): Promise<CalendarEvent[]>;
  /** Un evento por id (null si no existe o no es del usuario). Opcional: si falta se busca con listEvents. */
  getEvent?(id: string): Promise<CalendarEvent | null>;
  createEvent(input: NewEvent & { id?: string }): Promise<CalendarEvent>;
  updateEvent(id: string, patch: EventPatch): Promise<CalendarEvent>;
  deleteEvent(id: string): Promise<void>;

  listTasks(): Promise<Task[]>;
  /** Crea la tarea (y sus subtareas) de forma atómica. */
  createTask(input: NewTask & { id?: string }): Promise<Task>;
  /**
   * Crea una repetición de una serie solo si no existe ya (seriesId, dueDate).
   * `created: false` indica que ya existía (otro dispositivo, reintento…).
   */
  ensureTaskOccurrence(input: NewTask & { seriesId: string; dueDate: string }): Promise<{ task: Task; created: boolean }>;
  /** Actualiza la tarea; si incluye `subtasks`, se reemplazan en la misma transacción. */
  updateTask(id: string, patch: TaskPatch): Promise<Task>;
  deleteTask(id: string): Promise<void>;

  getProfile(): Promise<Profile>;
  updateProfile(patch: Partial<Profile>): Promise<Profile>;

  /** Exportación de datos personales (derecho de acceso). */
  exportData(): Promise<Record<string, unknown>>;
}

export class RepositoryError extends Error {
  constructor(
    message: string,
    readonly cause?: unknown,
    readonly code?: 'network' | 'auth' | 'not_found' | 'validation' | 'conflict' | 'unknown',
  ) {
    super(message);
    this.name = 'RepositoryError';
  }
}

/** ¿El evento puede tener ocurrencias dentro del rango? (misma regla en local y en Supabase) */
export function eventMayOverlap(e: Pick<CalendarEvent, 'start' | 'end' | 'recurrenceRule' | 'recurrenceUntil'>, range: DateRange): boolean {
  const from = new Date(range.from).getTime();
  const to = new Date(range.to).getTime();
  if (new Date(e.start).getTime() >= to) return false;
  if (!e.recurrenceRule) return new Date(e.end).getTime() > from;
  // Series: activas si no tienen fin o terminan después del inicio del rango (margen de 1 día por zonas).
  if (!e.recurrenceUntil) return true;
  return e.recurrenceUntil >= new Date(from - 86_400_000).toISOString().slice(0, 10);
}
