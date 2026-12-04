import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemePreference = 'light' | 'dark' | 'system';

interface SettingsState {
  theme: ThemePreference;
  sidebarCollapsed: boolean;
  setTheme: (t: ThemePreference) => void;
  toggleSidebar: () => void;
}

/** Preferencias de interfaz por dispositivo (no se sincronizan). */
export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: 'system',
      sidebarCollapsed: false,
      setTheme: (theme) => set({ theme }),
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
    }),
    { name: 'kairos:settings', version: 1 },
  ),
);
