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

1. Crea un proyecto en https://supabase.com.
2. **SQL Editor** → pega y ejecuta `supabase/migrations/20261126000000_initial_schema.sql`
   (o con la CLI: `supabase link` + `supabase db push`).
3. **Project Settings → API** → copia `Project URL` y `anon public key`.
4. Copia `.env.example` como `.env.local` y rellena:
   ```
   VITE_SUPABASE_URL=https://xxxx.supabase.co
   VITE_SUPABASE_ANON_KEY=eyJ...
   ```
5. **Authentication → URL Configuration**: añade `http://localhost:5173` y tu dominio de producción en *Redirect URLs*.
6. Reinicia `npm run dev`. Ahora verás la pantalla de acceso.

> La anon key es pública por diseño: la seguridad la garantizan las políticas RLS de la migración.
> Los datos del modo local **no** se migran automáticamente; puedes exportarlos en Ajustes.

## Scripts

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Comprobación de tipos + build de producción (con service worker) |
| `npm run preview` | Sirve el build (para probar la PWA) |
| `npm run typecheck` | TypeScript estricto |
| `npm run lint` | ESLint |
| `npm test` | Tests unitarios (Vitest) |
| `npm run test:e2e` | Tests E2E (Playwright; la primera vez: `npx playwright install`) |
| `npm run check` | Todo lo anterior seguido |

## Despliegue (Render, sitio estático)

- Build command: `npm ci && npm run build`
- Publish directory: `dist`
- Redirects/Rewrites: `/*` → `/index.html` (Rewrite), para que funcionen las rutas.
- Variables de entorno: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`.

## Documentación

`CLAUDE.md` (reglas rápidas) · `docs/PRODUCT.md` · `docs/ARCHITECTURE.md` · `docs/DESIGN_SYSTEM.md` · `docs/DATABASE.md` · `docs/AI_TOOLS.md` · `docs/ROADMAP.md` · `docs/DECISIONS.md` · `docs/PROGRESS.md`
