# Supabase Edge Functions

Vacío en la Fase 1 a propósito. En la Fase 2 aquí vivirá `assistant/`:

- Recibe el mensaje del usuario autenticado (JWT de Supabase).
- Elige el modelo según la complejidad (`KAIROS_MODEL_FAST` / `BALANCED` / `ADVANCED`).
- Ejecuta herramientas tipadas (ver `docs/AI_TOOLS.md`) contra la base de datos con validación Zod.
- Registra tokens y coste en `ai_usage` y las acciones en `assistant_actions`.
- La clave `ANTHROPIC_API_KEY` se guarda con `supabase secrets set`, nunca en el cliente.
