// Proveedor Anthropic (Messages API) con fetch + SSE. Sin SDK: solo APIs web estándar,
// funciona igual en Deno (Edge Functions) y en Node (pruebas con fetch simulado).
// Documentación: https://platform.claude.com/docs/en/api/messages
import {
  ProviderError,
  type AiProvider,
  type CompletionHooks,
  type CompletionRequest,
  type CompletionResult,
  type ContentBlock,
  type Usage,
} from './provider.ts';

const API_URL = 'https://api.anthropic.com/v1/messages';
const API_VERSION = '2023-06-01';

type Fetch = typeof fetch;

export function createAnthropicProvider(apiKey: string, fetchImpl: Fetch = fetch): AiProvider {
  if (!apiKey) throw new ProviderError('auth', 'Falta la clave del proveedor de IA');
  return {
    name: 'anthropic',
    async complete(req, hooks = {}) {
      let res: Response;
      try {
        res = await fetchImpl(API_URL, {
          method: 'POST',
          signal: hooks.signal,
          headers: {
            'x-api-key': apiKey,
            'anthropic-version': API_VERSION,
            'content-type': 'application/json',
          },
          body: JSON.stringify(toAnthropicBody(req)),
        });
      } catch (err) {
        if (hooks.signal?.aborted) throw new ProviderError('aborted', 'Petición cancelada');
        throw new ProviderError('network', 'No se pudo contactar con el proveedor de IA');
      }
      if (!res.ok) throw await httpError(res);
      if (!res.body) throw new ProviderError('invalid_response', 'Respuesta vacía del proveedor');
      return parseStream(res.body, hooks);
    },
  };
}

/** Traduce la petición neutral al formato de Anthropic (con prompt caching en herramientas y sistema). */
export function toAnthropicBody(req: CompletionRequest) {
  const tools = req.tools.map((t, i) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
    ...(i === req.tools.length - 1 ? { cache_control: { type: 'ephemeral' } } : {}),
  }));
  const system = [
    { type: 'text', text: req.system.stable, cache_control: { type: 'ephemeral' } },
    ...(req.system.dynamic ? [{ type: 'text', text: req.system.dynamic }] : []),
  ];
  const messages = req.messages.map((m) => ({
    role: m.role,
    content: m.content.map((b) => {
      if (b.type === 'text') return { type: 'text', text: b.text };
      if (b.type === 'tool_use') return { type: 'tool_use', id: b.id, name: b.name, input: b.input };
      return { type: 'tool_result', tool_use_id: b.toolUseId, content: b.content, ...(b.isError ? { is_error: true } : {}) };
    }),
  }));
  return { model: req.model, max_tokens: req.maxTokens, stream: true, system, tools, messages };
}

async function httpError(res: Response): Promise<ProviderError> {
  // No se propaga el cuerpo: podría incluir fragmentos del prompt.
  const status = res.status;
  if (status === 401 || status === 403) return new ProviderError('auth', 'Clave del proveedor de IA no válida', status);
  if (status === 429) return new ProviderError('rate_limited', 'El proveedor de IA está limitando las peticiones', status);
  if (status === 529 || status >= 500) return new ProviderError('overloaded', 'El proveedor de IA no está disponible', status);
  return new ProviderError('bad_request', 'El proveedor de IA rechazó la petición', status);
}

// Eventos SSE del proveedor: forma dinámica, se lee con acceso defensivo.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SseEvent = Record<string, any>;

type StreamBlock = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; json: string } | { type: 'skip' };

export async function parseStream(body: ReadableStream<Uint8Array>, hooks: CompletionHooks = {}): Promise<CompletionResult> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const blocks: StreamBlock[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  let stopReason: CompletionResult['stopReason'] = 'other';
  let model = '';
  let buffer = '';
  let finished = false;

  const handle = (event: SseEvent) => {
    switch (event.type) {
      case 'message_start': {
        const u = event.message?.usage ?? {};
        model = event.message?.model ?? '';
        usage.inputTokens = u.input_tokens ?? 0;
        usage.cacheReadTokens = u.cache_read_input_tokens ?? 0;
        usage.cacheWriteTokens = u.cache_creation_input_tokens ?? 0;
        usage.outputTokens = u.output_tokens ?? 0;
        break;
      }
      case 'content_block_start': {
        const b = event.content_block ?? {};
        if (b.type === 'text') blocks[event.index] = { type: 'text', text: b.text ?? '' };
        else if (b.type === 'tool_use') blocks[event.index] = { type: 'tool_use', id: b.id, name: b.name, json: '' };
        else blocks[event.index] = { type: 'skip' };
        break;
      }
      case 'content_block_delta': {
        const b = blocks[event.index];
        const d = event.delta ?? {};
        if (b?.type === 'text' && d.type === 'text_delta') {
          b.text += d.text;
          hooks.onText?.(d.text);
        } else if (b?.type === 'tool_use' && d.type === 'input_json_delta') {
          b.json += d.partial_json ?? '';
        }
        break;
      }
      case 'message_delta': {
        if (event.delta?.stop_reason) stopReason = normalizeStop(event.delta.stop_reason);
        if (event.usage?.output_tokens != null) usage.outputTokens = event.usage.output_tokens;
        break;
      }
      case 'message_stop':
        finished = true;
        break;
      case 'error':
        throw new ProviderError(
          event.error?.type === 'overloaded_error' ? 'overloaded' : 'invalid_response',
          'El proveedor de IA interrumpió la respuesta',
        );
    }
  };

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep: number;
      while ((sep = buffer.indexOf('\n\n')) !== -1) {
        const raw = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const data = raw
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).trim())
          .join('');
        if (!data) continue;
        let event: SseEvent;
        try {
          event = JSON.parse(data);
        } catch {
          throw new ProviderError('invalid_response', 'Respuesta del proveedor mal formada');
        }
        handle(event);
      }
    }
  } catch (err) {
    if (hooks.signal?.aborted) throw new ProviderError('aborted', 'Petición cancelada');
    if (err instanceof ProviderError) throw err;
    throw new ProviderError('network', 'Se cortó la conexión con el proveedor de IA');
  }
  if (!finished) throw new ProviderError('invalid_response', 'Respuesta incompleta del proveedor de IA');

  const content: ContentBlock[] = [];
  for (const b of blocks) {
    if (!b || b.type === 'skip') continue;
    if (b.type === 'text') {
      if (b.text) content.push({ type: 'text', text: b.text });
      continue;
    }
    let input: unknown = {};
    try {
      input = b.json ? JSON.parse(b.json) : {};
    } catch {
      input = { __invalid_json: true };
    }
    content.push({ type: 'tool_use', id: b.id, name: b.name, input });
  }
  return { content, stopReason, usage, model };
}

function normalizeStop(s: string): CompletionResult['stopReason'] {
  return s === 'end_turn' || s === 'tool_use' || s === 'max_tokens' || s === 'stop_sequence' || s === 'refusal' ? s : 'other';
}
