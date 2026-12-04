import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  use: { trace: 'on-first-retry' },
  projects: [
    // Puerto propio: así nunca reutiliza tu `npm run dev` (que usa Supabase). Modo local.
    { name: 'desktop', testIgnore: /assistant\.spec/, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5174' } },
    // Emulación móvil con Chromium (Safari/iOS real debe probarse en un iPhone físico).
    { name: 'movil', testIgnore: /assistant\.spec/, use: { ...devices['Pixel 7'], baseURL: 'http://localhost:5174' } },
    // Asistente: modo cuenta contra una URL FALSA que el test simula (sin red real ni costes).
    { name: 'asistente', testMatch: /assistant\.spec/, use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:5175' } },
  ],
  webServer: [
    {
      command: 'npm run dev -- --port 5174 --strictPort',
      url: 'http://localhost:5174',
      reuseExistingServer: true,
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_ANON_KEY: '' },
    },
    {
      command: 'npm run dev -- --port 5175 --strictPort',
      url: 'http://localhost:5175',
      reuseExistingServer: true,
      env: { VITE_SUPABASE_URL: 'http://127.0.0.1:54399', VITE_SUPABASE_ANON_KEY: 'e2e-clave-publica-falsa' },
    },
  ],
});
