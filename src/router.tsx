import { lazy, Suspense } from 'react';
import { createBrowserRouter, Link } from 'react-router';
import { BarChart3, CalendarRange, NotebookPen, Sparkles } from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { RequireAuth } from '@/features/auth/RequireAuth';
import { AuthPage } from '@/features/auth/AuthPage';
import { HomePage } from '@/features/home/HomePage';
import { TasksPage } from '@/features/tasks/TasksPage';
import { SettingsPage } from '@/features/settings/SettingsPage';
import { ComingSoonPage } from '@/features/placeholder/ComingSoonPage';
import { Skeleton } from '@/components/ui/misc';

// FullCalendar es la dependencia más pesada: se carga solo al abrir el calendario.
const CalendarPage = lazy(() => import('@/features/calendar/CalendarPage'));

function CalendarFallback() {
  return (
    <div className="flex h-[80dvh] flex-col gap-3 p-6">
      <Skeleton className="h-10 w-1/3" />
      <Skeleton className="flex-1" />
    </div>
  );
}

function NotFound() {
  return (
    <div className="grid min-h-[60dvh] place-items-center px-6 text-center">
      <div>
        <p className="text-5xl font-extrabold text-accent">404</p>
        <p className="mt-2 font-semibold">Esta página no existe</p>
        <Link to="/" className="mt-4 inline-block font-bold text-accent underline underline-offset-4">
          Volver al inicio
        </Link>
      </div>
    </div>
  );
}

export const router = createBrowserRouter([
  { path: '/auth', element: <AuthPage /> },
  {
    path: '/',
    element: (
      <RequireAuth>
        <AppShell />
      </RequireAuth>
    ),
    children: [
      { index: true, element: <HomePage /> },
      {
        path: 'calendario',
        element: (
          <Suspense fallback={<CalendarFallback />}>
            <CalendarPage />
          </Suspense>
        ),
      },
      { path: 'tareas', element: <TasksPage /> },
      {
        path: 'planificador',
        element: (
          <ComingSoonPage
            title="Planificador semanal"
            phase={4}
            icon={CalendarRange}
            intro="Dile a Kairos qué quieres conseguir esta semana y generará una propuesta realista respetando tus eventos fijos, descansos y horarios. Nada se aplica sin tu confirmación."
            features={[
              'Motor determinista que nunca inventa huecos',
              'Vista previa de bloques nuevos y cambios',
              'Explicación de conflictos y tareas sin hueco',
              'Respeta eventos fijos, sueño, comidas y descansos',
              'Edición manual antes de aplicar',
              'Deshacer el plan aplicado',
            ]}
          />
        ),
      },
      {
        path: 'asistente',
        element: (
          <ComingSoonPage
            title="Asistente"
            phase={2}
            icon={Sparkles}
            orb
            intro="Un asistente que consulta tus datos reales y ejecuta acciones mediante herramientas validadas en el servidor: crear eventos, mover tareas, buscar huecos… La voz llega en la Fase 3."
            features={[
              '«¿Qué tengo que hacer hoy?» con tus datos reales',
              'Varias instrucciones en un mismo mensaje',
              'Confirmación antes de borrar o reorganizar',
              'Historial de acciones y deshacer',
              'Claves de API solo en el servidor',
              'Control de consumo y límites de gasto',
            ]}
          />
        ),
      },
      {
        path: 'notas',
        element: (
          <ComingSoonPage
            title="Notas"
            phase={5}
            icon={NotebookPen}
            intro="Captura ideas y apuntes al vuelo, por texto o voz, y conviértelos en tareas o vincúlalos a eventos."
            features={['Búsqueda y etiquetas', 'Favoritos y archivado', 'Convertir nota en tarea', 'Vincular con eventos']}
          />
        ),
      },
      {
        path: 'estadisticas',
        element: (
          <ComingSoonPage
            title="Estadísticas"
            phase={5}
            icon={BarChart3}
            intro="Gráficos claros de tu progreso, separando siempre lo planificado de lo que realmente has hecho."
            features={[
              'Tareas completadas por día y semana',
              'Horas planificadas vs. reales',
              'Distribución por categorías',
              'Sesiones de concentración',
            ]}
          />
        ),
      },
      { path: 'ajustes', element: <SettingsPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
