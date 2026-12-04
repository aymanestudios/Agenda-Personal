# Kairos

**Tu tiempo, tu vida, a tu manera.** Agenda personal, calendario inteligente, gestor de tareas y asistente con IA por texto (la voz llega en la Fase 3). PWA instalable en iOS, Android y escritorio.

## Empezar

Requisitos: Node 20.19+ (recomendado 22).

```bash
npm install
npm run dev
```

Abre http://localhost:5173. Sin configurar nada, Kairos arranca en **Modo local**: los datos se guardan en tu navegador (aparece un aviso en la barra lateral y en Ajustes).

## Conectar Supabase (sincronización y cuentas)

1. Crea un proyecto en https://supabase.com (p. ej. `kairos-dev`, región Europa). Guarda la contraseña de la base de datos.
2. **SQL Editor → New query**: pega y ejecuta, en este orden:
   1. `supabase/migrations/20261126000000_initial_schema.sql`
   2. `supabase/migrations/20261204000000_phase15_hardening.sql`
3. **Verifica la seguridad**: pega y ejecuta `supabase/tests/rls_isolation.sql`. Debe salir
   `RLS OK · 20 comprobaciones superadas`. (Crea dos usuarios de prueba y lo deshace todo al terminar.)
4. **Project Settings → API**: copia `Project URL` y la clave `anon public`.
5. Crea `.env.local` (a partir de `.env.example`):
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
6. **Authentication → URL Configuration**: añade `http://localhost:5173` (y tu dominio de producción) en *Site URL / Redirect URLs*.
   **Authentication → Providers → Email**: contraseña mínima de 8 caracteres.
7. Reinicia `npm run dev`: aparecerá la pantalla de acceso. Crea tu cuenta.
8. Si tenías datos en Modo local: **Ajustes → Datos de este navegador → Revisar e importar** (vista previa, sin duplicados, sin borrar lo local).

> La anon key es pública por diseño: la seguridad la imponen las políticas RLS. **Nunca** pongas la `service_role` key en `.env.local` ni en el repositorio.
> Para volver al Modo local basta con vaciar las dos variables.

## Activar Kairos AI (Fase 2)

El asistente vive en una Edge Function de Supabase (`supabase/functions/assistant`). La clave de Anthropic **solo** está ahí.

1. **SQL Editor**: ejecuta `supabase/migrations/20261205000000_phase2_ai.sql` y después `supabase/tests/ai_isolation.sql`
   (debe salir `IA OK · 12 comprobaciones superadas`).
2. **Clave de Anthropic**: https://console.anthropic.com → *API keys* → *Create key*. En *Billing* añade saldo y pon un
   **límite de gasto** (recomendado 5 $/mes). Los créditos de Claude Code son otra cosa: no sirven aquí.
3. **Desplegar** (una vez, desde la carpeta del proyecto):
   ```bash
   npx supabase login
   npx supabase link --project-ref TU_REF          # el id que sale en la URL del proyecto
   npx supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
   npm run fn:deploy
   ```
   Opcional: `KAIROS_GLOBAL_MONTHLY_BUDGET_USD` (10, toda la app), `KAIROS_GLOBAL_DAILY_BUDGET_USD` (2), `KAIROS_REQUEST_BUDGET_USD` (0,05 por petición), `KAIROS_MONTHLY_BUDGET_USD` (5 por usuario), `KAIROS_DAILY_REQUESTS` (150), `KAIROS_REQUESTS_PER_MINUTE` (10),
   `KAIROS_MODEL_FAST/BALANCED/ADVANCED`, `KAIROS_ALLOWED_ORIGINS` (tu dominio de producción, separado por comas).
4. En la app: **Ajustes → Kairos AI → Activar** y, si quieres, fija tu límite mensual.

Sin la clave o sin desplegar, la agenda funciona igual y el asistente muestra un aviso claro.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Comprobación de tipos + build de producción (con service worker) |
| `npm run preview` | Sirve el build (para probar la PWA) |
| `npm run typecheck` | TypeScript estricto |
| `npm run lint` | ESLint |
| `npm test` | Tests unitarios (Vitest) |
| `npm run test:e2e` | Tests E2E (Playwright; la primera vez: `npm run test:e2e:install`) |
| `npm run check` | Tipos + lint + tests + build |
| `npm run check:all` | `check` + E2E |
| `npm run fn:deploy` | Copia `/shared` a la Edge Function y la despliega |

## Despliegue (Render, sitio estático)

- Build command: `npm ci && npm run build`
- Publish directory: `dist`
- Redirects/Rewrites: `/*` → `/index.html` (Rewrite), para que funcionen las rutas.
- Variables de entorno: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Documentación

`CLAUDE.md` (reglas rápidas) · `docs/PRODUCT.md` · `docs/ARCHITECTURE.md` · `docs/DESIGN_SYSTEM.md` · `docs/DATABASE.md` · `docs/AI_TOOLS.md` · `docs/ROADMAP.md` · `docs/DECISIONS.md` · `docs/PROGRESS.md`
