# CLAUDE.md — Kairos

Agenda inteligente + tareas + asistente IA. PWA. Español (es-ES). Filosofía: **Tu tiempo, tu vida, a tu manera.**
Ubicación local del autor: `~/TrabajosClase/AgendaPersonal` (Ubuntu, VS Code).

## Estado (04/12/2026)
Fase 1 entregada. Auditoría hecha: **antes de la Fase 2** hay que cumplir los bloqueantes de `docs/PROGRESS.md` §9:
1. `npm run check` en verde · 2. Supabase conectado y migración aplicada · 3. lógica de fechas con zona IANA explícita · 4. código compartido cliente/Edge Function.
Lint, build y E2E **aún no se han ejecutado**: no dar por buenos resultados que no se hayan visto.

## Stack (versiones instaladas)
React 19.3 · TypeScript 5.8 estricto · Vite 6.4 · Tailwind 4.3 (`@tailwindcss/vite`, tokens en `src/styles/index.css`) · motion 12 (`motion/react`) · lucide-react · React Router 7 (`react-router`) · TanStack Query 5 · Zustand 5 · supabase-js 2 · FullCalendar 6 (+ rrule) · date-fns 4 · Zod 3.25 · vite-plugin-pwa 1.3 · Vitest 3 · Playwright 1.65 · ESLint 9.

## Comandos
- `npm run dev` · `npm run build` · `npm run typecheck` · `npm run lint` · `npm test` · `npm run test:e2e` (antes `npx playwright install`)
- `npm run check` = typecheck + lint + test + build (obligatorio antes de cerrar una fase)

## Estructura
```
src/
  components/ui        primitivas (Button, Field, Modal, misc, TaskCheck)
  components/layout    AppShell, Sidebar, BottomNav, QuickCreate, Overlays
  features/<área>      home, calendar, tasks, settings, auth, placeholder, DialogHost
  data/                Repository (interfaz) + local (localStorage) + Supabase
  hooks/               useData (TanStack Query), useNow, useTheme, useMediaQuery
  lib/                 lógica pura y testeada (time/, tasks/, summary/, voice/)
  stores/              Zustand: settings (persistido) y ui (diálogos, avisos, celebración)
  schemas/             Zod (eventos, tareas)
supabase/migrations    SQL versionado con RLS (aún no aplicado a ningún proyecto)
supabase/functions     vacío (Fase 2: assistant)
docs/                  PRODUCT, ARCHITECTURE, DESIGN_SYSTEM, DATABASE, AI_TOOLS, ROADMAP, DECISIONS, PROGRESS
```

## Reglas
- Toda la UI accede a datos **solo** vía `repository` (`src/data`). La IA también: nunca SQL directo.
- Lógica de fechas, huecos, conflictos y recurrencia en `src/lib`, sin dependencias de UI y con tests. En el servidor, siempre con la zona del perfil (no la del entorno).
- Saludos, resúmenes, huecos y estadísticas: **locales, sin IA**.
- Sin Supabase configurado → «Modo local» siempre visible. Nunca datos simulados como reales.
- Sin botones decorativos: lo que no existe se muestra como «Fase N».
- Colores con tokens (`bg-surface`, `text-muted`, `lavender-*`, `mint-*`…). Texto de acento: `text-accent` (AA).
- Animaciones con `motion`; respetar `prefers-reduced-motion`. Sin efectos secundarios dentro de `useMemo`.
- Claves privadas solo en el servidor. Nada con `VITE_` salvo la URL y la anon key de Supabase.
- Pedir permiso para acciones destructivas, costes externos o cambios de arquitectura.

## Errores conocidos (ver PROGRESS §6)
Duplicado al desmarcar una tarea recurrente · animación «evento nuevo» en StrictMode · botón flotante tapa contenido en móvil · `events.timezone` no se envía · subtareas sin transacción.
