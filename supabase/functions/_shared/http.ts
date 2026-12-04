// Utilidades comunes para las Edge Functions de Kairos (Fase 2+).
// Solo APIs web estándar (Request/Response/fetch): funcionan en Deno.
// AÚN NO SE DESPLIEGA NINGUNA FUNCIÓN: esto fija el patrón de seguridad que usarán.
//
// Patrón de cada endpoint:
//   1. Solo POST + tamaño máximo del cuerpo.
//   2. JWT del usuario obligatorio → cliente de Supabase "como el usuario" (RLS aplica).
//   3. Rate limit persistente en Postgres (check_rate_limit), no en memoria.
//   4. Validación del cuerpo con los esquemas Zod compartidos (/shared/schemas.ts).
//   5. Errores sin datos privados.

export interface HttpErrorBody {
  error: { code: string; message: string };
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function json(body: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function errorResponse(err: unknown): Response {
  if (err instanceof HttpError) return json({ error: { code: err.code, message: err.message } } satisfies HttpErrorBody, err.status);
  // Nunca devolvemos el mensaje interno: puede contener datos del usuario.
  console.error('[kairos-fn]', { name: (err as Error)?.name ?? 'Error' });
  return json({ error: { code: 'internal', message: 'Error interno' } } satisfies HttpErrorBody, 500);
}

/** Lee el cuerpo JSON respetando un límite de bytes (por defecto 16 KB). */
export async function readJsonBody(req: Request, maxBytes = 16 * 1024): Promise<unknown> {
  if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed', 'Solo se admite POST');
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (declared > maxBytes) throw new HttpError(413, 'payload_too_large', 'Petición demasiado grande');
  const reader = req.body?.getReader();
  if (!reader) throw new HttpError(400, 'empty_body', 'Cuerpo vacío');
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) throw new HttpError(413, 'payload_too_large', 'Petición demasiado grande');
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, 'invalid_json', 'JSON no válido');
  }
}

export function bearerToken(req: Request): string {
  const auth = req.headers.get('authorization') ?? '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) throw new HttpError(401, 'unauthorized', 'Falta la sesión');
  return token;
}

/** Cliente mínimo de las RPC de Postgres con el JWT del usuario (RLS y auth.uid() aplican). */
export function userRpc(supabaseUrl: string, anonKey: string, jwt: string) {
  return async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
    const res = await fetch(`${supabaseUrl}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: anonKey, authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
      body: JSON.stringify(args),
    });
    if (res.status === 401 || res.status === 403) throw new HttpError(401, 'unauthorized', 'Sesión no válida');
    if (!res.ok) throw new HttpError(502, 'upstream', 'No se pudo completar la operación');
    return (await res.json()) as T;
  };
}

/** Rate limit persistente por usuario (tabla rate_limits). Lanza 429 si se supera. */
export async function enforceRateLimit(
  rpc: ReturnType<typeof userRpc>,
  bucket: string,
  limit: number,
  windowSeconds: number,
): Promise<void> {
  const allowed = await rpc<boolean>('check_rate_limit', { p_bucket: bucket, p_limit: limit, p_window_seconds: windowSeconds });
  if (!allowed) throw new HttpError(429, 'rate_limited', 'Demasiadas peticiones. Espera un momento.');
}
