import { NavLink } from 'react-router';
import { motion } from 'motion/react';
import { ChevronsLeft, ChevronsRight, HardDrive, LogOut, Moon, Sun } from 'lucide-react';
import { NAV_ITEMS } from './navItems';
import { LogoMark } from './Logo';
import { useSettings } from '@/stores/settingsStore';
import { useAuth } from '@/features/auth/AuthProvider';
import { cn } from '@/lib/utils/cn';

export function Sidebar({ dark }: { dark: boolean }) {
  const collapsed = useSettings((s) => s.sidebarCollapsed);
  const toggle = useSettings((s) => s.toggleSidebar);
  const setTheme = useSettings((s) => s.setTheme);
  const { mode, user, signOut } = useAuth();

  return (
    <motion.aside
      initial={false}
      animate={{ width: collapsed ? 84 : 264 }}
      transition={{ type: 'spring', stiffness: 400, damping: 38 }}
      className="sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface/70 px-3 py-5 backdrop-blur-xl lg:flex"
    >
      <div className={cn('mb-8 flex items-center gap-3 px-2', collapsed && 'justify-center px-0')}>
        <LogoMark size={38} />
        {!collapsed && (
          <div className="min-w-0">
            <p className="text-lg font-extrabold leading-none tracking-tight">Kairos</p>
            <p className="mt-1 truncate text-[11px] font-medium text-muted">Tu tiempo, tu vida</p>
          </div>
        )}
      </div>

      <nav aria-label="Principal" className="flex flex-1 flex-col gap-1">
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            title={collapsed ? item.label : undefined}
            className={({ isActive }) =>
              cn(
                'group relative flex h-11 items-center gap-3 rounded-2xl px-3 text-sm font-semibold transition-colors',
                collapsed && 'justify-center px-0',
                isActive ? 'text-lavender-700 dark:text-lavender-100' : 'text-muted hover:bg-surface-2 hover:text-fg',
              )
            }
          >
            {({ isActive }) => (
              <>
                {isActive && (
                  <motion.span
                    layoutId="sidebar-active"
                    className="absolute inset-0 rounded-2xl bg-lavender-100 dark:bg-lavender-900/60"
                    transition={{ type: 'spring', stiffness: 500, damping: 40 }}
                  />
                )}
                <item.icon className="relative size-5 shrink-0" aria-hidden />
                {!collapsed && <span className="relative flex-1 truncate">{item.label}</span>}
                {!collapsed && item.phase && (
                  <span className="relative rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] font-bold text-muted">
                    F{item.phase}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="flex flex-col gap-1 border-t border-line pt-3">
        {mode === 'local' && (
          <NavLink
            to="/ajustes"
            className={cn(
              'mb-1 flex items-center gap-2 rounded-xl bg-peach-100 px-3 py-2 text-xs font-semibold text-peach-700 dark:bg-peach-700/20 dark:text-peach-100',
              collapsed && 'justify-center px-0',
            )}
            title="Modo local: los datos se guardan solo en este navegador"
          >
            <HardDrive className="size-4 shrink-0" aria-hidden />
            {!collapsed && <span>Modo local</span>}
          </NavLink>
        )}
        <SidebarButton
          collapsed={collapsed}
          onClick={() => setTheme(dark ? 'light' : 'dark')}
          icon={dark ? Sun : Moon}
          label={dark ? 'Modo claro' : 'Modo oscuro'}
        />
        {mode === 'supabase' && user && (
          <SidebarButton collapsed={collapsed} onClick={() => void signOut()} icon={LogOut} label="Cerrar sesión" />
        )}
        <SidebarButton
          collapsed={collapsed}
          onClick={toggle}
          icon={collapsed ? ChevronsRight : ChevronsLeft}
          label={collapsed ? 'Expandir' : 'Contraer'}
        />
      </div>
    </motion.aside>
  );
}

function SidebarButton({
  collapsed,
  onClick,
  icon: Icon,
  label,
}: {
  collapsed: boolean;
  onClick: () => void;
  icon: typeof Sun;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={collapsed ? label : undefined}
      aria-label={label}
      className={cn(
        'flex h-10 items-center gap-3 rounded-xl px-3 text-sm font-medium text-muted transition-colors hover:bg-surface-2 hover:text-fg',
        collapsed && 'justify-center px-0',
      )}
    >
      <Icon className="size-[18px] shrink-0" aria-hidden />
      {!collapsed && label}
    </button>
  );
}
