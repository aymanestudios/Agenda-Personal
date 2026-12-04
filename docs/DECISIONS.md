# Decisiones (ADR breves)

1. **FullCalendar 6 (núcleo MIT)** en vez de un calendario propio: vistas, arrastrar, redimensionar y hora actual ya resueltos. Se tematiza con CSS. Sin plugins premium. (Desde 1.5 las repeticiones las calcula `shared/`, no `@fullcalendar/rrule`.)
2. **Sin shadcn/ui por ahora**: el conjunto de primitivas necesario es pequeño; se implementan a medida (`components/ui`) para no añadir Radix + CLI. Revisable si crecen los componentes complejos (combobox, menús).
3. **Modo local** con la misma interfaz `Repository`: la app es usable sin credenciales y nunca simula estar sincronizada.
4. **Recurrencias por presets RRULE** (diario, laborables, semanal, mensual). Editar una ocurrencia suelta queda para más adelante.
5. **Eventos de día completo con fin exclusivo** (convención iCalendar/FullCalendar).
6. **Zod 3.25** por compatibilidad amplia; migrar a Zod 4 cuando el ecosistema lo exija.
7. **Vite 6 + vite-plugin-pwa 1.x**: combinación estable conocida. Actualizar a Vite 7 cuando se verifique compatibilidad.
8. **`registerType: 'prompt'`**: el usuario decide cuándo actualizar (evita recargas en mitad de una edición).
9. **Preferencias de dispositivo vs. de usuario**: tema/barra lateral en localStorage; horario/zona en BD.
10. **Resumen del día por plantillas locales** (0 tokens); la IA solo para análisis personalizados.

## Fase 1.5
11. **Zonas horarias con Intl, sin librerías** (`shared/time/zoned.ts`): funciona igual en navegador, Node y Deno, y evita añadir `@date-fns/tz`/luxon. Se elimina date-fns (el formateo usa `Intl.DateTimeFormat` con la zona del perfil).
12. **FullCalendar en «hora de reloj como UTC»** en lugar de añadir el plugin de luxon (+~70 KB): misma precisión para mostrar, sin dependencias.
13. **Días completos como fecha flotante** (00:00 UTC + check en BD): la fecha civil nunca cambia con la zona.
14. **Repeticiones calculadas en `shared/`** para que calendario, inicio, conflictos, huecos, recordatorios y la IA usen una única implementación.
15. **Tareas recurrentes idempotentes**: `series_id` + UNIQUE (user_id, series_id, due_date) en BD y planificador puro (`planOnComplete/planOnUncomplete`). Al desmarcar solo se retira la repetición si sigue intacta.
16. **RPC `save_task` SECURITY INVOKER**: atomicidad sin saltarse RLS.
17. **Rate limit en Postgres** (no en memoria): las Edge Functions son efímeras.
18. **Borrado de cuenta por RPC** (`auth.uid()`), sin Edge Function ni service role en el cliente.
19. **Repositorio Supabase y supabase-js cargados bajo demanda**: el Modo local no los descarga.
20. **E2E móviles con Chromium (Pixel 7)**: WebKit en Linux exige dependencias del sistema; Safari/iOS se prueba en un iPhone real.
