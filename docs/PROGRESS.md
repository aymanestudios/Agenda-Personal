# Progreso

## Fase 2 — Cierre y endurecimiento (04/12/2026)

### Verificado en real
| Prueba | Resultado |
| --- | --- |
| Edge Function `assistant` desplegada en Supabase (AgendaPersonal) | ✅ «Deployed Functions … assistant» |
| Clave de Anthropic como *secret* del servidor (nunca en el cliente ni en Git) | ✅ |
| Login con cuenta real + evento y tarea que sobreviven a recargar | ✅ (probado en Chrome) |
| Conversación real: «¿Qué me queda por hoy?» responde con el evento y la tarea | ✅ (Anthropic real, autorizado) |

### Seguridad del consumo (migración `20261206000000_ai_budget_hardening.sql`)
| Problema encontrado | Corrección |
| --- | --- |
| `ai_record_usage`, `ai_begin`, `ai_end` eran ejecutables por **cualquier usuario** vía `rpc()`: se podía falsear consumo o liberar el bloqueo | Eliminadas. Nuevas `ai_gate`, `ai_record_usage_svc`, `ai_end_svc` **solo para `service_role`** (EXECUTE retirado a `anon`/`authenticated`). |
| Límites comprobados en pasos separados (carrera entre peticiones simultáneas) | `ai_gate` atómica con `pg_advisory_xact_lock`: ritmo, límite diario, presupuesto del usuario, **presupuesto global mensual y diario**, una petición a la vez y **reserva del cupo**. |
| Sin límite global de la app | `KAIROS_GLOBAL_MONTHLY_BUDGET_USD` (10 $) y `KAIROS_GLOBAL_DAILY_BUDGET_USD` (2 $). Las reservas en curso cuentan. |
| El bucle del agente podía encadenar llamadas sin mirar el gasto | Tope por petición (`KAIROS_REQUEST_BUDGET_USD`, 0,05 $, recortado a lo que quede): antes de cada llamada se comprueba que la siguiente cabe. El consumo se anota **tras cada llamada**; si no se puede anotar, se detiene. |
| Un modelo sin tarifa contaba como gratis | Tarifa conservadora (por encima de Opus). |
| Acciones del asistente modificables tras proponerlas | Trigger: lo propuesto es inmutable y los estados solo avanzan (`proposed → applied/rejected/failed`, `applied → undone/failed`). |
| Límite individual sin tope | `ai_monthly_limit_usd ≤ 1000`. |
| Hueco libre empezaba a las 19:58 | La ventana «desde ahora» se redondea hacia arriba a 15 min (20:00). |

### Resultados
| Prueba | Dónde | Resultado |
| --- | --- | --- |
| 100 tests (5 nuevos de presupuesto del agente, 7 de redondeo) | Entorno de Claude, UTC/Madrid/NY/Tokio | ✅ 100/100 |
| 4 migraciones + `rls_isolation` + `ai_isolation` + **`ai_budget`** | PostgreSQL 16 local | ✅ 20/20 · 9/9 · 22/22 (y falla si se reabre un permiso) |
| Tipos de `shared/` y de la Edge Function | `tsc` estricto | ✅ |
| `e2e/assistant.spec.ts` (4 tests, red simulada: SSE, continuidad, confirmación, límites) | Tu equipo | ⏳ `npm run test:e2e` |
| `npm run check:all` | Tu equipo | ⏳ |
| Migración 4 en Supabase real + redespliegue + `ai_budget.sql` | Supabase real | ⏳ |

### Pendiente (no bloquea)
- Resumen automático de conversaciones largas (ahora: últimos 12 mensajes).
- Pruebas en dispositivos reales (iPhone/Android).
- Probar en real: modificar tarea por chat, conflicto con confirmación, deshacer (cubierto con tests simulados).

## Fase 2 — Kairos AI (04/12/2026)

### Bloques
| Bloque | Estado |
| --- | --- |
| 2A Infraestructura (Edge Function, proveedor, límites, contratos, seguridad) | ✅ código · ✅ BD en Supabase real · ⏳ despliegue de la función |
| 2B Herramientas (consultar, crear, modificar, borrar, confirmaciones, historial, deshacer) | ✅ con tests simulados |
| 2C Interfaz (pantalla, conversaciones, streaming, esfera, tarjetas, responsive) | ✅ código · ⏳ verificar en tu navegador |
| 2D Contexto y planificación inicial | ✅ continuidad, contexto temporal, huecos, propuestas · ⏳ resúmenes de conversación largos |
| 2E Calidad | ⏳ `npm run check` y E2E en tu equipo · ⏳ prueba real autorizada con Anthropic |

### Resultados verificados
| Prueba | Dónde | Resultado |
| --- | --- | --- |
| 88 tests (`shared/` + repositorio local), 32 nuevos del asistente con proveedor simulado | Entorno de Claude (Node + tsx) en UTC, Madrid, Nueva York y Tokio | ✅ 88/88 |
| Tipos de `shared/` y de la Edge Function | `tsc` 6 estricto (Deno y supabase-js con tipos mínimos) | ✅ |
| 3 migraciones + `rls_isolation.sql` + `ai_isolation.sql` | PostgreSQL 16 con `auth` emulado | ✅ 20/20 y 12/12 |
| Migración 3 + `ai_isolation.sql` | **Supabase real** (AgendaPersonal) | ✅ «IA OK · 12 comprobaciones superadas» |
| `tsc -b`, ESLint, build, Vitest, E2E (18 + 1 nueva) | Tu equipo | ⏳ pendiente |
| Edge Function desplegada y llamada real a Anthropic | Supabase + Anthropic | ⏳ pendiente de tu clave y autorización |
| Registro, login y sincronización con tu cuenta | Supabase real | ⏳ pendiente (lo pide el prompt antes de usar la IA con datos reales) |

### Qué cubren los tests simulados
Crear evento en la zona del usuario · «mejor a las once» modifica el mismo evento conservando la duración · varias
instrucciones · conflictos → confirmación → aceptar (y aceptar dos veces no duplica) · agenda cambiada → `stale` ·
borrar siempre confirma · mover fijo confirma · límite de 5 escrituras · caducidad · deshacer creación y modificación ·
reintento sin duplicar · tarea diaria sin duplicados y deshacer · huecos reales · plan de 3 h repartido en 2 días ·
falta de huecos · agenda con tarjeta · sin `user_id` en herramientas · argumentos inválidos · inyección en una tarea ·
bucles · cancelación · proveedor caído · streaming SSE · errores HTTP sin filtrar el cuerpo · caché · costes · contexto en Tokio/NY.

### Pendiente / limitaciones
- Resumen automático de conversaciones largas (ahora: últimos 12 mensajes).
- `propose_daily_plan` y reorganización avanzada → Fase 4.
- Editar una sola ocurrencia de una serie (se cambia la serie entera, con confirmación).
- La función recarga todas las tareas en cada consulta de tareas (suficiente para uso personal).

## Fase 1.5 — Estabilización y preparación para la IA (04/12/2026)

### Errores corregidos
| Error | Corrección | Prueba de regresión |
| --- | --- | --- |
| Completar y desmarcar una tarea recurrente duplicaba la repetición | Planificador puro e idempotente (`shared/tasks/recurringTasks.ts`) + `series_id` + UNIQUE (user_id, series_id, due_date) + bloqueo de toques repetidos. Al desmarcar solo se retira la repetición si sigue intacta. | 10 tests unitarios + test local + E2E «tarea recurrente» + SQL (comprobación 4) |
| El botón flotante tapaba contenido | Se oculta con diálogos abiertos, con teclado virtual (campo enfocado), al bajar con scroll en móvil y en el calendario móvil (botón «Nuevo» en la cabecera). Hueco inferior para el último elemento, safe areas. | E2E «botón flotante» |
| Zona horaria fija Europe/Madrid | Toda la lógica usa la zona IANA del perfil (`shared/time/zoned.ts`); BD con valor por defecto UTC y zona obligatoria por evento; días completos como fecha flotante. | 17 tests de zonas (DST, medianoche, «mañana a las diez», días completos en 4 zonas) ejecutados en 4 zonas de entorno + SQL (1, 2, 7, 8) |
| Subtareas sin transacción | RPC `save_task` (una transacción, RLS aplica); local en una sola escritura. | SQL (comprobación 6: fallo a mitad no modifica nada) + test local |
| Animación de «evento nuevo» fallaba en desarrollo | La causa era un efecto secundario dentro de `useMemo` (StrictMode lo ejecuta dos veces). Ahora se marca en el estado (`uiStore.markEventCreated`). StrictMode sigue activo. | Revisión de código (visual pendiente en navegador) |
| **Nuevo, encontrado al probar el SQL:** el trigger `assert_same_owner` rompía **todos** los INSERT en `tasks` | Ramas separadas en la migración 1.5. | SQL (comprobaciones 4–6, 18) |
| Avisos de lint `react-refresh` (3) | `useAuth` en `authContext.ts`; páginas auxiliares fuera de `router.tsx`. | `npm run lint` (pendiente en tu equipo) |

### Cambios de arquitectura
- Nuevo directorio **`shared/`** (tipos, constantes, Zod, tiempo, recurrencia, huecos, conflictos, recordatorios, tareas, resumen). Sin React/DOM/localStorage; imports relativos con `.ts` (Deno). Alias `@shared/*`.
- `Repository.listEvents(range)`, `ensureTaskOccurrence`, creaciones con id de cliente (idempotentes).
- Repositorio Supabase y supabase-js cargados bajo demanda.
- FullCalendar con la zona del perfil (`fcTime.ts`); repeticiones calculadas en `shared/` (fuera `@fullcalendar/rrule` y `rrule`). Fuera `date-fns`.
- Migración de datos locales v1→v2 automática con copia de seguridad (`kairos:backup:pre-v2`).

### Base de datos (`20261204000000_phase15_hardening.sql`)
Zona por defecto UTC · `events.timezone` obligatoria · check de día completo flotante · `tasks.series_id` + UNIQUE · `save_task` · índices de rango · `reminders.occurrence_start` · `rate_limits` + `check_rate_limit` · `audit_log` + triggers · `delete_my_account` · `profiles.ai_enabled/ai_monthly_limit_usd` · `ai_spend_this_month` · corrección de `assert_same_owner`.

### Seguridad
Rate limit persistente · borrado de cuenta seguro (solo `auth.uid()`, confirmación, 3/h) · auditoría sin contenido · `logError` sin datos personales · patrón de Edge Functions (`supabase/functions/_shared/http.ts`: POST, 16 KB, JWT, 429, errores genéricos) · validación Zod de perfil · sin service role en el cliente.

### Rendimiento
Eventos por rango (± 1 día) con `keepPreviousData` · secciones con `lazy()` · chunks de librerías · fuente local (sin Google Fonts) · menos dependencias (date-fns, rrule, @fullcalendar/rrule).

### UX y accesibilidad
Botón flotante discreto · botones de icono de 44 px · pestañas navegables con flechas (calendario y tareas) · tareas completadas sin saltos de posición · aviso de zona del dispositivo distinta a la del perfil · errores de conexión en español · esqueletos de carga por sección.

### Resultados de las pruebas
| Prueba | Dónde | Resultado |
| --- | --- | --- |
| 56 tests unitarios (`shared/` + repositorio local) | Entorno de Claude con Node + tsx (no Vitest), con TZ=New York, Tokio, UTC y Madrid | ✅ 56/56 en cada zona |
| Migraciones 1 + 1.5 | PostgreSQL 16 real con `auth` emulado (roles, `auth.users`, `auth.uid()`) | ✅ Se aplican sin errores |
| Aislamiento RLS con 2 usuarios (`rls_isolation.sql`) | Mismo PostgreSQL 16 | ✅ «RLS OK · 20 comprobaciones superadas» |
| `tsc -b` | Equipo del autor (04/12 18:29) | ✅ Sin errores |
| `eslint .` | Equipo del autor | ✅ 0 errores, 0 avisos (antes 3) |
| Vitest | Equipo del autor | ✅ 6 archivos, 56/56 |
| Build de producción | Equipo del autor | ✅ 1,95 s · PWA: 29 entradas precacheadas (1,34 MB) |
| E2E Playwright (escritorio + móvil emulado, 18 tests) | Tu equipo | ✅ Pasan (iOS/Android reales: ⏳ pendiente). Bug real hallado: el foco automático del diálogo robaba el foco al escribir rápido (arreglado en `Modal.tsx`) |
| Supabase real (registro, login, sincronización, RLS) | Proyecto Supabase | ⏳ **Pendiente de credenciales** |
| iPhone / Android físicos y PWA instalada | Dispositivos | ⏳ **Pendiente** |

### Estado de los criterios de la fase
| Criterio | Estado |
| --- | --- |
| Errores corregidos | ✅ (con tests) |
| Recurrentes sin duplicados | ✅ |
| Botón flotante | ✅ código · ⏳ verificar en móvil real |
| Zonas horarias | ✅ |
| Subtareas consistentes | ✅ |
| Lógica compartida | ✅ · ⏳ empaquetado en Deno se verifica en la Fase 2 |
| Supabase conectado y probado | ⏳ pendiente de credenciales (SQL verificado en PostgreSQL 16) |
| RLS verificado | ✅ en PostgreSQL 16 emulado · ⏳ repetir en Supabase real |
| Consultas de eventos optimizadas | ✅ |
| Tipos, lint, tests y build | ✅ `npm run check` en verde |
| Arquitectura lista para la IA | ✅ diseño y contratos en `docs/AI_TOOLS.md` |

### Peso del bundle (build real, gzip)
| Carga | Archivos | Tamaño |
| --- | --- | --- |
| Inicial (Modo local) | index 32,5 + vendor-react 101,4 + vendor-motion 45,0 + vendor-data 25,4 + CSS 11,5 | **≈ 216 KB** (antes 276 KB en un único archivo de 936 KB) |
| + modo Supabase | vendor-supabase 60,9 + repositorio 2,3 | +63 KB (en paralelo, cacheable) |
| Al abrir el calendario | vendor-calendar 78,5 + página 4,9 + CSS 1,0 | +84 KB |
| Otras secciones | 1,7–5,9 KB cada una | bajo demanda |
Sin avisos de chunks > 500 KB. Objetivo < 150 KB aún no alcanzado: los mayores candidatos son `LazyMotion` (−30 KB aprox.) y revisar vendor-react (react-dom + react-router).

### Para cerrar la fase (en tu equipo)
```bash
npm run test:e2e:install    # solo la primera vez
npm run test:e2e
```
Después, Supabase: pasos en el README (crear proyecto, 2 migraciones, `rls_isolation.sql`, `.env.local`).

### Riesgos conocidos
- `supabase functions deploy` podría no empaquetar imports fuera de `supabase/functions` (plan B documentado en AI_TOOLS).
- La emulación de `auth` no es idéntica a Supabase: repetir `rls_isolation.sql` allí.
- Horas ambiguas del cambio de otoño (02:00–03:00) se resuelven de forma estable a una de las dos.
- Los datos del Modo local siguen en el navegador hasta que se borren manualmente.

---

## Historial
- **26/11/2026** — Fase 1 entregada.
- **04/12/2026** — Auditoría previa a la Fase 2. `npm run check` en verde (3 avisos de lint, bundle inicial de 276 KB gzip).
- **04/12/2026** — Fase 1.5 implementada (este documento).
