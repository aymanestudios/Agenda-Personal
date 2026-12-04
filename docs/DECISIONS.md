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

## Fase 2
21. **Proveedor de IA con `fetch` + SSE, sin SDK**: menos dependencias, funciona igual en Deno y en Node, y se prueba con `fetch` simulado. La interfaz `AiProvider` (`shared/ai/provider.ts`) permite cambiar de proveedor sin tocar herramientas ni UI.
22. **El agente vive en `shared/ai`** (puro, con tests) y la Edge Function solo lo conecta con Supabase y Anthropic. `scripts/sync-shared.mjs` copia `/shared` a la función antes de desplegar.
23. **La función actúa como el usuario** (JWT + anon key): RLS en cada consulta de datos personales. *(Revisado en ADR 29: el consumo y la reserva usan service_role, solo en tres funciones.)*
24. **Confirmaciones decididas por el servidor**, no por el modelo: borrar, series, eventos fijos antiguos, conflictos, planes y más de 5 escrituras por petición. Se confirman con el `actionId` sin llamar al modelo (coste 0) y se recalculan los conflictos al aceptar.
25. **Ids deterministas por petición** (`uuidFromKey`): reintentar no duplica.
26. **Haiku 5.5 por defecto**, Sonnet 5.5 solo para planificar o peticiones largas; Opus desactivado salvo `KAIROS_ALLOW_ADVANCED`. Prompt de sistema + herramientas en caché.
27. **La IA no calcula huecos ni fechas**: el servidor le da una tira de 15 días y herramientas deterministas (`planBlocks`, `freeSlotsForDay`).
28. **Tarjetas como datos validados (Zod)**, nunca HTML generado por el modelo.
29. **Consumo y límites solo desde el servidor** (`ai_gate`, `ai_record_usage_svc`, `ai_end_svc`, EXECUTE solo para `service_role`). Con un presupuesto global compartido, dejar que el cliente registre o libere consumo permitiría falsearlo. El cliente de service_role no toca ninguna tabla de datos personales.
30. **Puerta atómica con reserva**: un `pg_advisory_xact_lock` global serializa la comprobación de límites y reserva el cupo de cada petición; así N peticiones simultáneas no pueden superar el presupuesto global. Las reservas caducan a los 150 s si la función muere.
31. **Tope por petición dentro del bucle del agente**: se estima la siguiente llamada (×1,3 la anterior) y no se hace si no cabe. Coste conservador para modelos sin tarifa.
32. **Historial de acciones inmutable** (trigger): una propuesta confirmada es exactamente la que vio el usuario.
