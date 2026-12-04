# Base de datos (Supabase / PostgreSQL)

Migración: `supabase/migrations/20261126000000_initial_schema.sql`.

## Tablas
| Tabla | Fase | Notas |
| --- | --- | --- |
| profiles | 1 | 1:1 con `auth.users`. Zona IANA validada, horario despertar/dormir, inicio de semana, intervalo. Creada por trigger al registrarse. |
| categories | 1 | Se siembran 5 por usuario al registrarse. |
| tasks / subtasks | 1 | `due_date` es `date` local. Check: `completed` ⇔ `completed_at`. |
| events | 1 | `timestamptz`, `all_day` (fin exclusivo), `recurrence_rule` (RRULE) + `recurrence_until`, `flexibility` fijo/flexible, `reminder_offsets` (minutos), `task_id`. |
| event_recurrences | 2+ | Excepciones de series (ocurrencias canceladas/modificadas). |
| task_time_blocks | 4 | Bloques de trabajo de una tarea (vinculados a eventos). |
| reminders | 4 | Recordatorios materializados por el servidor para Web Push. |
| user_preferences | 4 | Memoria: `source` explícita/inferida + `confirmed`. |
| notes, focus_sessions | 5 | |
| conversations, conversation_messages, assistant_actions, ai_usage | 2 | `assistant_actions.undo_payload` para deshacer; `idempotency_key` evita duplicados. |
| weekly_plans | 4 | Propuestas del planificador. |
| push_subscriptions | 4 | |

## Seguridad
- RLS activado en **todas** las tablas. Política "propietario": `user_id = auth.uid()`.
- `user_id` tiene `default auth.uid()`: el cliente nunca lo envía.
- Trigger `assert_same_owner`: impide apuntar a categorías/tareas de otro usuario.
- `assistant_actions` y `ai_usage`: solo lectura desde el cliente (escriben Edge Functions con service role).

## Pendiente
- Migrar a `supabase gen types` cuando haya proyecto enlazado (hoy los tipos de filas están escritos a mano en `supabaseRepository.ts`).
- Endpoint de borrado de cuenta (Fase 6).
- Filtrado de eventos por rango en servidor cuando el volumen lo requiera (hoy se cargan todos los del usuario).
