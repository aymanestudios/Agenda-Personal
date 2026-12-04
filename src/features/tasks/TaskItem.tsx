import { motion } from 'motion/react';
import { CalendarClock, Clock, ListChecks, Repeat } from 'lucide-react';
import type { Category, Task } from '@shared/types';
import { TaskCheck } from '@/components/ui/TaskCheck';
import { PRIORITY_META, TASK_STATUS_LABEL } from '@shared/constants';
import { fmtDue } from '@/lib/time/format';
import { formatMinutes } from '@shared/time/duration';
import { cn } from '@/lib/utils/cn';

export function TaskItem({
  task,
  category,
  todayKey,
  onToggle,
  onOpen,
  compact,
}: {
  task: Task;
  category?: Category;
  todayKey: string;
  onToggle: () => void;
  onOpen: () => void;
  compact?: boolean;
}) {
  const done = task.status === 'completed';
  const overdue = !done && !!task.dueDate && task.dueDate < todayKey;
  const color = category?.color ?? '#8174E8';
  const subDone = task.subtasks.filter((s) => s.done).length;

  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: 24, transition: { duration: 0.2 } }}
      transition={{ type: 'spring', stiffness: 420, damping: 36 }}
      className={cn(
        'group flex cursor-pointer items-start gap-3 rounded-2xl border border-transparent px-3 py-3 transition-colors hover:border-line hover:bg-surface-2/60',
        compact && 'py-2',
      )}
      onClick={onOpen}
    >
      <div className="pt-0.5">
        <TaskCheck checked={done} onToggle={onToggle} color={color} label={`Completar ${task.title}`} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <motion.p
            animate={{ opacity: done ? 0.55 : 1 }}
            className={cn('truncate text-[15px] font-semibold', done && 'line-through decoration-2')}
          >
            {task.title}
          </motion.p>
          {task.priority !== 'medium' && task.priority !== 'low' && !done && (
            <span
              className="size-2 shrink-0 rounded-full"
              style={{ background: PRIORITY_META[task.priority].color }}
              title={`Prioridad ${PRIORITY_META[task.priority].label}`}
            />
          )}
        </div>
        {!compact && (
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-muted">
            {task.dueDate && (
              <span className={cn('inline-flex items-center gap-1', overdue && 'text-coral-700 dark:text-coral-500')}>
                <CalendarClock className="size-3.5" aria-hidden />
                {fmtDue(task.dueDate, todayKey)}
              </span>
            )}
            {category && (
              <span className="inline-flex items-center gap-1">
                <span className="size-2 rounded-full" style={{ background: category.color }} aria-hidden />
                {category.name}
              </span>
            )}
            {task.estimatedMinutes && (
              <span className="inline-flex items-center gap-1">
                <Clock className="size-3.5" aria-hidden />
                {formatMinutes(task.estimatedMinutes)}
              </span>
            )}
            {task.subtasks.length > 0 && (
              <span className="inline-flex items-center gap-1">
                <ListChecks className="size-3.5" aria-hidden />
                {subDone}/{task.subtasks.length}
              </span>
            )}
            {task.recurrence !== 'none' && <Repeat className="size-3.5" aria-label="Recurrente" />}
            {(task.status === 'in_progress' || task.status === 'postponed') && (
              <span className="rounded-full bg-sun-100 px-2 py-0.5 text-[11px] font-semibold text-[#7a5d00] dark:bg-sun-500/20 dark:text-sun-100">
                {TASK_STATUS_LABEL[task.status]}
              </span>
            )}
            {task.tags.map((t) => (
              <span key={t} className="text-mint-700 dark:text-mint-300">
                #{t}
              </span>
            ))}
          </div>
        )}
      </div>
    </motion.li>
  );
}
