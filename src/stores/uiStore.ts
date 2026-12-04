import { create } from 'zustand';
import type { CalendarEvent, NewEvent, NewTask, Task } from '@shared/types';

export type EventDialogState =
  | { open: false }
  | { open: true; event?: CalendarEvent; draft?: Partial<NewEvent> };

export type TaskDialogState = { open: false } | { open: true; task?: Task; draft?: Partial<NewTask> };

export interface Toast {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'warning' | 'error';
  action?: { label: string; onClick: () => void };
}

interface UiState {
  eventDialog: EventDialogState;
  taskDialog: TaskDialogState;
  toasts: Toast[];
  celebrateAt: number | null;
  /** Eventos recién creados (id → instante) para animar su aparición. */
  recentEventIds: Record<string, number>;
  markEventCreated: (id: string) => void;
  openEvent: (opts?: { event?: CalendarEvent; draft?: Partial<NewEvent> }) => void;
  closeEvent: () => void;
  openTask: (opts?: { task?: Task; draft?: Partial<NewTask> }) => void;
  closeTask: () => void;
  toast: (message: string, tone?: Toast['tone'], action?: Toast['action']) => void;
  dismissToast: (id: number) => void;
  celebrate: () => void;
}

let toastId = 0;

export const useUi = create<UiState>()((set) => ({
  eventDialog: { open: false },
  taskDialog: { open: false },
  toasts: [],
  celebrateAt: null,
  recentEventIds: {},
  markEventCreated: (id) => {
    set((s) => ({ recentEventIds: { ...s.recentEventIds, [id]: Date.now() } }));
    setTimeout(
      () =>
        set((s) => {
          const next = { ...s.recentEventIds };
          delete next[id];
          return { recentEventIds: next };
        }),
      1500,
    );
  },
  openEvent: (opts) => set({ eventDialog: { open: true, ...opts } }),
  closeEvent: () => set({ eventDialog: { open: false } }),
  openTask: (opts) => set({ taskDialog: { open: true, ...opts } }),
  closeTask: () => set({ taskDialog: { open: false } }),
  toast: (message, tone = 'info', action) => {
    const id = ++toastId;
    set((s) => ({ toasts: [...s.toasts, { id, message, tone, action }].slice(-3) }));
    setTimeout(() => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), action ? 8000 : 4000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  celebrate: () => set({ celebrateAt: Date.now() }),
}));
