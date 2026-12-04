# Sistema de diseño

Tokens en `src/styles/index.css`. Cálido, colorido y tranquilo; nada de panel administrativo.

## Color
| Token | Claro | Oscuro | Uso |
| --- | --- | --- | --- |
| `bg` | #F7F6FC | #1B1D30 | Fondo |
| `surface` | #FFFFFF | #282B40 | Tarjetas |
| `surface-2` | #F1EEFA | #31354E | Hover, zonas secundarias |
| `fg` | #242538 | #F4F3FA | Texto |
| `muted` | #646782 | #A9ABC6 | Texto secundario |
| `line` | #E7E3F4 | #393D58 | Bordes |
| `accent` | #6553C7 | #B3A9F5 | Texto de acento (contraste AA) |

Escalas: `lavender-50…900` (principal #8174E8, intensa #6553C7), `mint-100/300/500/700`, `peach-100/500/700`, `sun-100/500`, `coral-100/500/700`.

**Accesibilidad**: #8174E8 sobre blanco no llega a AA para texto pequeño → para texto usar `text-accent`/`lavender-600+`. Botón primario: degradado 500→600 con texto blanco en negrita.

## Tipografía
Plus Jakarta Sans (400–800). Títulos `font-extrabold tracking-tight`; etiquetas `text-xs font-semibold uppercase tracking-wide text-muted`.

## Forma y profundidad
Tarjetas `card` (radio 1.25rem, borde `line`, sombra `shadow-soft`). Botones `rounded-2xl`. Glassmorphism solo en navegación (`backdrop-blur-xl`).

## Movimiento (`motion/react`)
- Curva base `[0.22, 1, 0.36, 1]`; muelles para interacciones (stiffness 400–500).
- Transición de página ≤ 250 ms; nunca bloquear acciones frecuentes.
- Aparición escalonada (`Stagger`), indicadores `layoutId` en navegación, check con trazo animado, contadores animados, celebración al cerrar el día, pulso en "hora actual".
- `MotionConfig reducedMotion="user"` + reglas CSS para `prefers-reduced-motion`.

## Ambiente por hora
`.ambient-morning` (melocotón/amarillo), `.ambient-afternoon` (lavanda/menta), `.ambient-night` (índigo profundo) + ilustración SVG sutil. No cambia el tema claro/oscuro.

## Componentes
`Button` (primary, secondary, ghost, soft, danger · sm/md/lg/icon), `Field`/`Input`/`Select`/`Textarea`/`Switch`, `Modal` (hoja inferior en móvil), `Card`, `CardTitle`, `Chip`, `Skeleton`, `EmptyState`, `ErrorState`, `ProgressRing`, `AnimatedNumber`, `TaskCheck`.

## Categorías por defecto
Estudios #8174E8 · Trabajo #52C5AB · Personal #F4B878 · Deporte #EC7D8D · Ocio #F6D779.
