# Kairos

**Tu tiempo, tu vida, a tu manera.** Agenda personal, calendario inteligente, gestor de tareas y (próximamente) asistente con IA por voz y texto. PWA instalable en iOS, Android y escritorio.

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

## Despliegue (Render, sitio estático)

- Build command: `npm ci && npm run build`
- Publish directory: `dist`
- Redirects/Rewrites: `/*` → `/index.html` (Rewrite), para que funcionen las rutas.
- Variables de entorno: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Documentación

`CLAUDE.md` (reglas rápidas) · `docs/PRODUCT.md` · `docs/ARCHITECTURE.md` · `docs/DESIGN_SYSTEM.md` · `docs/DATABASE.md` · `docs/AI_TOOLS.md` · `docs/ROADMAP.md` · `docs/DECISIONS.md` · `docs/PROGRESS.md`
