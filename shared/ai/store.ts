// Persistencia de acciones del asistente (tabla assistant_actions) y preferencias (user_preferences).
// Interfaz + implementación en memoria para pruebas; la de Supabase vive en la Edge Function.
import type { Card } from './cards.ts';
import type { Op } from './ops.ts';

export type ActionStatus = 'proposed' | 'applied' | 'undone' | 'failed' | 'rejected';

export interface StoredAction {
  id: string;
  conversationId: string | null;
  toolName: string;
  status: ActionStatus;
  /** Operaciones exactas que se mostraron al usuario (lo que se ejecuta al confirmar). */
  ops: Op[];
  /** Inversas de lo aplicado (para deshacer). */
  undo: Op[] | null;
  /** Tarjeta que vio el usuario. */
  preview: Card | null;
  /** Firma de los conflictos mostrados: si cambia al confirmar, se vuelve a preguntar. */
  conflictSignature: string | null;
  idempotencyKey: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface ActionStore {
  get(id: string): Promise<StoredAction | null>;
  save(action: StoredAction): Promise<void>;
  /** Última acción aplicada (de la conversación si se indica), para «deshaz lo último». */
  lastApplied(conversationId: string | null): Promise<StoredAction | null>;
  findByKey(key: string): Promise<StoredAction | null>;
}

export interface Preference {
  key: string;
  value: string;
  source: 'explicit' | 'inferred';
}

export interface PreferenceStore {
  list(): Promise<Preference[]>;
  save(pref: Preference): Promise<void>;
}

export function createMemoryActionStore(): ActionStore & { all: StoredAction[] } {
  const all: StoredAction[] = [];
  return {
    all,
    async get(id) {
      return all.find((a) => a.id === id) ?? null;
    },
    async save(action) {
      const i = all.findIndex((a) => a.id === action.id);
      if (i >= 0) all[i] = { ...action };
      else all.push({ ...action });
    },
    async lastApplied(conversationId) {
      return (
        [...all]
          .reverse()
          .find((a) => a.status === 'applied' && !!a.undo?.length && (conversationId === null || a.conversationId === conversationId)) ?? null
      );
    },
    async findByKey(key) {
      return all.find((a) => a.idempotencyKey === key) ?? null;
    },
  };
}

export function createMemoryPreferenceStore(initial: Preference[] = []): PreferenceStore & { items: Preference[] } {
  const items = [...initial];
  return {
    items,
    async list() {
      return items;
    },
    async save(pref) {
      const i = items.findIndex((p) => p.key === pref.key);
      if (i >= 0) items[i] = pref;
      else items.push(pref);
    },
  };
}
