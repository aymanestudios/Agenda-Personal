/** 90 → "1 h 30 min", 45 → "45 min", 120 → "2 h". */
export function formatMinutes(total: number): string {
  const m = Math.max(0, Math.round(total));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  if (r === 0) return `${h} h`;
  return `${h} h ${r} min`;
}

/** Cuenta atrás legible: "en 25 min", "en 2 h 10 min", "en 3 días", "ahora". */
export function formatCountdown(ms: number): string {
  if (ms <= 0) return 'ahora';
  const minutes = Math.ceil(ms / 60000);
  if (minutes < 60) return `en ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    const rest = minutes % 60;
    return rest ? `en ${hours} h ${rest} min` : `en ${hours} h`;
  }
  const days = Math.round(hours / 24);
  return days === 1 ? 'mañana' : `en ${days} días`;
}
