# CLAUDE.md — Kairos

Agenda inteligente + tareas + asistente IA. PWA. Español (es-ES). Filosofía: **Tu tiempo, tu vida, a tu manera.**
Ubicación local del autor: `~/TrabajosClase/AgendaPersonal` (Ubuntu, VS Code).

## Estado (04/12/2026)
Fase 1.5 (estabilización) implementada. Ver `docs/PROGRESS.md`: qué está verificado y qué sigue pendiente
(`npm run check` ✅ en verde el 04/12; E2E y Supabase real pendientes). **No empezar la Fase 2
sin revisión del autor.** No dar por buenos resultados que no se hayan visto.

## Stack
React 19 · TypeScript estricto · Vite 6 · Tailwind 4 · motion 12 · lucide-react · React Router 7 · TanStack Query 5 ·
Zustand 5 · supabase-js 2 (carga diferida) · FullCalendar 6 (sin plugin rrule) · Zod 3.25 · vite-plugin-pwa ·
@fontsource-variable/plus-jakarta-sans · Vitest · Playwright. **Sin date-fns ni rrule.**

## Comandos
- `npm run dev` · `npm run build` · `npm run typecheck` · `npm run lint` · `npm test`
- `npm run test:e2e` (primera vez `npm run test:e2e:install`) · `npm run check` · `npm run check:all`

## Estructura
```
shared/                lógica de negocio compartida con el futuro backend (sin React/DOM/localStorage)
  types.ts constants.ts schemas.ts
  time/  dateKeys zoned recurrence agenda slots conflicts reminders duration dayPeriod
  tasks/ filters quickParse recurringTasks      summary/ dailySummary
src/
  components/ui|layout   features/<área>   hooks/useData.ts   stores/   lib/ (format, a11y, logger, voz)
  data/                Repository + local (migración v2) + Supabase (lazy) + importLocal
supabase/migrations    2 migraciones (base + 1.5)   supabase/tests/rls_isolation.sql
supabase/functions/_shared/http.ts   patrón de seguridad de Edge Functions
docs/                  PRODUCT ARCHITECTURE DESIGN_SYSTEM DATABASE AI_TOOLS ROADMAP DECISIONS PROGRESS
```

## Reglas
- Datos **solo** vía `repository` (`src/data`). La IA también: nunca SQL directo.
- Reglas de negocio en `shared/` con tests; nada de duplicarlas en la UI o el servidor. En `shared/` los imports
  internos llevan extensión `.ts` y no se usan APIs de navegador.
- **Tiempo**: zona IANA del perfil (`useProfileTz()`), nunca la del dispositivo ni una fija. Instantes en UTC;
  fechas civiles `yyyy-MM-dd`; días completos como fecha flotante (`allDayKeyToIso`). Formatear con `src/lib/time/format.ts`.
- Eventos: consultar por rango (`useEventsInRange`) y expandir ocurrencias con `occurrencesBetween`/`agendaBetween`.
- Tareas recurrentes: siempre con `seriesId`; completar/desmarcar con `toggleComplete` (idempotente).
- Creaciones con id de cliente (idempotentes). Subtareas solo vía `updateTask`/`createTask` (atómico).
- Saludos, resúmenes, huecos y estadísticas: **locales, sin IA**.
- Sin Supabase → «Modo local» visible. Nunca datos simulados como reales. Sin botones decorativos («Fase N»).
- Animaciones con `motion`; respetar `prefers-reduced-motion`. **Sin efectos secundarios en `useMemo`.**
- Tokens de color (`bg-surface`, `text-muted`, `text-accent`…). Elementos táctiles ≥ 44 px.
- Secretos solo en servidor. Nada con `VITE_` salvo URL y anon key. Logs sin datos personales (`logError`).
- Pedir permiso para acciones destructivas, costes externos o cambios de arquitectura.
