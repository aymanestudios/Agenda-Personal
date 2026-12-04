/** Une clases condicionales. Suficiente para este proyecto sin añadir dependencias. */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ');
}

export function uid(): string {
  return crypto.randomUUID();
}

/** Color con transparencia sobre la superficie actual (respeta modo claro/oscuro). */
export function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, var(--app-surface))`;
}
