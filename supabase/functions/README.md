# Supabase Edge Functions

Todavía no se despliega ninguna función. `_shared/http.ts` fija el patrón de seguridad que usarán
(POST con tamaño máximo, JWT obligatorio, rate limit persistente en Postgres, errores sin datos privados).

Fase 2: `assistant/` (ver `docs/AI_TOOLS.md`). La clave del proveedor de IA se guarda con
`supabase secrets set`, nunca en el cliente ni en el repositorio.
