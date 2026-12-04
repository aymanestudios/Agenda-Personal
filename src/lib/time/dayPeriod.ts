export type DayPeriod = 'morning' | 'afternoon' | 'night';

/** Mañana 6–13 h, tarde 13–21 h, noche el resto (horario habitual en España). */
export function getDayPeriod(date: Date): DayPeriod {
  const h = date.getHours();
  if (h >= 6 && h < 13) return 'morning';
  if (h >= 13 && h < 21) return 'afternoon';
  return 'night';
}

export function greetingFor(period: DayPeriod, name?: string): string {
  const base = period === 'morning' ? 'Buenos días' : period === 'afternoon' ? 'Buenas tardes' : 'Buenas noches';
  const clean = name?.trim();
  return clean ? `${base}, ${clean}` : base;
}
