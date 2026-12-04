// Importación de los datos del Modo local a la cuenta de Supabase.
// - Vista previa antes de importar.
// - Sin duplicados: conserva los ids locales (reimportar no crea copias) y detecta
//   coincidencias por título + fecha.
// - Nunca borra los datos del navegador.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { CalendarEvent, Category, Task } from '@shared/types';
import { presetToRule } from '@shared/time/recurrence';
import { readLocalSnapshot } from './localRepository';

export interface ImportPreview {
  events: { total: number; duplicates: number };
  tasks: { total: number; duplicates: number };
  categoriesToCreate: string[];
  hasData: boolean;
}

interface Plan {
  preview: ImportPreview;
  events: CalendarEvent[];
  tasks: Task[];
  categoryMap: Map<string, string | null>;
  newCategories: Category[];
}

const norm = (s: string) => s.trim().toLowerCase();

export const IMPORT_FLAG = (userId: string) => `kairos:v1:imported:${userId}`;

export function hasLocalData(): boolean {
  const s = readLocalSnapshot();
  return s.events.length > 0 || s.tasks.length > 0;
}

async function buildPlan(sb: SupabaseClient): Promise<Plan> {
  const local = readLocalSnapshot();
  const [cats, evs, tks] = await Promise.all([
    sb.from('categories').select('id,name'),
    sb.from('events').select('id,title,starts_at'),
    sb.from('tasks').select('id,title,due_date'),
  ]);
  if (cats.error) throw cats.error;
  if (evs.error) throw evs.error;
  if (tks.error) throw tks.error;

  const serverCats = new Map((cats.data as Array<{ id: string; name: string }>).map((c) => [norm(c.name), c.id]));
  const categoryMap = new Map<string, string | null>();
  const newCategories: Category[] = [];
  for (const c of local.categories) {
    const match = serverCats.get(norm(c.name));
    if (match) categoryMap.set(c.id, match);
    else {
      newCategories.push(c);
      categoryMap.set(c.id, c.id); // se crea con el mismo id
    }
  }

  const evIds = new Set((evs.data as Array<{ id: string }>).map((e) => e.id));
  const evSig = new Set(
    (evs.data as Array<{ title: string; starts_at: string }>).map((e) => `${norm(e.title)}|${new Date(e.starts_at).toISOString()}`),
  );
  const tkIds = new Set((tks.data as Array<{ id: string }>).map((t) => t.id));
  const tkSig = new Set((tks.data as Array<{ title: string; due_date: string | null }>).map((t) => `${norm(t.title)}|${t.due_date}`));

  const events = local.events.filter((e) => !evIds.has(e.id) && !evSig.has(`${norm(e.title)}|${new Date(e.start).toISOString()}`));
  const tasks = local.tasks.filter((t) => !tkIds.has(t.id) && !tkSig.has(`${norm(t.title)}|${t.dueDate}`));

  return {
    preview: {
      events: { total: local.events.length, duplicates: local.events.length - events.length },
      tasks: { total: local.tasks.length, duplicates: local.tasks.length - tasks.length },
      categoriesToCreate: newCategories.map((c) => c.name),
      hasData: local.events.length + local.tasks.length > 0,
    },
    events,
    tasks,
    categoryMap,
    newCategories,
  };
}

export async function previewLocalImport(sb: SupabaseClient): Promise<ImportPreview> {
  return (await buildPlan(sb)).preview;
}

/** Importa y devuelve cuántos registros se crearon. Reejecutable sin duplicar. */
export async function runLocalImport(sb: SupabaseClient, userId: string): Promise<{ events: number; tasks: number }> {
  const plan = await buildPlan(sb);
  const mapCat = (id: string | null) => (id ? (plan.categoryMap.get(id) ?? null) : null);

  if (plan.newCategories.length) {
    const { error } = await sb
      .from('categories')
      .upsert(
        plan.newCategories.map((c) => ({ id: c.id, name: c.name, color: c.color, icon: c.icon, position: c.position + 10 })),
        { onConflict: 'id', ignoreDuplicates: true },
      );
    if (error) throw error;
  }

  // Tareas primero (los eventos pueden apuntar a ellas). save_task es idempotente por id y por serie.
  let tasksCreated = 0;
  for (const t of plan.tasks) {
    const { data, error } = await sb.rpc('save_task', {
      p_id: t.id,
      p_task: {
        title: t.title,
        notes: t.notes,
        due_date: t.dueDate,
        priority: t.priority,
        status: t.status,
        category_id: mapCat(t.categoryId),
        tags: t.tags,
        estimated_minutes: t.estimatedMinutes,
        recurrence_rule: presetToRule(t.recurrence),
        series_id: t.seriesId ?? (t.recurrence !== 'none' ? t.id : null),
        completed_at: t.status === 'completed' ? (t.completedAt ?? new Date().toISOString()) : null,
      },
      p_subtasks: t.subtasks,
      p_create: true,
    });
    if (error) throw error;
    if ((data as { created: boolean }).created) tasksCreated++;
  }

  const importedTaskIds = new Set(plan.tasks.map((t) => t.id));
  const rows = plan.events.map((e) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    starts_at: e.start,
    ends_at: e.end,
    all_day: e.allDay,
    category_id: mapCat(e.categoryId),
    color: e.color,
    priority: e.priority,
    location: e.location,
    reminder_offsets: e.reminders,
    recurrence_rule: e.recurrenceRule,
    recurrence_until: e.recurrenceUntil,
    timezone: e.timezone,
    status: e.status,
    flexibility: e.flexibility,
    task_id: e.taskId && importedTaskIds.has(e.taskId) ? e.taskId : null,
  }));
  if (rows.length) {
    const { error } = await sb.from('events').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw error;
  }

  try {
    localStorage.setItem(IMPORT_FLAG(userId), new Date().toISOString());
  } catch {
    /* sin almacenamiento: no es crítico */
  }
  return { events: rows.length, tasks: tasksCreated };
}
