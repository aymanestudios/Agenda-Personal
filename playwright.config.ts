import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  // Puerto propio: así nunca reutiliza tu `npm run dev` (que ahora usa Supabase).
  use: { baseURL: 'http://localhost:5174', trace: 'on-first-retry' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Emulación móvil con Chromium (Safari/iOS real debe probarse en un iPhone físico).
    { name: 'movil', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: 'npm run dev -- --port 5174 --strictPort',
    url: 'http://localhost:5174',
    reuseExistingServer: true,
    // Fuerza el modo local para que las pruebas no dependan de Supabase.
    env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
  },
});
