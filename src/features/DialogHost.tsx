import { useUi } from '@/stores/uiStore';
import { EventDialog } from './calendar/EventDialog';
import { TaskDialog } from './tasks/TaskDialog';

/** Diálogos globales de creación/edición, accesibles desde cualquier pantalla. */
export function DialogHost() {
  const eventDialog = useUi((s) => s.eventDialog);
  const taskDialog = useUi((s) => s.taskDialog);
  const closeEvent = useUi((s) => s.closeEvent);
  const closeTask = useUi((s) => s.closeTask);

  return (
    <>
      <EventDialog
        open={eventDialog.open}
        event={eventDialog.open ? eventDialog.event : undefined}
        draft={eventDialog.open ? eventDialog.draft : undefined}
        onClose={closeEvent}
      />
      <TaskDialog
        open={taskDialog.open}
        task={taskDialog.open ? taskDialog.task : undefined}
        draft={taskDialog.open ? taskDialog.draft : undefined}
        onClose={closeTask}
      />
    </>
  );
}
