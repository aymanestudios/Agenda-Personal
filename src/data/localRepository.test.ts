import { beforeEach, describe, expect, it } from 'vitest';
import { LOCAL_KEYS, createLocalRepository, migrateLocalData, readLocalSnapshot } from './localRepository';
import { allDayKeyToIso } from '@shared/time/dateKeys';
import type { NewEvent, NewTask } from '@shared/types';

// localStorage mínimo para Node.
class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string) {
    return this.m.has(k) ? (this.m.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}
(globalThis as unknown as { localStorage: MemoryStorage }).localStorage = new MemoryStorage();

const baseEvent = (p: Partial<NewEvent> = {}): NewEvent => ({
  title: 'Clase',
  description: null,
  start: '2026-12-04T09:00:00.000Z',
  end: '2026-12-04T10:00:00.000Z',
  allDay: false,
  categoryId: null,
  color: null,
  priority: 'medium',
  location: null,
  reminders: [],
  recurrenceRule: null,
  recurrenceUntil: null,
  status: 'confirmed',
  flexibility: 'fixed',
  taskId: null,
  timezone: 'Europe/Madrid',
  ...p,
});

const baseTask = (p: Partial<NewTask> = {}): NewTask => ({
  title: 'Gimnasio',
  notes: null,
  dueDate: '2026-12-04',
  priority: 'medium',
  status: 'pending',
  categoryId: null,
  tags: [],
  estimatedMinutes: null,
  recurrence: 'daily',
  seriesId: '11111111-1111-4111-8111-111111111111',
  subtasks: [],
  ...p,
});

beforeEach(() => localStorage.clear());

describe('migración de datos locales v1 → v2', () => {
  it('conserva los datos, hace copia y normaliza días completos y series', () => {
    localStorage.setItem(
      LOCAL_KEYS.events,
      JSON.stringify([
        // v1: día completo guardado como medianoche local de Madrid (23:00Z del día anterior)
        { ...baseEvent({ allDay: true, start: '2026-12-23T23:00:00.000Z', end: '2026-12-24T23:00:00.000Z' }), id: 'e1', timezone: undefined },
      ]),
    );
    localStorage.setItem(LOCAL_KEYS.tasks, JSON.stringify([{ ...baseTask(), id: 't1', seriesId: undefined }]));
    localStorage.setItem(LOCAL_KEYS.profile, JSON.stringify({ timezone: 'Europe/Madrid' }));

    // El navegador de la v1 estaba en Madrid.
    const env = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process.env;
    const prevTz = env.TZ;
    env.TZ = 'Europe/Madrid';
    migrateLocalData();
    env.TZ = prevTz;

    const snap = readLocalSnapshot();
    expect(snap.events).toHaveLength(1);
    expect(snap.events[0]?.timezone).toBe('Europe/Madrid');
    // El día civil (24) se conserva como fecha flotante, sin desplazarse al 23.
    expect(snap.events[0]?.start).toBe('2026-12-24T00:00:00.000Z');
    expect(snap.events[0]?.end).toBe('2026-12-25T00:00:00.000Z');
    expect(snap.tasks[0]?.seriesId).toBe('t1');
    expect(localStorage.getItem(LOCAL_KEYS.backup) !== null).toBe(true);
    expect(localStorage.getItem(LOCAL_KEYS.schema)).toBe('2');
  });

  it('no vuelve a migrar ni toca datos ya migrados', () => {
    localStorage.setItem(LOCAL_KEYS.schema, '2');
    const ev = { ...baseEvent({ allDay: true, start: allDayKeyToIso('2026-12-24'), end: allDayKeyToIso('2026-12-25') }), id: 'e1' };
    localStorage.setItem(LOCAL_KEYS.events, JSON.stringify([ev]));
    migrateLocalData();
    expect(readLocalSnapshot().events[0]?.start).toBe('2026-12-24T00:00:00.000Z');
  });
});

describe('repositorio local', () => {
  it('crear con el mismo id es idempotente (doble toque)', async () => {
    const repo = createLocalRepository();
    const id = '22222222-2222-4222-8222-222222222222';
    await repo.createEvent({ ...baseEvent(), id });
    await repo.createEvent({ ...baseEvent(), id });
    expect(await repo.listEvents({ from: '2026-12-01T00:00:00Z', to: '2026-12-31T00:00:00Z' })).toHaveLength(1);
  });

  it('solo devuelve eventos del rango, incluidas las series activas', async () => {
    const repo = createLocalRepository();
    await repo.createEvent(baseEvent({ title: 'dentro' }));
    await repo.createEvent(baseEvent({ title: 'fuera', start: '2027-01-10T09:00:00.000Z', end: '2027-01-10T10:00:00.000Z' }));
    await repo.createEvent(
      baseEvent({ title: 'empieza antes y termina dentro', start: '2026-11-30T22:00:00.000Z', end: '2026-12-01T01:00:00.000Z' }),
    );
    await repo.createEvent(baseEvent({ title: 'serie', start: '2026-01-05T09:00:00.000Z', end: '2026-01-05T10:00:00.000Z', recurrenceRule: 'FREQ=WEEKLY' }));
    await repo.createEvent(
      baseEvent({ title: 'serie terminada', start: '2026-01-05T09:00:00.000Z', end: '2026-01-05T10:00:00.000Z', recurrenceRule: 'FREQ=WEEKLY', recurrenceUntil: '2026-02-01' }),
    );
    const list = await repo.listEvents({ from: '2026-12-01T00:00:00.000Z', to: '2026-12-08T00:00:00.000Z' });
    expect(list.map((e) => e.title).sort()).toEqual(['dentro', 'empieza antes y termina dentro', 'serie']);
  });

  it('ensureTaskOccurrence no duplica repeticiones (recarga / reintentos)', async () => {
    const repo = createLocalRepository();
    const a = await repo.ensureTaskOccurrence({ ...baseTask(), dueDate: '2026-12-05', seriesId: baseTask().seriesId as string });
    const b = await repo.ensureTaskOccurrence({ ...baseTask(), dueDate: '2026-12-05', seriesId: baseTask().seriesId as string });
    expect(a.created).toBe(true);
    expect(b.created).toBe(false);
    expect(b.task.id).toBe(a.task.id);
    expect(await repo.listTasks()).toHaveLength(1);
  });

  it('una repetición recién creada está intacta (createdAt = updatedAt)', async () => {
    const repo = createLocalRepository();
    const { task } = await repo.ensureTaskOccurrence({ ...baseTask(), dueDate: '2026-12-06', seriesId: baseTask().seriesId as string });
    expect(task.createdAt).toBe(task.updatedAt);
  });

  it('actualizar tarea y subtareas es una sola escritura consistente', async () => {
    const repo = createLocalRepository();
    const t = await repo.createTask(baseTask({ subtasks: [{ id: '33333333-3333-4333-8333-333333333333', title: 'a', done: false }] }));
    const u = await repo.updateTask(t.id, { title: 'Nuevo', subtasks: [] });
    expect(u.title).toBe('Nuevo');
    expect(u.subtasks).toHaveLength(0);
    await expect(repo.updateTask('no-existe', { title: 'x' })).rejects.toThrow();
  });
});
