# Supabase Edge Functions

## `assistant` (Fase 2)
Única puerta del cliente a la IA. Código del agente en `/shared/ai` (con tests); aquí solo se conecta con Supabase y Anthropic.

- `POST {type:'chat', requestId, conversationId?, message}` → `text/event-stream` (`meta`, `status`, `tool_done`, `text`, `card`, `error`, `done`).
- `POST {type:'decide', actionId, decision}` y `{type:'undo', actionId}` → JSON. No llaman al modelo.

Antes de llamar al proveedor: JWT válido · `profiles.ai_enabled` · rate limit (10/min) · límite diario · límite de gasto · clave configurada · una petición a la vez.

Despliegue: `npm run fn:deploy` (copia `/shared` a `_shared/core`, ignorado por git). Se despliega con `--no-verify-jwt`
porque la función verifica la sesión ella misma (`auth.getUser(jwt)`); así funciona también con las claves `sb_publishable_…`.

Secretos: `ANTHROPIC_API_KEY` (obligatorio). Opcionales: `KAIROS_MONTHLY_BUDGET_USD`, `KAIROS_DAILY_REQUESTS`,
`KAIROS_REQUESTS_PER_MINUTE`, `KAIROS_MODEL_FAST|BALANCED|ADVANCED`, `KAIROS_ALLOW_ADVANCED`, `KAIROS_ALLOWED_ORIGINS`.
