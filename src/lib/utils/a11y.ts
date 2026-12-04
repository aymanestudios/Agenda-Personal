import type { KeyboardEvent } from 'react';

/**
 * Navegación con flechas en un grupo de pestañas (patrón WAI-ARIA "tabs").
 * Mueve el foco y activa la pestaña vecina con ←/→, Inicio y Fin.
 */
export function onTabsKeyDown<T extends string>(e: KeyboardEvent<HTMLElement>, ids: readonly T[], current: T, select: (id: T) => void) {
  const i = ids.indexOf(current);
  let next = -1;
  if (e.key === 'ArrowRight') next = (i + 1) % ids.length;
  else if (e.key === 'ArrowLeft') next = (i - 1 + ids.length) % ids.length;
  else if (e.key === 'Home') next = 0;
  else if (e.key === 'End') next = ids.length - 1;
  if (next < 0) return;
  e.preventDefault();
  const id = ids[next];
  if (id === undefined) return;
  select(id);
  const tabs = e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]');
  tabs[next]?.focus();
}
