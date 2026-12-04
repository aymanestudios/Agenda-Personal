import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarPlus, ListPlus, Plus } from 'lucide-react';
import { useUi } from '@/stores/uiStore';

/** Botón flotante de creación rápida, disponible en todas las pantallas. */
export function QuickCreate() {
  const [open, setOpen] = useState(false);
  const openEvent = useUi((s) => s.openEvent);
  const openTask = useUi((s) => s.openTask);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const actions = [
    { label: 'Nueva tarea', icon: ListPlus, run: () => openTask() },
    { label: 'Nuevo evento', icon: CalendarPlus, run: () => openEvent() },
  ];

  return (
    <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-4 z-40 flex flex-col items-end gap-2 lg:bottom-8 lg:right-8">
      <AnimatePresence>
        {open &&
          actions.map((a, i) => (
            <motion.button
              key={a.label}
              type="button"
              initial={{ opacity: 0, y: 12, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1, transition: { delay: (actions.length - i - 1) * 0.04 } }}
              exit={{ opacity: 0, y: 8, scale: 0.9 }}
              onClick={() => {
                setOpen(false);
                a.run();
              }}
              className="card flex h-11 items-center gap-2 rounded-2xl px-4 text-sm font-semibold"
            >
              <a.icon className="size-4 text-accent" aria-hidden />
              {a.label}
            </motion.button>
          ))}
      </AnimatePresence>
      <motion.button
        type="button"
        aria-label={open ? 'Cerrar menú de creación' : 'Crear'}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        whileTap={{ scale: 0.92 }}
        className="grid size-14 place-items-center rounded-2xl bg-linear-to-br from-lavender-500 via-lavender-600 to-[#4f8fd8] text-white shadow-[0_14px_30px_-10px_rgb(101_83_199/0.8)]"
      >
        <motion.span animate={{ rotate: open ? 45 : 0 }} transition={{ type: 'spring', stiffness: 400, damping: 25 }}>
          <Plus className="size-6" aria-hidden />
        </motion.span>
      </motion.button>
    </div>
  );
}
