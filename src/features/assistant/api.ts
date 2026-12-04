// Cliente de la Edge Function «assistant». Streaming SSE + cancelación con AbortController.
// La sesión (JWT) identifica al usuario en el servidor; aquí nunca hay claves privadas.
import { env } from '@/config/env';
import { getSupabase } from '@/data/supabaseClient';
import { safeCards, type Card } from '@shared/ai/cards';

export type StreamEvent =
  | { type: 'meta'; conversationId: string; requestId: string }
  | { type: 'status'; tool: string; label: string }
  | { type: 'tool_done'; tool: string; ok: boolean }
  | { type: 'text'; delta: string }
  | { type: 'card'; card: Card }
  | { type: 'error'; code: string; message: string; done: string[] }
  | { type: 'done'; text: string; stopped: string; invalidate: Array<'events' | 'tasks'>; costUsd: number; model: string | null };

export class AssistantError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const ENDPOINT = () => `${env.supabaseUrl}/functions/v1/assistant`;

async function authHeaders(): Promise<Record<string, string>> {
  const sb = await getSupabase();
  if (!sb) throw new AssistantError('local', 'El asistente necesita una cuenta de Kairos.');
  const { data } = await sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new AssistantError('unauthorized', 'Tu sesión ha caducado. Vuelve a iniciar sesión.');
  return { authorization: `Bearer ${token}`, apikey: env.supabaseAnonKey, 'content-type': 'application/json' };
}

async function failFrom(res: Response): Promise<never> {
  let code = 'http_' + res.status;
  let message = 'No se pudo contactar con el asistente.';
  try {
    const body = (await res.json()) as { error?: { code: string; message: string } };
    if (body.error) ({ code, message } = body.error);
  } catch {
    /* cuerpo no JSON */
  }
  if (res.status === 404 && code === 'http_404') message = 'El asistente aún no está desplegado en el servidor.';
  throw new AssistantError(code, message);
}

function networkError(e: unknown): never {
  if (e instanceof AssistantError) throw e;
  if ((e as Error)?.name === 'AbortError') throw new AssistantError('aborted', 'Cancelado');
  throw new AssistantError('network', navigator.onLine ? 'No se pudo contactar con el asistente.' : 'Estás sin conexión.');
}

/** Valida cada evento recibido; lo que no encaja se descarta (nunca se pinta sin validar). */
function toEvent(name: string, data: unknown): StreamEvent | null {
  const d = data as Record<string, unknown>;
  switch (name) {
    case 'card': {
      const [card] = safeCards([d.card]);
      return card ? { type: 'card', card } : null;
    }
    case 'text':
      return typeof d.delta === 'string' ? { type: 'text', delta: d.delta } : null;
    case 'meta':
    case 'status':
    case 'tool_done':
    case 'error':
    case 'done':
      return { ...(d as object), type: name } as StreamEvent;
    default:
      return null;
  }
}

export async function streamChat(
  args: { requestId: string; conversationId: string | null; message: string },
  onEvent: (e: StreamEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT(), { method: 'POST', headers: await authHeaders(), body: JSON.stringify({ type: 'chat', ...args }), signal });
  } catch (e) {
    networkError(e);
  }
  if (!res.ok) await failFrom(res);
  const reader = res.body?.getReader();
  if (!reader) throw new AssistantError('invalid_response', 'Respuesta vacía del asistente.');
  const decoder = new TextDecoder();
  let buffer = '';
  let finished = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const name = /^event: (.+)$/m.exec(block)?.[1];
        const data = /^data: (.+)$/m.exec(block)?.[1];
        if (!name || !data) continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(data);
        } catch {
          continue;
        }
        const ev = toEvent(name, parsed);
        if (ev) {
          if (ev.type === 'done') finished = true;
          onEvent(ev);
        }
      }
    }
  } catch (e) {
    networkError(e);
  }
  if (!finished && !signal.aborted) throw new AssistantError('incomplete', 'La respuesta se cortó. Lo hecho hasta ahora se ha guardado.');
}

export interface DecisionResponse {
  ok: boolean;
  status?: 'applied' | 'rejected' | 'undone';
  code?: string;
  message?: string;
  summary?: string;
  cards?: Card[];
  touched?: { events: boolean; tasks: boolean };
}

async function postJson(body: object): Promise<DecisionResponse> {
  let res: Response;
  try {
    res = await fetch(ENDPOINT(), { method: 'POST', headers: await authHeaders(), body: JSON.stringify(body) });
  } catch (e) {
    networkError(e);
  }
  if (!res.ok) await failFrom(res);
  const data = (await res.json()) as DecisionResponse;
  return { ...data, cards: safeCards(data.cards ?? []) };
}

export const decide = (actionId: string, decision: 'accept' | 'reject') => postJson({ type: 'decide', actionId, decision });
export const undo = (actionId: string) => postJson({ type: 'undo', actionId });
