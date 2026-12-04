# Arquitectura

```
UI (React, src/features/*)
  │  src/hooks/useData.ts  ← TanStack Query: caché por rango, optimismo, invalidación selectiva
  ▼
src/data/Repository (interfaz única)
  ├─ localRepository     → localStorage ("Modo local", migración de esquema v2 con copia de seguridad)
  └─ supabaseRepository  → Supabase (RLS + RPC save_task)   [se carga bajo demanda]
shared/  (sin React/DOM/localStorage; solo Intl + zod; compatible con Deno)
  ├─ types.ts, constants.ts, schemas.ts (Zod)
  ├─ time/  dateKeys (fechas civiles), zoned (zonas IANA), recurrence, agenda, slots, conflicts, reminders, duration, dayPeriod
  ├─ tasks/ filters, quickParse, recurringTasks (idempotente)
  └─ summary/ dailySummary
supabase/functions/_shared/http.ts  ← patrón de seguridad de las futuras Edge Functions
```

## Tiempo y zonas horarias
- **Zona del perfil** (`profiles.timezone`, IANA) decide qué es «hoy», cómo se muestran las horas y la ventana despierto. El dispositivo solo da el valor inicial.
- **Instantes** en UTC (`timestamptz`). **Fechas de entrega**: `yyyy-MM-dd` civil.
- **Días completos**: fecha flotante `yyyy-MM-ddT00:00:00.000Z`, fin exclusivo. No se desplazan al cambiar de zona (restricción `events_all_day_floating`).
- **Repeticiones**: cada evento guarda su `timezone`; se expanden con `shared/time/recurrence.ts` manteniendo la hora local (verano/invierno incluidos). La misma función alimenta Inicio, Calendario, conflictos, huecos y (Fase 4) recordatorios.
- **FullCalendar**: sin plugin de zonas. Recibe la hora de reloj del perfil como si fuera UTC (`timeZone="UTC"`, `now` personalizado) y las fechas que devuelve se convierten de vuelta con `fromFcDate` (`src/features/calendar/fcTime.ts`). Ya no usa `@fullcalendar/rrule`: las ocurrencias se calculan en `shared`.
- Las pruebas de `shared` se ejecutan con varias zonas de entorno (Nueva York, Tokio, UTC, Madrid) para garantizar que nada depende del dispositivo.

## Datos
- **Consultas por rango**: `listEvents({ from, to })` devuelve los eventos que se solapan con el rango + las series activas. Supabase: dos consultas indexadas. Clave de caché `['events', from, to]`; las mutaciones actualizan todas las entradas `['events', …]` y luego las invalidan.
- **Idempotencia**: ids generados en el cliente (crear dos veces = un registro); `ensureTaskOccurrence` + UNIQUE `(user_id, series_id, due_date)`.
- **Atomicidad**: tarea + subtareas en la RPC `save_task` (una transacción). En local, una sola escritura.
- **Errores**: `RepositoryError` con `code` (`network`, `auth`, `not_found`, `validation`, `conflict`); mensajes en español; `logError` sin datos personales.

## Estado de la UI
TanStack Query (servidor) · Zustand `uiStore` (diálogos, avisos, celebración, eventos recién creados) · Zustand persistido `settingsStore` (tema, barra lateral).

## Rendimiento
Inicio carga de inmediato; el resto de secciones con `lazy()`. Chunks de librerías separados (`vendor-react`, `vendor-motion`, `vendor-data`, `vendor-calendar`, `vendor-supabase`). supabase-js solo se descarga en modo Supabase. Fuente Plus Jakarta Sans alojada en el proyecto (`@fontsource-variable`). Sin date-fns ni rrule.

## Seguridad
RLS en todas las tablas · triggers de propietario · `save_task` SECURITY INVOKER · `delete_my_account` (solo `auth.uid()`, confirmación «ELIMINAR», rate limit) · `check_rate_limit` persistente en Postgres · `audit_log` de borrados sin contenido · caché vaciada al cambiar de usuario · PWA sin caché de datos de Supabase.

Detalle de la IA: `docs/AI_TOOLS.md`.
