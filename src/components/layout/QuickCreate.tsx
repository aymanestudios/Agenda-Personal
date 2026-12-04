import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { CalendarPlus, ListPlus, Plus } from 'lucide-react';
import { useUi } from '@/stores/uiStore';
import { useIsDesktop } from '@/hooks/useMediaQuery';

/** true mientras hay un campo de texto enfocado (en móvil = teclado virtual abierto). */
function useTextInputFocused(): boolean {
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    const isText = (el: EventTarget | null) =>
      el instanceof HTMLElement &&
      (el.isContentEditable ||
        el.tagName === 'TEXTAREA' ||
        el.tagName === 'SELECT' ||
        (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range'].includes((el as HTMLInputElement).type)));
    const onIn = (e: FocusEvent) => setFocused(isText(e.target));
    // focusout se dispara antes de que el nuevo elemento reciba el foco: se comprueba después.
    const onOut = () => window.setTimeout(() => setFocused(isText(document.activeElement)), 0);
    document.addEventListener('focusin', onIn);
    document.addEventListener('focusout', onOut);
    return () => {
      document.removeEventListener('focusin', onIn);
      document.removeEventListener('focusout', onOut);
    };
  }, []);
  return focused;
}

/** true al desplazarse hacia abajo; false al subir o cerca del principio. */
function useScrollingDown(): boolean {
  const [down, setDown] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      if (Math.abs(y - last) < 8) return;
      setDown(y > last && y > 80);
      last = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return down;
}

/**
 * Botón flotante de creación rápida. Nunca debe impedir usar otras funciones:
 * - se oculta con un diálogo abierto o el teclado virtual visible,
 * - en móvil se esconde al desplazarse hacia abajo y en el calendario (que tiene su botón «Nuevo»),
 * - respeta la barra inferior y las safe areas de iOS.
 */
export function QuickCreate() {
  const [open, setOpen] = useState(false);
  const openEvent = useUi((s) => s.openEvent);
  const openTask = useUi((s) => s.openTask);
  const dialogOpen = useUi((s) => s.eventDialog.open || s.taskDialog.open);
  const { pathname } = useLocation();
  const isDesktop = useIsDesktop();
  const typing = useTextInputFocused();
  const scrollingDown = useScrollingDown();

  // En el asistente el campo de texto ocupa la parte inferior: el botón no aparece.
  const hidden = dialogOpen || typing || pathname.startsWith('/asistente') || (!isDesktop && (scrollingDown || pathname.startsWith('/calendario')));

  useEffect(() => {
    if (hidden) setOpen(false);
  }, [hidden]);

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
    <AnimatePresence>
      {!hidden && (
        <motion.div
          key="fab"
          initial={{ opacity: 0, y: 24, scale: 0.9 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.9 }}
          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
          className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-[max(1rem,env(safe-area-inset-right))] z-40 flex flex-col items-end gap-2 lg:bottom-8 lg:right-8"
        >
          {open && <div className="fixed inset-0 -z-10" onClick={() => setOpen(false)} aria-hidden />}
          <div role="group" aria-label="Creación rápida" className="flex flex-col items-end gap-2">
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
                  className="card flex h-12 items-center gap-2 rounded-2xl px-4 text-sm font-semibold"
                >
                  <a.icon className="size-4 text-accent" aria-hidden />
                  {a.label}
                </motion.button>
              ))}
          </AnimatePresence>
          </div>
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
        </motion.div>
      )}
    </AnimatePresence>
  );
}
