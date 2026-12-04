// Proveedor Anthropic con fetch SIMULADO (sin red, sin costes), modelos/costes y contexto temporal.
import { describe, expect, it } from 'vitest';
import { createAnthropicProvider, parseStream, toAnthropicBody } from './anthropic.ts';
import { chooseTier, estimateCost, modelConfigFromEnv } from './models.ts';
import { renderTemporalContext, temporalContext } from './context.ts';
import { ProviderError, type CompletionRequest } from './provider.ts';
import { toolSpecs } from './tools.ts';

const sse = (events: object[]) => events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join('');
const stream = (text: string, chunk = 17) =>
  new ReadableStream<Uint8Array>({
    start(c) {
      const bytes = new TextEncoder().encode(text);
      for (let i = 0; i < bytes.length; i += chunk) c.enqueue(bytes.slice(i, i + chunk));
      c.close();
    },
  });

const happy = sse([
  { type: 'message_start', message: { model: 'claude-haiku-5-5', usage: { input_tokens: 900, cache_read_input_tokens: 3100, cache_creation_input_tokens: 0, output_tokens: 1 } } },
  { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Voy a ' } },
  { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'mirarlo.' } },
  { type: 'content_block_stop', index: 0 },
  { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 'toolu_1', name: 'get_agenda', input: {} } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '{"from":"2026-' } },
  { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: '12-05"}' } },
  { type: 'content_block_stop', index: 1 },
  { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 42 } },
  { type: 'message_stop' },
]);

const req: CompletionRequest = {
  model: 'claude-haiku-5-5',
  system: { stable: 'estable', dynamic: 'dinámico' },
  messages: [{ role: 'user', content: [{ type: 'text', text: 'hola' }] }],
  tools: toolSpecs(),
  maxTokens: 1024,
};

describe('proveedor Anthropic (simulado)', () => {
  it('interpreta el streaming: texto, herramienta y uso de tokens', async () => {
    const deltas: string[] = [];
    const r = await parseStream(stream(happy), { onText: (d) => deltas.push(d) });
    expect(deltas.join('')).toBe('Voy a mirarlo.');
    expect(r.stopReason).toBe('tool_use');
    expect(r.content[1]).toEqual({ type: 'tool_use', id: 'toolu_1', name: 'get_agenda', input: { from: '2026-12-05' } });
    expect(r.usage).toEqual({ inputTokens: 900, outputTokens: 42, cacheReadTokens: 3100, cacheWriteTokens: 0 });
  });

  it('respuesta incompleta o con error → error controlado', async () => {
    const cut = happy.slice(0, happy.indexOf('message_delta') - 30);
    await expect(parseStream(stream(cut))).rejects.toThrow();
    const err = sse([{ type: 'error', error: { type: 'overloaded_error', message: 'x' } }]);
    try {
      await parseStream(stream(err));
    } catch (e) {
      expect((e as ProviderError).code).toBe('overloaded');
    }
  });

  it('cuerpo de la petición: caché en herramientas y sistema, sin claves en el cuerpo', () => {
    const body = toAnthropicBody(req);
    expect(body.stream).toBe(true);
    expect((body.system[0] as { cache_control?: unknown }).cache_control).toEqual({ type: 'ephemeral' });
    expect((body.tools.at(-1) as { cache_control?: unknown }).cache_control).toEqual({ type: 'ephemeral' });
    expect(JSON.stringify(body).includes('sk-')).toBe(false);
  });

  it('errores HTTP sin filtrar el cuerpo: 401 → auth, 429 → rate_limited, 529 → overloaded', async () => {
    for (const [status, code] of [[401, 'auth'], [429, 'rate_limited'], [529, 'overloaded'], [400, 'bad_request']] as const) {
      const p = createAnthropicProvider('sk-test', async () => new Response('{"secret":"prompt"}', { status }));
      try {
        await p.complete(req);
        expect('no debería llegar').toBe('');
      } catch (e) {
        expect((e as ProviderError).code).toBe(code);
        expect((e as Error).message.includes('secret')).toBe(false);
      }
    }
  });

  it('envía la clave solo en la cabecera y respeta la cancelación', async () => {
    let headers: Headers | null = null;
    const p = createAnthropicProvider('sk-test', async (_url, init) => {
      headers = new Headers(init!.headers);
      return new Response(stream(happy), { status: 200 });
    });
    await p.complete(req);
    expect(headers!.get('x-api-key')).toBe('sk-test');
    const ac = new AbortController();
    ac.abort();
    const aborting = createAnthropicProvider('sk-test', async (_u, init) => {
      if (init?.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      return new Response(stream(happy));
    });
    try {
      await aborting.complete(req, { signal: ac.signal });
    } catch (e) {
      expect((e as ProviderError).code).toBe('aborted');
    }
  });
});

describe('modelos y costes', () => {
  it('nivel económico por defecto; intermedio solo para planificar o peticiones largas', () => {
    expect(chooseTier('¿Qué tengo hoy?')).toBe('fast');
    expect(chooseTier('Apúntame que el viernes tengo examen de programación')).toBe('fast');
    expect(chooseTier('Organízame tres horas de estudio entre mañana y pasado mañana')).toBe('balanced');
  });

  it('coste estimado con precios oficiales; modelo desconocido → null', () => {
    const u = { inputTokens: 1000, outputTokens: 200, cacheReadTokens: 4000, cacheWriteTokens: 0 };
    // Haiku 5.5: 1000×0,10 + 200×0,50 + 4000×0,01 = 240 µ$ por millón → 0,00024 $
    expect(estimateCost('claude-haiku-5-5', u)).toBe(0.00024);
    expect(estimateCost('claude-sonnet-5-5', u)).toBe(0.0044);
    expect(estimateCost('modelo-inventado', u)).toBeNull();
  });

  it('modelos configurables por entorno y avanzado desactivado por defecto', () => {
    const c = modelConfigFromEnv((k) => ({ KAIROS_MODEL_FAST: 'claude-haiku-5-5-20261101' })[k]);
    expect(c.models.fast).toBe('claude-haiku-5-5-20261101');
    expect(c.allowAdvanced).toBe(false);
  });
});

describe('contexto temporal', () => {
  it('fecha, día y tira de días en la zona del usuario (no la del servidor)', () => {
    // 23:30 UTC del jueves 3 = viernes 4 a las 08:30 en Tokio.
    const now = new Date('2026-12-03T23:30:00.000Z');
    const tokyo = temporalContext(now, { timezone: 'Asia/Tokyo', weekStartsOn: 1 });
    expect(tokyo.today).toBe('2026-12-04');
    expect(tokyo.weekday).toBe('viernes');
    expect(tokyo.weekStart).toBe('2026-11-30');
    const ny = temporalContext(now, { timezone: 'America/New_York', weekStartsOn: 1 });
    expect(ny.today).toBe('2026-12-03');
    const text = renderTemporalContext(tokyo, { displayName: 'A', wakeTime: '08:00', sleepTime: '23:00' });
    expect(text.includes('viernes 2026-12-11')).toBe(true); // «el próximo viernes»
    expect(text.includes('lunes 2026-12-07')).toBe(true);
  });
});
