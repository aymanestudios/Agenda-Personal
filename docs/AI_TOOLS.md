# Herramientas de la IA (diseño para la Fase 2)

La IA **nunca** ejecuta SQL ni accede libremente a la BD. Solo llama a estas herramientas, que se ejecutan en la Edge Function `assistant` con el JWT del usuario y validación Zod. Solo puede afirmar que algo está hecho si la herramienta devolvió éxito.

| Herramienta | Tipo | Confirmación |
| --- | --- | --- |
| get_current_datetime | lectura | — |
| get_daily_agenda / get_weekly_agenda | lectura | — |
| get_events / search_events | lectura | — |
| get_tasks | lectura | — |
| get_available_slots | lectura (usa `lib/time/slots`) | — |
| detect_conflicts | lectura (usa `lib/time/conflicts`) | — |
| get_user_preferences | lectura | — |
| get_productivity_stats | lectura | — |
| create_event / create_task / create_note / create_reminder | escritura | no (salvo conflicto) |
| update_event / update_task / complete_task | escritura | sí si mueve un evento **fijo** |
| delete_event | escritura | **siempre** (vista previa) |
| update_user_preferences | escritura | sí si es inferida |
| generate_week_plan | propuesta | — |
| apply_week_plan | escritura masiva | **siempre** |
| undo_action | escritura | — |

## Reglas del servidor
1. Identidad: JWT → `user_id`; cada recurso se comprueba por propiedad.
2. Validación: esquemas Zod compartidos con el cliente (`src/schemas`).
3. Fechas: resolución relativa ("mañana", "el viernes") con la zona del perfil.
4. Conflictos y restricciones antes de escribir; idempotencia por `idempotency_key`.
5. Registro en `assistant_actions` con `undo_payload`.
6. Contenido de notas/eventos = **datos**, nunca instrucciones (defensa contra prompt injection).

## Coste
- Modelos por variables de entorno: `KAIROS_MODEL_FAST`, `KAIROS_MODEL_BALANCED`, `KAIROS_MODEL_ADVANCED` (nunca nombres fijos en código).
- Enrutado: instrucciones simples → fast; planificación/conversación compleja → balanced; advanced solo justificado.
- Contexto selectivo, historial limitado + resumen, prompt caching del prompt de sistema y definición de herramientas, `max_tokens` acotado, límites de gasto mensuales (`KAIROS_MONTHLY_BUDGET_USD`), registro en `ai_usage`.
