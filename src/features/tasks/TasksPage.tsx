import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Inbox, Search } from 'lucide-react';
import { PageHeader } from '@/components/layout/AppShell';
import { QuickAddTask } from './QuickAddTask';
import { TaskItem } from './TaskItem';
import { EmptyState, ErrorState, Skeleton } from '@/components/ui/misc';
import { useCategories, useProfileTz, useTaskMutations, useTasks } from '@/hooks/useData';
import { useUi } from '@/stores/uiStore';
import { useNow } from '@/hooks/useNow';
import { TASK_VIEWS, filterTasks, matchesView, sortCompleted, sortTasks, todayProgress, type TaskView } from '@shared/tasks/filters';
import { dateKeyInZone } from '@shared/time/zoned';
import { onTabsKeyDown } from '@/lib/utils/a11y';
import { cn } from '@/lib/utils/cn';

const EMPTY: Record<TaskView, { title: string; description: string }> = {
  today: { title: 'Nada pendiente para hoy', description: 'Añade una tarea o disfruta del tiempo libre.' },
  upcoming: { title: 'Sin tareas próximas', description: 'Las tareas con fecha futura aparecerán aquí.' },
  overdue: { title: 'Nada atrasado', description: 'Vas al día. ¡Bien hecho!' },
  inbox: { title: 'Bandeja vacía', description: 'Captura aquí ideas rápidas sin fecha ni categoría.' },
  nodate: { title: 'Sin tareas sin fecha', description: 'Todas tus tareas tienen fecha de entrega.' },
  completed: { title: 'Aún no has completado tareas', description: 'Las completadas se guardan aquí.' },
};

export function TasksPage() {
  const [view, setView] = useState<TaskView>('today');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const now = useNow(60_000);
  const { tz } = useProfileTz();
  const todayKey = dateKeyInZone(now, tz);

  const { data: tasks = [], isLoading, error, refetch } = useTasks();
  const { data: categories = [] } = useCategories();
  const { toggleComplete } = useTaskMutations();
  const openTask = useUi((s) => s.openTask);
  // Mantiene visibles un instante las tareas recién completadas para que se vea la animación.
  const [lingering, setLingering] = useState<Set<string>>(new Set());
  const timers = useRef(new Map<string, number>());

  function onToggle(id: string) {
    const task = tasks.find((t) => t.id === id);
    if (!task) return;
    if (task.status !== 'completed') {
      setLingering((s) => new Set(s).add(id));
      window.clearTimeout(timers.current.get(id));
      timers.current.set(
        id,
        window.setTimeout(() => {
          setLingering((s) => {
            const n = new Set(s);
            n.delete(id);
            return n;
          });
        }, 1100),
      );
    }
    void toggleComplete(task);
  }

  const counts = useMemo(
    () => Object.fromEntries(TASK_VIEWS.map((v) => [v.id, filterTasks(tasks, v.id, todayKey).length])) as Record<TaskView, number>,
    [tasks, todayKey],
  );

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Las recién completadas siguen en su sitio un instante (se ve la animación sin saltos).
    const inView = tasks.filter(
      (t) =>
        matchesView(t, view, todayKey) ||
        (view !== 'completed' && lingering.has(t.id) && matchesView({ ...t, status: 'pending' }, view, todayKey)),
    );
    const base =
      view === 'completed'
        ? sortCompleted(inView)
        : sortTasks(inView.map((t) => (lingering.has(t.id) ? { ...t, status: 'pending' as const } : t))).map(
            (t) => tasks.find((x) => x.id === t.id) ?? t,
          );
    return base.filter(
      (t) =>
        (!categoryFilter || t.categoryId === categoryFilter) &&
        (!q || t.title.toLowerCase().includes(q) || t.tags.some((tag) => tag.toLowerCase().includes(q))),
    );
  }, [tasks, view, todayKey, query, categoryFilter, lingering]);

  const progress = todayProgress(tasks, todayKey);
  const catById = new Map(categories.map((c) => [c.id, c]));

  return (
    <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 lg:py-10">
      <PageHeader
        title="Tareas"
        subtitle={
          progress.total > 0 ? `Hoy: ${progress.done} de ${progress.total} completadas` : 'Organiza estudios, trabajo y vida personal'
        }
      />

      <QuickAddTask todayKey={todayKey} defaultDue={view === 'today' ? todayKey : null} />

      <div className="mt-5 -mx-4 overflow-x-auto px-4 scrollbar-none sm:mx-0 sm:px-0">
        <div
          role="tablist"
          aria-label="Vistas de tareas"
          className="flex w-max gap-1 rounded-2xl bg-surface-2/70 p-1"
          onKeyDown={(e) => onTabsKeyDown(e, TASK_VIEWS.map((v) => v.id), view, setView)}
        >
          {TASK_VIEWS.map((v) => (
            <button
              key={v.id}
              role="tab"
              type="button"
              aria-selected={view === v.id}
              tabIndex={view === v.id ? 0 : -1}
              onClick={() => setView(v.id)}
              className={cn(
                'relative flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-semibold transition-colors',
                view === v.id ? 'text-fg' : 'text-muted hover:text-fg',
              )}
            >
              {view === v.id && (
                <motion.span layoutId="task-tab" className="absolute inset-0 rounded-xl bg-surface shadow-soft" />
              )}
              <span className="relative">{v.label}</span>
              {counts[v.id] > 0 && v.id !== 'completed' && (
                <span
                  className={cn(
                    'relative rounded-full px-1.5 text-[11px]',
                    v.id === 'overdue' ? 'bg-coral-100 text-coral-700 dark:bg-coral-700/30 dark:text-coral-100' : 'bg-lavender-100 text-lavender-700 dark:bg-lavender-900/60 dark:text-lavender-200',
                  )}
                >
                  {counts[v.id]}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <label className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <span className="sr-only">Buscar tareas</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por título o etiqueta"
            className="h-10 w-full rounded-xl border border-line bg-surface pl-9 pr-3 text-sm focus:border-lavender-400 focus:outline-none"
          />
        </label>
        <select
          aria-label="Filtrar por categoría"
          value={categoryFilter ?? ''}
          onChange={(e) => setCategoryFilter(e.target.value || null)}
          className="h-10 rounded-xl border border-line bg-surface px-3 text-sm"
        >
          <option value="">Todas las categorías</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <section className="card mt-4 p-2" aria-live="polite">
        {error ? (
          <div className="p-3">
            <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
          </div>
        ) : isLoading ? (
          <div className="flex flex-col gap-3 p-3">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-12" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={view === 'completed' ? CheckCircle2 : Inbox}
            title={query || categoryFilter ? 'Sin resultados' : EMPTY[view].title}
            description={query || categoryFilter ? 'Prueba con otra búsqueda o filtro.' : EMPTY[view].description}
          />
        ) : (
          <ul className="flex flex-col">
            <AnimatePresence initial={false}>
              {visible.map((t) => (
                <TaskItem
                  key={t.id}
                  task={t}
                  category={t.categoryId ? catById.get(t.categoryId) : undefined}
                  todayKey={todayKey}
                  onToggle={() => onToggle(t.id)}
                  onOpen={() => openTask({ task: t })}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </div>
  );
}
