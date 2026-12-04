import type { Priority } from '@/types/domain';
import { addDaysToKey, parseDateKey, toDateKey } from '@/lib/time/dateKeys';

export interface QuickTask {
  title: string;
  dueDate: string | null;
  priority: Priority | null;
  tags: string[];
}

const WEEKDAYS: Record<string, number> = {
  domingo: 0,
  lunes: 1,
  martes: 2,
  miercoles: 3,
  miércoles: 3,
  jueves: 4,
  viernes: 5,
  sabado: 6,
  sábado: 6,
};

const PRIORITIES: Record<string, Priority> = {
  '!baja': 'low',
  '!1': 'low',
  '!media': 'medium',
  '!2': 'medium',
  '!alta': 'high',
  '!3': 'high',
  '!urgente': 'urgent',
  '!4': 'urgent',
};

/**
 * Interpreta atajos sencillos en la captura rápida, sin IA:
 * "hoy", "mañana", "pasado mañana", "el viernes", "!alta", "#etiqueta".
 */
export function parseQuickTask(input: string, todayKey: string): QuickTask {
  const words = input.trim().split(/\s+/).filter(Boolean);
  const kept: string[] = [];
  const tags: string[] = [];
  let dueDate: string | null = null;
  let priority: Priority | null = null;

  for (let i = 0; i < words.length; i++) {
    const raw = words[i] ?? '';
    const w = raw.toLowerCase();
    const next = (words[i + 1] ?? '').toLowerCase();

    if (w.startsWith('#') && w.length > 1) {
      tags.push(raw.slice(1));
      continue;
    }
    if (PRIORITIES[w]) {
      priority = PRIORITIES[w];
      continue;
    }
    if (w === 'hoy') {
      dueDate = todayKey;
      continue;
    }
    if (w === 'pasado' && (next === 'mañana' || next === 'manana')) {
      dueDate = addDaysToKey(todayKey, 2);
      i++;
      continue;
    }
    if (w === 'mañana' || w === 'manana') {
      dueDate = addDaysToKey(todayKey, 1);
      continue;
    }
    const isEl = w === 'el' && WEEKDAYS[next] !== undefined;
    const dayWord = isEl ? next : w;
    const target = WEEKDAYS[dayWord];
    if (target !== undefined && (isEl || kept.length > 0)) {
      const today = parseDateKey(todayKey);
      let diff = (target - today.getDay() + 7) % 7;
      if (diff === 0) diff = 7;
      today.setDate(today.getDate() + diff);
      dueDate = toDateKey(today);
      if (isEl) i++;
      continue;
    }
    kept.push(raw);
  }

  const title = kept.join(' ').trim();
  return { title: title || input.trim(), dueDate, priority, tags };
}
