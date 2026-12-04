import { useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { motion } from 'motion/react';
import { MoreHorizontal } from 'lucide-react';
import { NAV_ITEMS } from './navItems';
import { Modal } from '@/components/ui/Modal';
import { cn } from '@/lib/utils/cn';

const primary = NAV_ITEMS.filter((i) => i.mobilePrimary);
const secondary = NAV_ITEMS.filter((i) => !i.mobilePrimary);

export function BottomNav() {
  const [moreOpen, setMoreOpen] = useState(false);
  const { pathname } = useLocation();
  const inSecondary = secondary.some((i) => pathname.startsWith(i.to));

  return (
    <>
      <nav
        aria-label="Principal"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/85 pb-safe backdrop-blur-xl lg:hidden"
      >
        <ul className="mx-auto flex max-w-lg items-stretch justify-around px-2">
          {primary.map((item) => (
            <li key={item.to} className="flex-1">
              <NavLink
                to={item.to}
                end={item.to === '/'}
                className={({ isActive }) =>
                  cn(
                    'relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors',
                    isActive ? 'text-lavender-600 dark:text-lavender-300' : 'text-muted',
                  )
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="bottom-active"
                        className="absolute top-1.5 h-8 w-14 rounded-full bg-lavender-100 dark:bg-lavender-900/60"
                        transition={{ type: 'spring', stiffness: 500, damping: 38 }}
                      />
                    )}
                    <item.icon className="relative size-[22px]" aria-hidden />
                    <span className="relative">{item.label}</span>
                  </>
                )}
              </NavLink>
            </li>
          ))}
          <li className="flex-1">
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              className={cn(
                'relative flex h-16 w-full flex-col items-center justify-center gap-1 text-[11px] font-semibold',
                inSecondary ? 'text-lavender-600 dark:text-lavender-300' : 'text-muted',
              )}
            >
              <MoreHorizontal className="size-[22px]" aria-hidden />
              Más
            </button>
          </li>
        </ul>
      </nav>

      <Modal open={moreOpen} onClose={() => setMoreOpen(false)} title="Más secciones">
        <ul className="grid grid-cols-2 gap-2">
          {secondary.map((item) => (
            <li key={item.to}>
              <NavLink
                to={item.to}
                onClick={() => setMoreOpen(false)}
                className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/60 p-4 text-sm font-semibold"
              >
                <item.icon className="size-5 text-accent" aria-hidden />
                <span className="flex-1">{item.label}</span>
                {item.phase && <span className="text-[10px] font-bold text-muted">F{item.phase}</span>}
              </NavLink>
            </li>
          ))}
        </ul>
      </Modal>
    </>
  );
}
