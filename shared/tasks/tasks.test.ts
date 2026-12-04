import { describe, expect, it } from 'vitest';
import { parseQuickTask } from './quickParse';
import { filterTasks, todayProgress } from './filters';
import { getDayPeriod, greetingFor } from '../time/dayPeriod';
import { formatCountdown, formatMinutes } from '../time/duration';
import type { Task } from '../types';

// 26 nov 2026 es jueves
const TODAY = '2026-11-26';

describe('parseQuickTask', () => {
  it('extrae fecha, prioridad y etiquetas', () => {
    const r = parseQuickTask('Entregar ejercicios mañana !alta #programación', TODAY);
    expect(r).toEqual({ title: 'Entregar ejercicios', dueDate: '2026-11-27', priority: 'high', tags: ['programación'] });
  });

  it('entiende "el viernes" y "pasado mañana"', () => {
    expect(parseQuickTask('Quedar con amigos el viernes', TODAY).dueDate).toBe('2026-11-27');
    expect(parseQuickTask('Médico pasado mañana', TODAY).dueDate).toBe('2026-11-28');
  });

  it('el mismo día de la semana apunta a la semana siguiente', () => {
    expect(parseQuickTask('Gimnasio el jueves', TODAY).dueDate).toBe('2026-12-03');
  });

  it('no deja el título vacío', () => {
    expect(parseQuickTask('hoy', TODAY).title).toBe('hoy');
  });
});

function task(p: Partial<Task>): Task {
  return {
    id: Math.random().toString(),
    title: 't',
    notes: null,
    dueDate: null,
    priority: 'medium',
    status: 'pending',
    categoryId: null,
    tags: [],
    estimatedMinutes: null,
    recurrence: 'none',
    seriesId: null,
    subtasks: [],
    completedAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
    ...p,
  };
}

describe('filtros de tareas', () => {
  const tasks = [
    task({ title: 'hoy-baja', dueDate: TODAY, priority: 'low' }),
    task({ title: 'hoy-urgente', dueDate: TODAY, priority: 'urgent' }),
    task({ title: 'atrasada', dueDate: '2026-11-20' }),
    task({ title: 'futura', dueDate: '2026-12-01' }),
    task({ title: 'bandeja' }),
    task({ title: 'sin-fecha-cat', categoryId: 'c' }),
    task({ title: 'hecha', dueDate: TODAY, status: 'completed', completedAt: '2026-11-26T10:00:00Z' }),
  ];

  it('ordena hoy por prioridad', () => {
    expect(filterTasks(tasks, 'today', TODAY).map((t) => t.title)).toEqual(['hoy-urgente', 'hoy-baja']);
  });

  it('separa bandeja de sin fecha', () => {
    expect(filterTasks(tasks, 'inbox', TODAY).map((t) => t.title)).toEqual(['bandeja']);
    expect(filterTasks(tasks, 'nodate', TODAY)).toHaveLength(2);
    expect(filterTasks(tasks, 'overdue', TODAY).map((t) => t.title)).toEqual(['atrasada']);
  });

  it('calcula el progreso del día', () => {
    expect(todayProgress(tasks, TODAY)).toEqual({ done: 1, total: 3 });
  });
});

describe('textos locales', () => {
  it('saludo según la hora', () => {
    // 07:00Z = 08:00 en Madrid; 15:00Z = 16:00; 22:00Z = 23:00 (y 17:00 en Nueva York).
    expect(getDayPeriod(new Date('2026-11-26T07:00:00Z'), 'Europe/Madrid')).toBe('morning');
    expect(getDayPeriod(new Date('2026-11-26T15:00:00Z'), 'Europe/Madrid')).toBe('afternoon');
    expect(getDayPeriod(new Date('2026-11-26T22:00:00Z'), 'Europe/Madrid')).toBe('night');
    expect(getDayPeriod(new Date('2026-11-26T22:00:00Z'), 'America/New_York')).toBe('afternoon');
    expect(greetingFor('morning', 'Aymane')).toBe('Buenos días, Aymane');
  });

  it('formatea duraciones y cuentas atrás', () => {
    expect(formatMinutes(90)).toBe('1 h 30 min');
    expect(formatMinutes(120)).toBe('2 h');
    expect(formatCountdown(25 * 60000)).toBe('en 25 min');
    expect(formatCountdown(3 * 24 * 3600000)).toBe('en 3 días');
  });
});
