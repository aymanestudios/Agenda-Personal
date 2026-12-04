# Base de datos (Supabase / PostgreSQL)

Migraciones (aplicar en orden):
1. `supabase/migrations/20261126000000_initial_schema.sql` — esquema base, 17 tablas, RLS.
2. `supabase/migrations/20261204000000_phase15_hardening.sql` — Fase 1.5 (solo añade o reemplaza; no borra datos).

Verificación: `supabase/tests/rls_isolation.sql` (pegar en el SQL Editor; hace ROLLBACK). Debe devolver «RLS OK · 20 comprobaciones superadas».

## Tablas
| Tabla | Fase | Notas |
| --- | --- | --- |
| profiles | 1 | 1:1 con `auth.users`. Zona IANA validada (por defecto **UTC**, nunca Madrid fija), horario, inicio de semana, intervalo. `ai_enabled`, `ai_monthly_limit_usd` (1.5). |
| categories | 1 | 5 por usuario al registrarse. |
| tasks / subtasks | 1 | `due_date` civil. `series_id` + UNIQUE (user_id, series_id, due_date). Check `completed ⇔ completed_at` y «recurrente ⇒ tiene serie». |
| events | 1 | `timestamptz`, `timezone` obligatoria (sin valor por defecto), día completo como fecha flotante (check), RRULE + `recurrence_until`, fijo/flexible, `reminder_offsets`. |
| event_recurrences | 2+ | Excepciones de series. |
| task_time_blocks | 4 | Bloques de trabajo de una tarea. |
| reminders | 4 | Materializados; `occurrence_start` + índice único (programación idempotente). |
| user_preferences | 4 | Memoria: explícita/inferida + `confirmed`. |
| notes, focus_sessions | 5 | |
| conversations, conversation_messages, assistant_actions, ai_usage | 2 | `assistant_actions.undo_payload`, `idempotency_key` único. |
| weekly_plans, push_subscriptions | 4 | |
| rate_limits | 1.5 | Contadores por ventana. Sin políticas: solo vía `check_rate_limit`. |
| audit_log | 1.5 | Borrados de eventos/tareas: solo metadatos. Lectura propia. |

## Funciones
| Función | Tipo | Uso |
| --- | --- | --- |
| `save_task(p_id, p_task, p_subtasks, p_create)` | INVOKER | Crear/editar tarea y reemplazar subtareas en una transacción. `ON CONFLICT DO NOTHING` → idempotente. |
| `check_rate_limit(bucket, limit, window_s)` | DEFINER (usa `auth.uid()`) | Rate limit persistente para Edge Functions. |
| `delete_my_account('ELIMINAR')` | DEFINER (usa `auth.uid()`) | Borra la cuenta propia en cascada. 3 intentos/hora. |
| `ai_spend_this_month()` | INVOKER | Gasto de IA del mes en curso. |
| `is_valid_timezone(tz)` | | Validación barata (sustituye la consulta a `pg_timezone_names`). |
| `assert_same_owner()` | trigger | **Corregido en 1.5**: la versión inicial rompía todos los INSERT en `tasks`. |

## Índices de rango
`events (user_id, starts_at)`, `(user_id, ends_at)`, series `(user_id, recurrence_until) WHERE recurrence_rule IS NOT NULL`, `tasks (user_id, series_id)`.

## Pendiente
- `supabase gen types` cuando haya proyecto enlazado (los tipos de filas siguen escritos a mano).
- Editar una sola ocurrencia de una serie (`event_recurrences`).
