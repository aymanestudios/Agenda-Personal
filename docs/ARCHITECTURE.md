# Arquitectura

```
UI (React, features/*)
  │  hooks/useData.ts  ← TanStack Query (caché, optimismo, errores)
  ▼
data/Repository (interfaz única)
  ├─ localRepository     → localStorage ("Modo local")
  └─ supabaseRepository  → Supabase (RLS)            ← Fase 2: Edge Function "assistant"
                                                         usa los mismos servicios validados
lib/ (puro, testeado): time/{slots,recurrence,conflicts,agenda,dayPeriod,duration}, tasks/*, summary/*
```

## Decisiones clave
- **Repositorio como frontera**: la UI no conoce Supabase. Cambiar de backend o añadir modo offline = otra implementación.
- **Selección de repositorio en arranque** (`src/data/index.ts`) según `VITE_SUPABASE_*`.
- **Estado**: servidor → TanStack Query; UI global (diálogos, avisos) → Zustand `uiStore`; preferencias de dispositivo (tema, barra lateral) → Zustand persistido `settingsStore`; preferencias de usuario (horario, zona) → `profiles` en BD.
- **Diálogos globales** (`features/DialogHost.tsx`): crear/editar evento o tarea desde cualquier pantalla (botón flotante, inicio, calendario).
- **Fechas**: instantes en ISO UTC (`timestamptz`); fechas de entrega como `yyyy-MM-dd` local; recurrencias expandidas en hora local (seguras ante cambio de horario).
- **Recurrencia**: RRULE (RFC 5545) con presets (diario, laborables, semanal, mensual). FullCalendar la expande con `@fullcalendar/rrule`; Inicio usa `lib/time/recurrence.ts`.
- **Carga diferida**: FullCalendar solo se descarga al abrir Calendario.
- **PWA**: `vite-plugin-pwa` (registerType `prompt` + aviso "Actualizar"). Solo se precachea el shell; nunca respuestas de Supabase (datos privados).

## Seguridad
RLS en todas las tablas; triggers que impiden referenciar categorías/tareas de otro usuario; caché de consultas vaciada al cambiar de usuario; claves privadas solo en Edge Functions.

## Fase 2 (IA) — diseño previsto
Edge Function `assistant` → valida JWT → recupera contexto mínimo → elige modelo por nivel (env) → tool calling con herramientas Zod (`docs/AI_TOOLS.md`) → ejecuta contra servicios con validación de propiedad, conflictos e idempotencia → registra `assistant_actions` + `ai_usage` → responde. Acciones destructivas o masivas devuelven *propuesta* que el cliente confirma.
