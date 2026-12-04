// Tipos de dominio de Kairos, compartidos por el frontend y el futuro backend de IA.
// Sin dependencias de React, DOM ni APIs de navegador.

export type Priority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'postponed' | 'cancelled';
export type EventStatus = 'confirmed' | 'tentative' | 'cancelled';
/** fixed: nunca se mueve automáticamente. flexible: el planificador (Fase 4) podrá reubicarlo. */
export type Flexibility = 'fixed' | 'flexible';
export type RecurrencePreset = 'none' | 'daily' | 'weekdays' | 'weekly' | 'monthly';

export interface Category {
  id: string;
  name: string;
  color: string;
  icon: string | null;
  position: number;
}

export interface CalendarEvent {
  id: string;
  title: string;
  description: string | null;
  /**
   * Evento con hora: instante ISO 8601 en UTC.
   * Día completo: fecha "flotante" yyyy-MM-ddT00:00:00.000Z (ver allDayKeyToIso).
   */
  start: string;
  /** Igual que `start`. En día completo es exclusivo (00:00 UTC del día siguiente). */
  end: string;
  allDay: boolean;
  categoryId: string | null;
  /** Color propio; si es null se usa el de la categoría. */
  color: string | null;
  priority: Priority;
  location: string | null;
  /** Minutos de antelación de cada recordatorio. */
  reminders: number[];
  /** Regla RRULE (RFC 5545) sin DTSTART, p. ej. "FREQ=WEEKLY". */
  recurrenceRule: string | null;
  /** Último día (yyyy-MM-dd, inclusivo) de la recurrencia. */
  recurrenceUntil: string | null;
  status: EventStatus;
  flexibility: Flexibility;
  taskId: string | null;
  /** Zona IANA en la que se definió (las repeticiones conservan su hora local). */
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export type NewEvent = Omit<CalendarEvent, 'id' | 'createdAt' | 'updatedAt'>;
export type EventPatch = Partial<NewEvent>;

export interface Subtask {
  id: string;
  title: string;
  done: boolean;
}

export interface Task {
  id: string;
  title: string;
  notes: string | null;
  /** Fecha de entrega en formato yyyy-MM-dd (fecha local del usuario). */
  dueDate: string | null;
  priority: Priority;
  status: TaskStatus;
  categoryId: string | null;
  tags: string[];
  estimatedMinutes: number | null;
  recurrence: RecurrencePreset;
  /** Identifica todas las repeticiones de una tarea recurrente. (seriesId, dueDate) es único. */
  seriesId: string | null;
  subtasks: Subtask[];
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewTask = Omit<Task, 'id' | 'createdAt' | 'updatedAt' | 'completedAt'> & {
  completedAt?: string | null;
};
export type TaskPatch = Partial<Omit<Task, 'id' | 'createdAt' | 'updatedAt'>>;

export interface Profile {
  displayName: string;
  /** Zona horaria IANA, p. ej. "Europe/Madrid". */
  timezone: string;
  /** HH:mm */
  wakeTime: string;
  /** HH:mm */
  sleepTime: string;
  weekStartsOn: 0 | 1;
  slotMinutes: 15 | 30;
}

/** Rango de consulta [from, to) en instantes ISO UTC. */
export interface DateRange {
  from: string;
  to: string;
}

export interface Interval {
  start: Date;
  end: Date;
}
