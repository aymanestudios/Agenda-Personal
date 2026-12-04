import { useState, type FormEvent } from 'react';
import { CornerDownLeft, Plus } from 'lucide-react';
import { useTaskMutations } from '@/hooks/useData';
import { parseQuickTask } from '@shared/tasks/quickParse';

/** Captura rápida: "Entregar práctica mañana !alta #programación". Sin IA. */
export function QuickAddTask({ todayKey, defaultDue }: { todayKey: string; defaultDue: string | null }) {
  const [value, setValue] = useState('');
  const { create } = useTaskMutations();

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = value.trim();
    if (!text) return;
    const q = parseQuickTask(text, todayKey);
    setValue('');
    try {
      await create.mutateAsync({
        title: q.title,
        notes: null,
        dueDate: q.dueDate ?? defaultDue,
        priority: q.priority ?? 'medium',
        status: 'pending',
        categoryId: null,
        tags: q.tags,
        estimatedMinutes: null,
        recurrence: 'none',
        seriesId: null,
        subtasks: [],
      });
    } catch {
      setValue(text);
    }
  }

  return (
    <form onSubmit={onSubmit} className="card flex items-center gap-3 px-4 py-2">
      <Plus className="size-5 shrink-0 text-accent" aria-hidden />
      <input
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Añade una tarea… (prueba «mañana», «!alta», «#etiqueta»)"
        aria-label="Añadir tarea rápida"
        className="h-11 min-w-0 flex-1 bg-transparent text-[15px] placeholder:text-muted/70 focus:outline-none"
        enterKeyHint="done"
      />
      <kbd className="hidden items-center gap-1 rounded-lg border border-line px-2 py-1 text-[11px] text-muted sm:inline-flex">
        <CornerDownLeft className="size-3" aria-hidden /> Intro
      </kbd>
    </form>
  );
}
