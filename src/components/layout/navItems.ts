import {
  BarChart3,
  CalendarDays,
  CalendarRange,
  CheckCircle2,
  Home,
  NotebookPen,
  Settings,
  Sparkles,
  type LucideIcon,
} from 'lucide-react';

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Fase en la que llega la funcionalidad completa (para señalizarlo). */
  phase?: number;
  mobilePrimary?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Inicio', icon: Home, mobilePrimary: true },
  { to: '/calendario', label: 'Calendario', icon: CalendarDays, mobilePrimary: true },
  { to: '/tareas', label: 'Tareas', icon: CheckCircle2, mobilePrimary: true },
  { to: '/planificador', label: 'Planificador', icon: CalendarRange, phase: 4 },
  { to: '/asistente', label: 'Asistente', icon: Sparkles, phase: 2, mobilePrimary: true },
  { to: '/notas', label: 'Notas', icon: NotebookPen, phase: 5 },
  { to: '/estadisticas', label: 'Estadísticas', icon: BarChart3, phase: 5 },
  { to: '/ajustes', label: 'Ajustes', icon: Settings },
];
