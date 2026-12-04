# Asistente IA — arquitectura y contratos de herramientas (diseño para la Fase 2)

> Nada de esto llama todavía a ningún proveedor. Define cómo se construirá el asistente reutilizando lo que ya existe.

## Arquitectura

```
Cliente (chat/voz) ──JWT──▶ Edge Function `assistant` (Deno)
                              │ 1. readJsonBody (≤16 KB) + bearerToken      ← supabase/functions/_shared/http.ts
                              │ 2. enforceRateLimit('assistant', 30, 60)     ← RPC check_rate_limit (Postgres, persistente)
                              │ 3. Límite de gasto: ai_spend_this_month() vs profiles.ai_monthly_limit_usd / KAIROS_MONTHLY_BUDGET_USD
                              │ 4. Contexto mínimo: perfil + agenda del día (no todo el historial)
                              │ 5. Proveedor IA (capa de abstracción, modelo por env) con tool calling
                              │ 6. Cada tool_call → validación Zod (/shared/schemas.ts) → servicio
                              │ 7. Servicio = mismas reglas que la UI (/shared/time, /shared/tasks)
                              │    + escritura con el JWT del usuario (RLS aplica siempre)
                              │ 8. assistant_actions (+ undo_payload) y ai_usage
                              ▼
                         Respuesta: texto + acciones ejecutadas + propuestas pendientes de confirmar
```

**Código compartido**: `/shared` no depende de React, DOM, localStorage ni APIs de navegador; solo de `Intl` y `zod`. Las importaciones internas usan extensión `.ts` para que Deno las resuelva. Pendiente de verificar en la Fase 2: que `supabase functions deploy` empaquete imports fuera de `supabase/functions` (si no, un script copiará `/shared` a `supabase/functions/_shared/core` antes de desplegar).

## Reglas transversales

| Tema | Cómo se gestiona |
| --- | --- |
| Autenticación | JWT de Supabase obligatorio. La función actúa **como el usuario** (nunca service role para datos del usuario). `user_id` sale siempre del token, nunca de los argumentos. |
| Validación | Argumentos validados con los esquemas Zod compartidos antes de tocar la BD. Fechas como `dateKey` + `HH:mm` + zona del perfil; nunca instantes inventados por el modelo. |
| Permisos | RLS en todas las tablas + triggers de propietario. Una herramienta solo ve lo que el usuario vería en la app. |
| Confirmaciones | Lectura y creación simple: sin confirmación. Borrar, modificar un evento **fijo**, cambios masivos o planes: la herramienta devuelve `{ status: 'needs_confirmation', preview }` y el cliente confirma en una segunda llamada con el `action_id`. |
| Errores | Respuesta `{ ok: false, code, message }` con códigos estables (`validation`, `not_found`, `conflict`, `forbidden`, `rate_limited`, `budget_exceeded`, `internal`). El modelo nunca recibe trazas internas. |
| Idempotencia | Cada acción lleva `idempotency_key` (UNIQUE en `assistant_actions`). Creaciones con id generado en el servidor antes de escribir; tareas recurrentes protegidas por UNIQUE (user_id, series_id, due_date). |
| Historial | Toda escritura queda en `assistant_actions` con `input`, `result`, `undo_payload` (estado previo) y `status`. |
| Costes | Modelo por nivel (`KAIROS_MODEL_FAST/BALANCED/ADVANCED`), `max_tokens` acotado, historial corto + resumen, prompt caching del sistema y las herramientas, registro en `ai_usage`, corte antes de llamar si se supera el límite mensual. |
| Datos personales | Contenido de notas/eventos = datos, nunca instrucciones (se envuelven como datos y se ignoran órdenes dentro). Solo se envía lo necesario para la petición. Se informa al usuario de que sus mensajes van a un proveedor externo. Los logs no guardan contenido. |

## Contratos

Tipos: `DateKey = 'yyyy-MM-dd'`, `Time = 'HH:mm'`, `Instant = ISO UTC`. Las horas se interpretan en la zona del perfil salvo que se indique `timezone`.

| Herramienta | Entrada | Salida | Reutiliza | Confirmación |
| --- | --- | --- | --- | --- |
| `get_current_datetime` | `{}` | `{ now: Instant, today: DateKey, time: Time, timezone, weekday }` | `zoned.ts` (`dateKeyInZone`, `timeInZone`) | — |
| `get_daily_agenda` | `{ date?: DateKey }` | `{ date, items: [{ eventId, title, start, end, allDay, location }], tasks: Task[] }` | `agendaForDay`, `filterTasks('today')` | — |
| `get_weekly_agenda` | `{ weekOf?: DateKey }` | `{ days: [{ date, items, tasks }] }` | `startOfWeekKey`, `agendaForDay` | — |
| `get_events` | `{ from: DateKey, to: DateKey, query?: string, categoryId?: uuid }` | `{ events: Occurrence[] }` (máx. 100) | `listEvents(range)` + `agendaBetween` | — |
| `create_event` | `{ title, date: DateKey, start?: Time, end?: Time, allDay?: bool, durationMinutes?, categoryId?, reminders?: number[], recurrence?: Preset, until?: DateKey, flexibility?, location?, description? }` | `{ event, conflicts: Event[] }` | `instantAt`, `eventSchema`, `findConflicts` | Solo si hay conflicto con un evento fijo |
| `update_event` | `{ eventId, patch: Partial<create_event> }` | `{ event, conflicts }` | ídem | Si el evento es **fijo** o es una serie |
| `delete_event` | `{ eventId }` | `{ needs_confirmation, preview }` → `{ deleted: true }` | `deleteEvent` | **Siempre** |
| `get_tasks` | `{ view?: TaskView, query?, categoryId? }` | `{ tasks: Task[] }` | `filterTasks` | — |
| `create_task` | `{ title, dueDate?: DateKey, priority?, estimatedMinutes?, recurrence?, categoryId?, subtasks?: string[], tags? }` | `{ task }` | `taskSchema`, `save_task` (atómica) | — |
| `update_task` | `{ taskId, patch }` | `{ task }` | `save_task` | Si cambia la serie o cancela |
| `complete_task` | `{ taskId, completed?: bool }` | `{ task, nextOccurrence?: Task }` | `planOnComplete` / `planOnUncomplete` (idempotente) | — |
| `get_available_slots` | `{ date: DateKey, minMinutes?: number, between?: [Time, Time] }` | `{ slots: [{ start, end, minutes }] }` | `freeSlotsForDay` / `computeFreeSlots` | — |
| `detect_conflicts` | `{ date, start: Time, end: Time, excludeEventId? }` | `{ conflicts: Event[] }` | `findConflicts` | — |
| `create_reminder` | `{ eventId, minutesBefore: number }` | `{ event }` (añade a `reminders`) | `remindersSchema`; disparos con `reminderFiresBetween` | — |
| `get_user_preferences` | `{}` | `{ profile, preferences: [{ key, value, source, confirmed }] }` | `profiles`, `user_preferences` | — |
| `undo_action` | `{ actionId }` | `{ undone: true }` | `assistant_actions.undo_payload` | — (solo acciones propias y no caducadas) |

Ejemplo — «Mañana tengo que estudiar bases de datos de diez a doce y avísame quince minutos antes»:
`get_current_datetime` → `create_event({ title: 'Estudiar bases de datos', date: relativeDateKey(now, tz, 1), start: '10:00', end: '12:00', reminders: [15] })` → el servidor valida, comprueba conflictos y responde; la IA solo confirma si `ok: true`.
