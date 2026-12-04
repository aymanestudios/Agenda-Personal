import { useEffect } from 'react';
import { useSettings } from '@/stores/settingsStore';
import { useMediaQuery } from './useMediaQuery';

/** Aplica la clase .dark al <html> con una transición suave (salvo movimiento reducido). */
export function useApplyTheme() {
  const theme = useSettings((s) => s.theme);
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)');
  const dark = theme === 'dark' || (theme === 'system' && systemDark);

  useEffect(() => {
    const root = document.documentElement;
    if (root.classList.contains('dark') === dark) return;
    root.classList.add('theme-transition');
    root.classList.toggle('dark', dark);
    const meta = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
    meta.forEach((m) => m.setAttribute('content', dark ? '#1B1D30' : '#F7F6FC'));
    const id = window.setTimeout(() => root.classList.remove('theme-transition'), 400);
    return () => window.clearTimeout(id);
  }, [dark]);

  return dark;
}
