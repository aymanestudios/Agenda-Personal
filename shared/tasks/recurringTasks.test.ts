import { describe, expect, it } from 'vitest';
import { isPristineOccurrence, planOnComplete, planOnUncomplete } from './recurringTasks';
import type { NewTask, Task } from '../types';

let n = 0;
const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function task(p: Partial<Task>): Task {
  return {
    id: id(),
    title: 'Gimnasio',
    notes: null,
    dueDate: '2026-12-04',
    priority: 'medium',
    status: 'pending',
    categoryId: null,
    tags: [],
    estimatedMinutes: null,
    recurrence: 'daily',
    seriesId: 'serie-1',
    subtasks: [],
    completedAt: null,
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...p,
  };
}

/** Simulador mínimo del flujo completo (mismo algoritmo que useTaskMutations). */
function simulate(initial: Task[]) {
  let tasks = [...initial];
  const toggle = (taskId: string) => {
    const t = tasks.find((x) => x.id === taskId)!;
    if (t.status !== 'completed') {
      tasks = tasks.map((x) => (x.id === taskId ? { ...x, status: 'completed', completedAt: 'now', updatedAt: 'now' } : x));
      const plan = planOnComplete(t, tasks, id);
      if (plan.create) tasks.push(fromNew(plan.create));
    } else {
      tasks = tasks.map((x) => (x.id === taskId ? { ...x, status: 'pending', completedAt: null, updatedAt: 'later' } : x));
      const plan = planOnUncomplete(t, tasks);
      tasks = tasks.filter((x) => !plan.deleteIds.includes(x.id));
    }
  };
  return { toggle, get: () => tasks };
}

function fromNew(nt: NewTask): Task {
  const ts = '2026-12-04T12:00:00.000Z';
  return { ...nt, id: id(), completedAt: null, createdAt: ts, updatedAt: ts };
}

const inSeries = (tasks: Task[], due: string) => tasks.filter((t) => t.seriesId === 'serie-1' && t.dueDate === due);

describe('tareas recurrentes idempotentes', () => {
  it('completar crea exactamente una repetición', () => {
    const t = task({});
    const sim = simulate([t]);
    sim.toggle(t.id);
    expect(inSeries(sim.get(), '2026-12-05')).toHaveLength(1);
  });

  it('completar y desmarcar varias veces no duplica (regresión)', () => {
    const t = task({});
    const sim = simulate([t]);
    for (let i = 0; i < 5; i++) sim.toggle(t.id); // completar, desmarcar, completar…
    expect(inSeries(sim.get(), '2026-12-05')).toHaveLength(1);
    sim.toggle(t.id); // queda desmarcada
    expect(inSeries(sim.get(), '2026-12-05')).toHaveLength(0);
  });

  it('desmarcar no borra una repetición editada', () => {
    const t = task({});
    const sim = simulate([t]);
    sim.toggle(t.id);
    const next = inSeries(sim.get(), '2026-12-05')[0]!;
    const edited = { ...next, title: 'Gimnasio (pierna)', updatedAt: '2026-12-04T13:00:00.000Z' };
    expect(isPristineOccurrence(edited)).toBe(false);
    const plan = planOnUncomplete(t, [edited]);
    expect(plan.deleteIds).toEqual([]);
  });

  it('desmarcar no borra una repetición ya completada', () => {
    const t = task({});
    const next = task({ dueDate: '2026-12-05', status: 'completed', completedAt: 'x' });
    expect(planOnUncomplete(t, [t, next]).deleteIds).toEqual([]);
  });

  it('no regenera si la repetición ya existe (otro dispositivo / recarga)', () => {
    const t = task({});
    const existing = task({ dueDate: '2026-12-05' });
    expect(planOnComplete(t, [t, existing], id).create).toBeNull();
  });

  it('si se eliminó la repetición siguiente, se puede volver a generar una sola', () => {
    const t = task({});
    const sim = simulate([t]);
    sim.toggle(t.id);
    const next = inSeries(sim.get(), '2026-12-05')[0]!;
    const without = sim.get().filter((x) => x.id !== next.id); // el usuario la borra
    expect(planOnComplete({ ...t, status: 'pending' }, without, id).create?.dueDate).toBe('2026-12-05');
  });

  it('cambiar la frecuencia afecta a la siguiente repetición sin duplicar', () => {
    const t = task({ recurrence: 'weekly' });
    const plan = planOnComplete(t, [t], id);
    expect(plan.create?.dueDate).toBe('2026-12-11');
    expect(plan.create?.recurrence).toBe('weekly');
  });

  it('tareas sin fecha o no recurrentes no generan nada', () => {
    expect(planOnComplete(task({ dueDate: null }), [], id).create).toBeNull();
    expect(planOnComplete(task({ recurrence: 'none' }), [], id).create).toBeNull();
  });

  it('las tareas antiguas sin serie usan su propio id como serie', () => {
    const legacy = task({ seriesId: null });
    const plan = planOnComplete(legacy, [legacy], id);
    expect(plan.create?.seriesId).toBe(legacy.id);
  });

  it('la repetición copia subtareas sin marcar y con ids nuevos', () => {
    const t = task({ subtasks: [{ id: 's1', title: 'Calentar', done: true }] });
    const plan = planOnComplete(t, [t], id);
    expect(plan.create?.subtasks[0]?.done).toBe(false);
    expect(plan.create?.subtasks[0]?.id).not.toBe('s1');
  });
});
