import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/layout/AppShell';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { HomePage } from '@/features/home/HomePage';
import { CalendarFallback, NotFoundPage, PageFallback } from '@/features/misc/RoutePages';

// Inicio se carga de inmediato (es la primera pantalla). El resto, bajo demanda.
const CalendarPage = lazy(() => import('@/features/calendar/CalendarPage'));
const TasksPage = lazy(() => import('@/features/tasks/TasksPage').then((m) => ({ default: m.TasksPage })));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const AuthPage = lazy(() => import('@/features/auth/AuthPage').then((m) => ({ default: m.AuthPage })));
const PlannerPage = lazy(() => import('@/features/misc/comingSoonRoutes').then((m) => ({ default: m.PlannerPage })));
const AssistantPage = lazy(() => import('@/features/misc/comingSoonRoutes').then((m) => ({ default: m.AssistantPage })));
const NotesPage = lazy(() => import('@/features/misc/comingSoonRoutes').then((m) => ({ default: m.NotesPage })));
const StatsPage = lazy(() => import('@/features/misc/comingSoonRoutes').then((m) => ({ default: m.StatsPage })));

const page = (node: ReactNode, fallback: ReactNode = <PageFallback />) => <Suspense fallback={fallback}>{node}</Suspense>;

export const router = createBrowserRouter([
  { path: '/auth', element: page(<AuthPage />) },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: 'calendario', element: page(<CalendarPage />, <CalendarFallback />) },
      { path: 'tareas', element: page(<TasksPage />) },
      { path: 'planificador', element: page(<PlannerPage />) },
      { path: 'asistente', element: page(<AssistantPage />) },
      { path: 'notas', element: page(<NotesPage />) },
      { path: 'estadisticas', element: page(<StatsPage />) },
      { path: 'ajustes', element: page(<SettingsPage />) },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
]);
