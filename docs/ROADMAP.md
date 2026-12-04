# Roadmap

- [x] **Fase 1 — Fundamentos y MVP visual**: stack, sistema de diseño, temas, navegación, inicio, calendario, tareas, Supabase + RLS, auth, PWA inicial.
- [ ] **Fase 2 — IA**: Edge Function `assistant`, chat por texto, tool calling, consultas de agenda, crear/modificar con confirmaciones, historial de acciones + deshacer, panel de consumo.
- [ ] **Fase 3 — Voz**: abstracción STT/TTS (Web Speech + proveedores externos), esfera animada con estados (reposo, escuchando, procesando, ejecutando, respondiendo, error), pulsar para hablar, transcripción editable, Safari/iOS/PWA.
- [ ] **Fase 4 — Automatización**: planificador semanal determinista + IA, preferencias/memoria, reorganización, informe matutino, cierre del día, recordatorios Web Push con programación en servidor.
- [ ] **Fase 5 — Complementos**: notas, modo concentración, estadísticas, personalización de módulos de inicio, integraciones prioritarias (ICS).
- [ ] **Fase 6 — Calidad y lanzamiento**: auditoría de seguridad, rendimiento, E2E, accesibilidad, pruebas iOS/Android/PWA, multiusuario, beta privada.

## Pendientes menores detectados en Fase 1
- Editar una sola ocurrencia de una serie (usar `event_recurrences`).
- Onboarding (nombre, horarios…), hoy se configura en Ajustes.
- Gestión de categorías (crear/renombrar/colores) desde Ajustes.
- Cola offline para escrituras en modo Supabase.
- Tipos generados de Supabase.
