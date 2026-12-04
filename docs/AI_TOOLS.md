# Kairos AI — arquitectura y herramientas (Fase 2, implementado)

## Flujo

```
AssistantPage ──JWT──▶ Edge Function `assistant` (Deno)
  (SSE)                  1. POST ≤16 KB · JWT → auth.getUser · Zod del cuerpo
                         2. ai_enabled · clave configurada
                         3. ai_gate (service_role, atómica): 10/min · 150/día · presupuesto usuario · presupuesto
                            GLOBAL mes/día · una petición a la vez · reserva cupo (≤ 0,05 $ por petición)
                         4. Historial (12 mensajes, resultados recortados) + mensaje del usuario con id = requestId (dedupe)
                         5. runAgent (shared/ai/agent.ts)
                              ├─ AiProvider (anthropic.ts: fetch + SSE, caché en sistema y herramientas)
                              └─ runTool → Zod estricto → política de confirmación → executeOps → Repository (RLS)
                         6. ai_record_usage_svc tras CADA llamada · el bucle para si la siguiente no cabe en el cupo
                            · mensajes + tarjetas · ai_end_svc (siempre, en finally)
                         ▼
                  eventos: meta · status (herramienta real) · text · card · tool_done · error · done(invalidate)
```

Confirmar, rechazar y deshacer: `POST {type:'decide'|'undo'}` → `decideAction`/`undoAction`. **Sin modelo, sin coste.**

## Código
| Archivo | Qué hace |
| --- | --- |
| `shared/ai/provider.ts` | Tipos neutrales y `AiProvider` (para cambiar de proveedor). |
| `shared/ai/anthropic.ts` | Messages API con streaming; errores sin filtrar el cuerpo; cancelación. |
| `shared/ai/models.ts` | Modelos por nivel (env), precios oficiales, `chooseTier`, `estimateCost`. |
| `shared/ai/context.ts` | Fecha, hora, zona, semana y tira de 15 días (reloj del servidor + zona del perfil). |
| `shared/ai/prompt.ts` | Personalidad y reglas (estable → caché). |
| `shared/ai/tools.ts` | 21 herramientas, política de confirmación, `decideAction`, `undoAction`. |
| `shared/ai/ops.ts` | Escrituras con su inversa (deshacer) y fallos parciales. |
| `shared/ai/planner.ts` | Reparto determinista de bloques en huecos reales. |
| `shared/ai/cards.ts` | Esquemas de tarjetas (el cliente las vuelve a validar). |
| `shared/ai/agent.ts` | Bucle: 6 pasos, 12 herramientas, detección de bucles, cancelación. |
| `shared/data/supabaseRepository.ts` | El mismo repositorio que la app, ahora compartido con el servidor. |

## Herramientas
Consulta: `get_current_datetime`, `get_agenda` (≤14 días, incluye tareas), `search_events`, `get_tasks`,
`get_upcoming_deadlines`, `get_available_slots`, `detect_conflicts`, `get_categories`, `get_user_preferences`.
Escritura: `create_event`, `update_event` (también mover/reprogramar), `add_reminder`, `delete_event`, `create_task`,
`update_task` (también reprogramar), `complete_task`, `delete_task`, `create_task_time_block`, `save_preference`.
Planificación: `propose_task_schedule` (la aplicación la hace el usuario con el botón; no es una herramienta del modelo).
Recuperación: `undo_last_action`.

Ajustes respecto al diseño: `get_daily_agenda`/`get_weekly_agenda`/`get_events` → `get_agenda`; `reschedule_*` dentro de
`update_*`; `create_reminder`/`update_reminder`/`delete_reminder` → `add_reminder` y `reminders` en `update_event`;
`apply_approved_plan` → botón «Aceptar plan» (validado en el servidor). `propose_daily_plan` queda para la Fase 4.

## Confirmaciones (las decide el servidor)
| Automático (con deshacer) | Pide confirmación (vista previa) |
| --- | --- |
| Consultas · crear tarea · crear evento sin conflictos · recordatorio · completar · mover un evento flexible o creado hace < 30 min · cambiar detalles | Borrar · series recurrentes · mover un evento fijo · conflictos · planes · cancelar tarea · sobrescribir notas · más de 5 escrituras en una petición |

La propuesta guarda las operaciones exactas y la firma de conflictos; caduca a los 30 min. Al aceptar se recalculan los
conflictos: si cambiaron, se vuelve a mostrar la tarjeta (`stale`).

## Seguridad
`user_id` nunca está en los argumentos (test). Esquemas `additionalProperties:false`. Ids inexistentes → `not_found`.
Textos de eventos y tareas = datos (prompt + test de inyección: aunque el modelo intente borrar, el servidor exige confirmación).
Errores al modelo sin trazas. Logs sin contenido personal.

## Costes (precios oficiales del 04/12/2026, USD/MTok)
| Modelo | Entrada | Salida | Caché lectura | Uso |
| --- | --- | --- | --- | --- |
| `claude-haiku-5-5` | 0,10 | 0,50 | 0,01 | Por defecto |
| `claude-sonnet-5-5` | 2 | 10 | 0,10 | Planificar / peticiones largas |
| `claude-opus-5-5` | 4 | 20 | 0,20 | Desactivado (`KAIROS_ALLOW_ADVANCED=true`) |

Estimación por interacción típica (2–3 llamadas, ~4 k tokens de sistema+herramientas en caché, ~1,5 k de entrada,
~300 de salida): **Haiku ≈ 0,0005–0,001 $**, Sonnet ≈ 0,01–0,02 $. Pendiente de medir con llamadas reales.
