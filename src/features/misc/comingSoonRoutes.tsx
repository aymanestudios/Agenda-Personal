import { BarChart3, CalendarRange, NotebookPen, Sparkles } from 'lucide-react';
import { ComingSoonPage } from '@/features/placeholder/ComingSoonPage';

export function PlannerPage() {
  return (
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
  );
}

export function AssistantPage() {
  return (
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
  );
}

export function NotesPage() {
  return (
    <ComingSoonPage
      title="Notas"
      phase={5}
      icon={NotebookPen}
      intro="Captura ideas y apuntes al vuelo, por texto o voz, y conviértelos en tareas o vincúlalos a eventos."
      features={['Búsqueda y etiquetas', 'Favoritos y archivado', 'Convertir nota en tarea', 'Vincular con eventos']}
    />
  );
}

export function StatsPage() {
  return (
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
  );
}
