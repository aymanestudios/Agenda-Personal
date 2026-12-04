# CLAUDE.md — Kairos

Agenda inteligente + tareas + asistente IA. PWA. Español (es-ES). Filosofía: **Tu tiempo, tu vida, a tu manera.**
Ubicación local del autor: `~/TrabajosClase/AgendaPersonal` (Ubuntu, VS Code).

## Estado (04/12/2026)
Fase 1.5 cerrada. **Fase 2 (Kairos AI)**: función desplegada y probada en real con Anthropic (autorizado). Endurecida
con migración 4 (`ai_gate` atómica, presupuesto global, consumo solo por service_role, acciones inmutables). Pendiente
en el equipo del autor: `npm run check:all` (incluye `e2e/assistant.spec.ts`), aplicar migración 4 y redesplegar.
No empezar la Fase 3 hasta cerrar esto. Ver `docs/PROGRESS.md` y `docs/AI_TOOLS.md`.
No dar por buenos resultados que no se hayan visto. Nada de llamadas de pago sin autorización.

## Stack
React 19 · TypeScript estricto · Vite 6 · Tailwind 4 · motion 12 · lucide-react · React Router 7 · TanStack Query 5 ·
Zustand 5 · supabase-js 2 (carga diferida) · FullCalendar 6 (sin plugin rrule) · Zod 3.25 · vite-plugin-pwa ·
@fontsource-variable/plus-jakarta-sans · Vitest · Playwright. **Sin date-fns ni rrule.**

## Comandos
- `npm run dev` · `npm run build` · `npm run typecheck` · `npm run lint` · `npm test`
- `npm run test:e2e` (puerto 5174, Modo local) · `npm run check` · `npm run check:all` · `npm run fn:deploy`

## Estructura
```
shared/                lógica de negocio compartida con el futuro backend (sin React/DOM/localStorage)
  types.ts constants.ts schemas.ts
  time/  dateKeys zoned recurrence agenda slots conflicts reminders duration dayPeriod
  tasks/ filters quickParse recurringTasks      summary/ dailySummary
  data/  repository (contrato) supabaseRepository (app + Edge Function) memoryRepository (tests)
  ai/    provider anthropic models context prompt tools ops planner cards agent store ids mockProvider
src/
  components/ui|layout   features/<área>   hooks/useData.ts   stores/   lib/ (format, a11y, logger, voz)
  data/                Repository + local (migración v2) + Supabase (lazy) + importLocal
supabase/migrations    3 migraciones (base, 1.5, IA)   supabase/tests/rls_isolation.sql · ai_isolation.sql
supabase/functions/assistant   Edge Function (npm run fn:deploy; copia /shared a _shared/core)
src/features/assistant         página, esfera, tarjetas, streaming, conversaciones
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
- IA: toda escritura por `shared/ai/ops.ts` (con deshacer). Las confirmaciones las decide el servidor, nunca el modelo.
  Tests del asistente con `mockProvider` (0 costes). Modelo económico por defecto. Tarjetas = datos validados, nunca HTML.
- Sin Supabase → «Modo local» visible. Nunca datos simulados como reales. Sin botones decorativos («Fase N»).
- Animaciones con `motion`; respetar `prefers-reduced-motion`. **Sin efectos secundarios en `useMemo`.**
- Tokens de color (`bg-surface`, `text-muted`, `text-accent`…). Elementos táctiles ≥ 44 px.
- Secretos solo en servidor. Nada con `VITE_` salvo URL y anon key. Logs sin datos personales (`logError`).
- Pedir permiso para acciones destructivas, costes externos o cambios de arquitectura.
