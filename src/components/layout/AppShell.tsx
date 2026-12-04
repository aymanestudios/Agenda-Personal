import type { ReactNode } from 'react';
import { useLocation, useOutlet } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { Sidebar } from './Sidebar';
import { BottomNav } from './BottomNav';
import { QuickCreate } from './QuickCreate';
import { Celebration, PwaUpdater, Toaster } from './Overlays';
import { DialogHost } from '@/features/DialogHost';
import { useApplyTheme } from '@/hooks/useTheme';

export function AppShell() {
  const dark = useApplyTheme();
  const location = useLocation();
  const outlet = useOutlet();

  return (
    <div className="flex min-h-dvh bg-bg text-fg">
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[80] focus:rounded-xl focus:bg-surface focus:px-4 focus:py-2"
      >
        Saltar al contenido
      </a>
      <Sidebar dark={dark} />
      <main id="contenido" className="min-w-0 flex-1 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-safe lg:pb-0">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={location.pathname}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.24, ease: [0.22, 1, 0.36, 1] } }}
            exit={{ opacity: 0, y: -6, transition: { duration: 0.1 } }}
            className="h-full"
          >
            {outlet}
          </motion.div>
        </AnimatePresence>
      </main>
      <BottomNav />
      <QuickCreate />
      <DialogHost />
      <Toaster />
      <Celebration />
      <PwaUpdater />
    </div>
  );
}

/** Cabecera estándar de página. */
export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
