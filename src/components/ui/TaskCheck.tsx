import { motion } from 'motion/react';
import { cn } from '@/lib/utils/cn';

/** Casilla redonda con trazo animado al completar. */
export function TaskCheck({
  checked,
  onToggle,
  color = '#8174E8',
  label,
}: {
  checked: boolean;
  onToggle: () => void;
  color?: string;
  label: string;
}) {
  return (
    <motion.button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      whileTap={{ scale: 0.85 }}
      animate={checked ? { scale: [1, 1.18, 1] } : { scale: 1 }}
      transition={{ duration: 0.3 }}
      className={cn(
        'grid size-6 shrink-0 place-items-center rounded-full border-2 transition-colors duration-200',
        !checked && 'hover:bg-surface-2',
      )}
      style={{ borderColor: color, background: checked ? color : 'transparent' }}
    >
      <svg viewBox="0 0 24 24" className="size-3.5" aria-hidden>
        <motion.path
          d="M5 12.5l4.5 4.5L19 7.5"
          fill="none"
          stroke="white"
          strokeWidth={3.2}
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{ pathLength: checked ? 1 : 0, opacity: checked ? 1 : 0 }}
          transition={{ duration: 0.25, ease: 'easeOut' }}
        />
      </svg>
    </motion.button>
  );
}
