# Decisiones (ADR breves)

1. **FullCalendar 6 (núcleo MIT)** en vez de un calendario propio: vistas día/3 días/semana/mes/agenda, arrastrar, redimensionar, hora actual y RRULE ya resueltos y probados. Se tematiza con CSS (`features/calendar/calendar.css`). Sin plugins premium.
2. **Sin shadcn/ui por ahora**: el conjunto de primitivas necesario es pequeño; se implementan a medida (`components/ui`) para no añadir Radix + CLI. Revisable si crecen los componentes complejos (combobox, menús).
3. **Modo local** con la misma interfaz `Repository`: la app es usable sin credenciales y nunca simula estar sincronizada.
4. **Recurrencias por presets RRULE** (diario, laborables, semanal, mensual). Editar una ocurrencia suelta queda para más adelante.
5. **Eventos de día completo con fin exclusivo** (convención iCalendar/FullCalendar).
6. **Zod 3.25** por compatibilidad amplia; migrar a Zod 4 cuando el ecosistema lo exija.
7. **Vite 6 + vite-plugin-pwa 1.x**: combinación estable conocida. Actualizar a Vite 7 cuando se verifique compatibilidad.
8. **`registerType: 'prompt'`**: el usuario decide cuándo actualizar (evita recargas en mitad de una edición).
9. **Preferencias de dispositivo vs. de usuario**: tema/barra lateral en localStorage; horario/zona en BD.
10. **Resumen del día por plantillas locales** (0 tokens); la IA solo para análisis personalizados.
