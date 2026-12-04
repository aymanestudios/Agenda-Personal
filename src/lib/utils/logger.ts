// Registro de errores sin datos personales: solo contexto, tipo y código.
// Nunca se registran títulos, notas, descripciones ni correos.

export function logError(context: string, err: unknown): void {
  const e = err as { name?: string; code?: string; cause?: { code?: string } };
  const safe = {
    context,
    name: e?.name ?? typeof err,
    code: e?.code ?? e?.cause?.code ?? null,
  };
  if (import.meta.env.DEV) console.warn('[kairos]', safe, err);
  else console.warn('[kairos]', safe);
}
