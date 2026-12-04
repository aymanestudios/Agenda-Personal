# Progreso

## Estado actual: Fase 1 entregada · auditoría previa a la Fase 2 (04/12/2026)

> Auditoría hecha sobre la copia real de `~/TrabajosClase/AgendaPersonal`: el código es idéntico al de la entrega de la Fase 1 (sin cambios locales), `npm install` se completó (hay `package-lock.json` y `node_modules`), no existe `.env.local` (la app corre en **Modo local**) y no existe `dist/` (todavía no se ha hecho ningún build).

---

### 1. Funcionalidades operativas (Fase 1)
| Área | Estado |
| --- | --- |
| Navegación | Barra lateral contraíble (escritorio), barra inferior + «Más» (móvil), transiciones de página, botón flotante de crear, enlace «saltar al contenido». |
| Temas | Claro / oscuro / sistema, sin parpadeo al cargar y con transición suave. |
| Inicio | Saludo y ambiente según la hora, fecha, semana compacta, compromiso actual/siguiente con cuenta atrás, tareas de hoy y atrasadas, agenda del día, planificado/libre/hechas, cuenta atrás de importantes, resumen local con lectura por voz y acciones rápidas. |
| Calendario | Día, 3 días, semana, mes y agenda; rejilla de 15/30 min; eventos de día completo, de varios días y recurrentes (presets); arrastrar y redimensionar; crear, editar, duplicar y eliminar; categorías y colores; búsqueda, filtros, ir a fecha, hora actual animada, conflictos y huecos libres. |
| Tareas | Captura rápida con atajos, 6 vistas, búsqueda, filtro, subtareas, etiquetas, duración, estados, recurrencia y reservar bloque en el calendario. |
| Ajustes | Tema, perfil y horario, zona horaria, intervalo, exportar JSON, borrar datos locales, instalar la PWA. |
| Datos | Repositorio local (funciona) y repositorio Supabase (**escrito, sin probar contra una BD real**). |
| PWA | Manifest, iconos, service worker con aviso «Actualizar» (solo en `build`/`preview`). |

### 2. Pendiente o parcial
- **Parcial**: recordatorios (se guardan, pero no se notifica: Fase 4); recurrencia (sin editar una sola ocurrencia ni excepciones); zona horaria del perfil (se guarda, pero la app usa la del dispositivo); la animación de «evento nuevo» falla en desarrollo por StrictMode; offline solo en modo local.
- **No implementado (Fase 1)**: onboarding, gestión de categorías, personalizar los módulos de Inicio, borrar la cuenta (modo Supabase), deshacer borrados manuales.
- **Fases 2–6**: IA, voz, planificador, push, notas, concentración y estadísticas (solo hay páginas «Fase N»).

### 3. Arquitectura y versiones instaladas (según package-lock)
React 19.3.1 · Vite 6.4.6 · TypeScript 5.8.3 · Tailwind 4.3.5 · motion 12.43 · react-router 7.18 · TanStack Query 5.108 · Zustand 5.1 · supabase-js 2.120 · FullCalendar 6.1.22 + rrule 2.8.1 · date-fns 4.4 · Zod 3.25.76 · vite-plugin-pwa 1.3 · Vitest 3.2.7 · Playwright 1.65 · ESLint 9.39.
Capas: UI → `hooks/useData` (TanStack Query) → `Repository` (local | Supabase); lógica pura en `src/lib`.
Avisos de npm: `eslint@9` aparece como «sin soporte» (ya existe ESLint 10) y `glob` está obsoleto como dependencia transitiva de workbox. Ninguno bloquea nada.

### 4. Supabase y base de datos
- **No conectado**: no hay `.env.local`, la migración no se ha aplicado y el registro y el login no se han probado.
- La migración `20261126000000_initial_schema.sql` crea 17 tablas, RLS en todas, triggers de propietario, `updated_at` y el alta de usuario (perfil + 5 categorías).
- Riesgos detectados (sin ejecutar):
  - `events.timezone` siempre queda en «Europe/Madrid», porque el cliente no lo envía.
  - Las subtareas se reemplazan con borrar + insertar fuera de una transacción: si falla a medias, se pueden perder subtareas.
  - El `CHECK is_valid_timezone()` consulta `pg_timezone_names` en cada escritura (es lento).
  - Los tipos de las filas están escritos a mano (falta `supabase gen types`).
  - Se cargan **todos** los eventos del usuario, sin filtrar por rango.

### 5. Diseño, animaciones y UX
- Hecho: tokens claro/oscuro, ambiente por hora, check animado, contadores, anillo de progreso, celebración, indicadores de navegación con `layoutId`, aparición escalonada, hoja inferior en móvil, `reducedMotion="user"`.
- Mejorable:
  - El botón flotante tapa el final de las listas y la esquina del calendario en móvil.
  - Las pestañas no se pueden recorrer con las flechas del teclado.
  - Al completar una tarea en «Hoy», se recoloca al final de la lista durante 1 s.
  - Las fuentes de Google se cargan bloqueando el renderizado.

### 6. Errores conocidos
1. **Tarea recurrente**: si la completas y luego la desmarcas, la repetición siguiente ya creada no se borra y queda duplicada.
2. **Calendario**: el «evento nuevo» se detecta con un efecto secundario dentro de `useMemo`, y por eso falla en desarrollo (StrictMode).
3. **Etiqueta**: pulsar Guardar con una etiqueta escrita a medias depende de que se dispare antes el `onBlur`.
4. **Lógica de fechas**: usa la zona del dispositivo. En el servidor (Deno, UTC) daría horas incorrectas (ver punto 9).
5. **Modo local**: no hay forma de migrar sus datos a Supabase (solo exportar a JSON).

### 7. Resultados reales de pruebas, lint y build
| Comprobación | Resultado |
| --- | --- |
| Tests unitarios (`src/lib`, 22) | ✅ Pasan, ejecutados con Node + tsx (no con Vitest) en el entorno de Claude. |
| Typecheck | ⚠️ Solo parcial: código propio sin errores usando tipos simulados de las librerías. **Falta `npm run typecheck` real.** |
| Lint | ❌ No ejecutado. |
| Build | ❌ No ejecutado (no hay `dist/`). |
| E2E (Playwright) | ❌ No ejecutado (además hay que hacer `npx playwright install`). |
| Supabase | ❌ Sin probar. |

Comando pendiente en el ordenador: `npm run check` (y `npm run test:e2e`).

### 8. Seguridad y rendimiento
- ✅ RLS en todas las tablas; `user_id` por defecto `auth.uid()`; triggers contra referencias a recursos de otros usuarios; la caché se vacía al cambiar de usuario; la PWA no cachea datos de Supabase; `.env*` está en `.gitignore`.
- ⚠️ No hay rate limiting (necesario en la Fase 2); la contraseña mínima de 8 solo se valida en el cliente (configurarla también en Supabase Auth); no hay borrado de cuenta; las fuentes de Google exponen la IP a Google (RGPD: mejor alojarlas en el proyecto); el script inline de `index.html` exigirá un hash si se añade CSP.
- ⚠️ Rendimiento: supabase-js (~50 KB gz) se carga también en modo local; `motion` sin `LazyMotion`; todos los eventos se cargan en memoria y la recurrencia se expande en el cliente; FullCalendar ya se carga de forma diferida ✅.

### 9. Preparación para la Fase 2
**Bloqueantes**
1. Que `npm run check` pase en el ordenador.
2. Crear el proyecto de Supabase, aplicar la migración y probar el registro, el login y el CRUD real (el asistente necesita un servidor).
3. **Fechas con zona horaria explícita**: hacer que `src/lib/time` reciba la zona IANA del perfil (p. ej. con `@date-fns/tz`) para poder reutilizarlo en la Edge Function, que corre en UTC.
4. **Código compartido cliente/servidor**: mover la lógica pura y los esquemas Zod a una carpeta usable desde Deno (`supabase/functions/_shared` o `shared/`) con imports relativos.

**Necesario pero no bloqueante**: Supabase CLI, clave de Anthropic en `supabase secrets`, definir los modelos por variable de entorno y fijar un límite de gasto.

### 10. Mejoras recomendadas (por prioridad)
1. Arreglar los errores 1 y 2 y la superposición del botón flotante.
2. Subtareas por RPC transaccional; enviar `timezone` en los eventos; quitar el `CHECK` lento (validar la zona en la app o con un trigger).
3. `supabase gen types` y tipar el cliente.
4. Cargar eventos por rango (ventana visible ± margen).
5. Alojar Plus Jakarta Sans en el proyecto (`@fontsource`).
6. Importar supabase-js solo en modo Supabase; usar `LazyMotion`.
7. Onboarding mínimo y gestión de categorías.
8. Actualizar a ESLint 10 cuando los plugins lo soporten.

---

## Historial
- **26/11/2026** — Fase 1 entregada (ver CLAUDE.md para la estructura).
- **04/12/2026** — Auditoría previa a la Fase 2 (este documento). Sin cambios en el código.
