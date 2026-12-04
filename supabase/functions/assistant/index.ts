// Edge Function «assistant» (Deno). Única puerta del cliente a la IA.
//
// POST { type: 'chat', requestId, conversationId?, message }  → text/event-stream
// POST { type: 'decide', actionId, decision: 'accept'|'reject' } → JSON   (sin coste de IA)
// POST { type: 'undo', actionId }                                → JSON   (sin coste de IA)
//
// Seguridad: JWT obligatorio · el cliente de Supabase actúa COMO EL USUARIO (RLS en cada consulta)
// · la clave de Anthropic solo existe aquí (secret) · rate limit persistente · límite diario y de
// gasto ANTES de llamar al proveedor · una petición a la vez · errores sin datos privados.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { HttpError, bearerToken, errorResponse, json, readJsonBody } from '../_shared/http.ts';
import { createSupabaseRepository } from '../_shared/core/data/supabaseRepository.ts';
import { runAgent, trimHistory, MAX_USER_CHARS, type AgentEvent } from '../_shared/core/ai/agent.ts';
import { createAnthropicProvider } from '../_shared/core/ai/anthropic.ts';
import { modelConfigFromEnv } from '../_shared/core/ai/models.ts';
import { decideAction, undoAction, type ToolContext } from '../_shared/core/ai/tools.ts';
import { uuidFromKey, randomId } from '../_shared/core/ai/ids.ts';
import type { ChatMessage } from '../_shared/core/ai/provider.ts';
import type { ActionStore, PreferenceStore, StoredAction } from '../_shared/core/ai/store.ts';

const env = (k: string) => Deno.env.get(k);
const SUPABASE_URL = env('SUPABASE_URL')!;
// Clave pública del proyecto (anon o publishable). Si el entorno no la trae, se usa la que envía el cliente
// en la cabecera `apikey` (es pública por diseño; la seguridad la dan el JWT y RLS).
const SUPABASE_ANON_KEY = env('SUPABASE_ANON_KEY') ?? env('SUPABASE_PUBLISHABLE_KEY') ?? '';
const num = (k: string, d: number) => {
  const v = Number(env(k));
  return Number.isFinite(v) && v > 0 ? v : d;
};
const SERVER_BUDGET_USD = num('KAIROS_MONTHLY_BUDGET_USD', 5);
const DAILY_REQUESTS = num('KAIROS_DAILY_REQUESTS', 150);
const PER_MINUTE = num('KAIROS_REQUESTS_PER_MINUTE', 10);

const uuid = z.string().uuid();
const bodySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('chat'), requestId: uuid, conversationId: uuid.nullable().optional(), message: z.string().trim().min(1).max(MAX_USER_CHARS) }),
  z.object({ type: z.literal('decide'), actionId: uuid, decision: z.enum(['accept', 'reject']) }),
  z.object({ type: z.literal('undo'), actionId: uuid }),
]);

// ---------- CORS ----------
const allowed = (env('KAIROS_ALLOWED_ORIGINS') ?? 'http://localhost:5173,http://localhost:4173').split(',').map((s) => s.trim());
function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  return {
    'access-control-allow-origin': allowed.includes(origin) ? origin : allowed[0]!,
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
    vary: 'origin',
  };
}

// ---------- Almacenes sobre Supabase (como el usuario) ----------
function actionStore(sb: SupabaseClient, userId: string): ActionStore {
  const toRow = (a: StoredAction) => ({
    id: a.id,
    user_id: userId,
    conversation_id: a.conversationId,
    tool_name: a.toolName,
    input: a.ops,
    undo_payload: a.undo,
    status: a.status,
    preview: a.preview,
    conflict_signature: a.conflictSignature,
    idempotency_key: a.idempotencyKey,
    expires_at: a.expiresAt,
  });
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const fromRow = (r: any): StoredAction => ({
    id: r.id,
    conversationId: r.conversation_id,
    toolName: r.tool_name,
    status: r.status,
    ops: r.input ?? [],
    undo: r.undo_payload,
    preview: r.preview,
    conflictSignature: r.conflict_signature,
    idempotencyKey: r.idempotency_key,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  });
  const cols = 'id,conversation_id,tool_name,input,undo_payload,status,preview,conflict_signature,idempotency_key,expires_at,created_at';
  return {
    async get(id) {
      const { data, error } = await sb.from('assistant_actions').select(cols).eq('id', id).maybeSingle();
      if (error) throw new HttpError(502, 'upstream', 'No se pudo leer la acción');
      return data ? fromRow(data) : null;
    },
    async save(a) {
      const { error } = await sb.from('assistant_actions').upsert(toRow(a), { onConflict: 'id' });
      if (error) throw new HttpError(502, 'upstream', 'No se pudo guardar la acción');
    },
    async lastApplied(conversationId) {
      let q = sb.from('assistant_actions').select(cols).eq('status', 'applied').not('undo_payload', 'is', null);
      if (conversationId) q = q.eq('conversation_id', conversationId);
      const { data } = await q.order('created_at', { ascending: false }).limit(1);
      return data?.[0] ? fromRow(data[0]) : null;
    },
    async findByKey(key) {
      const { data } = await sb.from('assistant_actions').select(cols).eq('idempotency_key', key).maybeSingle();
      return data ? fromRow(data) : null;
    },
  };
}

function preferenceStore(sb: SupabaseClient, userId: string): PreferenceStore {
  return {
    async list() {
      const { data } = await sb.from('user_preferences').select('key,value,source').limit(50);
      // deno-lint-ignore no-explicit-any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (data ?? []).map((p: any) => ({ key: p.key, value: typeof p.value === 'string' ? p.value : JSON.stringify(p.value), source: p.source }));
    },
    async save(p) {
      const { error } = await sb
        .from('user_preferences')
        .upsert({ user_id: userId, key: p.key, value: p.value, source: p.source, confirmed: true }, { onConflict: 'user_id,key' });
      if (error) throw new Error('No se pudo guardar la preferencia');
    },
  };
}

// ---------- Utilidades ----------
async function rpc<T>(sb: SupabaseClient, fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw new HttpError(502, 'upstream', 'No se pudo completar la operación');
  return data as T;
}

async function makeContext(sb: SupabaseClient, userId: string, conversationId: string | null, requestId: string): Promise<ToolContext> {
  const repo = createSupabaseRepository(sb, { userId });
  return {
    repo,
    actions: actionStore(sb, userId),
    prefs: preferenceStore(sb, userId),
    now: new Date(),
    profile: await repo.getProfile(),
    conversationId,
    newId: randomId,
    stableId: (key) => uuidFromKey(`${userId}:${requestId}:${key}`),
    state: { autoWrites: 0, cards: [], touched: { events: false, tasks: false } },
  };
}

const sseLine = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

// ---------- Handler ----------
Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  try {
    const jwt = bearerToken(req);
    const raw = await readJsonBody(req, 16 * 1024);
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) throw new HttpError(400, 'validation', 'Petición no válida');
    const body = parsed.data;

    const publicKey = SUPABASE_ANON_KEY || req.headers.get('apikey') || '';
    if (!publicKey) throw new HttpError(500, 'misconfigured', 'Configuración del servidor incompleta');
    const sb = createClient(SUPABASE_URL, publicKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: auth, error: authError } = await sb.auth.getUser(jwt);
    if (authError || !auth.user) throw new HttpError(401, 'unauthorized', 'Tu sesión ha caducado. Vuelve a iniciar sesión.');
    const userId = auth.user.id;

    // Confirmar / rechazar / deshacer: sin modelo, sin coste. Rate limit propio.
    if (body.type !== 'chat') {
      if (!(await rpc<boolean>(sb, 'check_rate_limit', { p_bucket: 'ai_decide', p_limit: 60, p_window_seconds: 60 }))) {
        throw new HttpError(429, 'rate_limited', 'Demasiadas peticiones. Espera un momento.');
      }
      const ctx = await makeContext(sb, userId, null, randomId());
      const result = body.type === 'decide' ? await decideAction(ctx, body.actionId, body.decision) : await undoAction(ctx, body.actionId);
      return json(result, 200, headers);
    }

    // ---- Comprobaciones ANTES de gastar ----
    const { data: prof } = await sb.from('profiles').select('ai_enabled, ai_monthly_limit_usd').eq('id', userId).maybeSingle();
    if (!prof?.ai_enabled) throw new HttpError(403, 'ai_disabled', 'Activa el asistente en Ajustes para usarlo.');
    if (!(await rpc<boolean>(sb, 'check_rate_limit', { p_bucket: 'ai_chat', p_limit: PER_MINUTE, p_window_seconds: 60 }))) {
      throw new HttpError(429, 'rate_limited', 'Vas muy rápido. Espera unos segundos.');
    }
    if ((await rpc<number>(sb, 'ai_requests_today')) >= DAILY_REQUESTS) {
      throw new HttpError(429, 'daily_limit', 'Has llegado al límite diario de peticiones al asistente.');
    }
    const userLimit = prof.ai_monthly_limit_usd == null ? SERVER_BUDGET_USD : Math.min(Number(prof.ai_monthly_limit_usd), SERVER_BUDGET_USD);
    const spent = Number(await rpc<number>(sb, 'ai_spend_this_month'));
    if (spent >= userLimit) throw new HttpError(402, 'budget_exceeded', 'Has alcanzado tu límite de gasto mensual en IA. Puedes subirlo en Ajustes.');
    const apiKey = env('ANTHROPIC_API_KEY');
    if (!apiKey) throw new HttpError(503, 'ai_not_configured', 'El asistente aún no está configurado en el servidor.');
    if (!(await rpc<boolean>(sb, 'ai_begin', { p_request_id: body.requestId }))) {
      throw new HttpError(409, 'busy', 'Kairos sigue con tu petición anterior.');
    }

    // ---- Conversación ----
    let conversationId = body.conversationId ?? null;
    if (conversationId) {
      const { data: conv } = await sb.from('conversations').select('id').eq('id', conversationId).maybeSingle();
      if (!conv) {
        await rpc(sb, 'ai_end', { p_request_id: body.requestId });
        throw new HttpError(404, 'not_found', 'Esa conversación ya no existe.');
      }
    } else {
      const { data: conv, error } = await sb
        .from('conversations')
        .insert({ user_id: userId, title: body.message.slice(0, 60) })
        .select('id')
        .single();
      if (error || !conv) {
        await rpc(sb, 'ai_end', { p_request_id: body.requestId });
        throw new HttpError(502, 'upstream', 'No se pudo crear la conversación');
      }
      conversationId = conv.id as string;
    }
    const { data: past } = await sb
      .from('conversation_messages')
      .select('role, content')
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: false })
      .limit(16);
    const { data: convRow } = await sb.from('conversations').select('summary').eq('id', conversationId).maybeSingle();
    const history = trimHistory(
      // deno-lint-ignore no-explicit-any
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      ((past ?? []) as any[]).reverse().filter((m) => m.role === 'user' || m.role === 'assistant').map((m) => ({ role: m.role, content: m.content }) as ChatMessage),
    );

    // Mensaje del usuario con el id de la petición: un reenvío idéntico choca con la clave primaria.
    const baseTime = Date.now();
    const { error: dupError } = await sb.from('conversation_messages').insert({
      id: body.requestId,
      user_id: userId,
      conversation_id: conversationId,
      role: 'user',
      content: [{ type: 'text', text: body.message }],
      created_at: new Date(baseTime).toISOString(),
    });
    if (dupError) {
      await rpc(sb, 'ai_end', { p_request_id: body.requestId });
      throw new HttpError(409, 'duplicate', 'Esa petición ya se procesó. Revisa la conversación.');
    }

    let ctx: ToolContext;
    try {
      ctx = await makeContext(sb, userId, conversationId, body.requestId);
    } catch (err) {
      await sb.rpc('ai_end', { p_request_id: body.requestId });
      throw err;
    }
    const provider = createAnthropicProvider(apiKey);
    const config = modelConfigFromEnv(env);
    const encoder = new TextEncoder();

    const stream = new ReadableStream<Uint8Array>({
      async start(controller) {
        let open = true;
        const send = (event: string, data: unknown) => {
          if (!open) return;
          try {
            controller.enqueue(encoder.encode(sseLine(event, data)));
          } catch {
            open = false;
          }
        };
        send('meta', { conversationId, requestId: body.requestId });
        try {
        const out = await runAgent({
          message: body.message,
          history,
          summary: convRow?.summary ?? null,
          ctx,
          provider,
          config,
          signal: req.signal,
          onEvent: (e: AgentEvent) => send(e.type, e),
        });

        // Consumo de cada llamada realizada (también si hubo error o cancelación a mitad).
        let cost = 0;
        for (const c of out.calls) {
          cost += c.costUsd ?? 0;
          await sb.rpc('ai_record_usage', {
            p_model: c.model,
            p_tier: c.tier,
            p_operation: out.toolsRun[0]?.name ?? 'chat',
            p_input: c.usage.inputTokens,
            p_output: c.usage.outputTokens,
            p_cache_read: c.usage.cacheReadTokens,
            p_cache_write: c.usage.cacheWriteTokens,
            p_cost: c.costUsd ?? 0,
            p_request_id: body.requestId,
          });
        }
        // Historial: el resto de mensajes del turno (el del usuario ya está guardado). Las tarjetas van con el último.
        const rest = out.newMessages.slice(1);
        if (rest.length) {
          await sb.from('conversation_messages').insert(
            rest.map((m, i) => ({
              user_id: userId,
              conversation_id: conversationId,
              role: m.role,
              content: m.content,
              cards: i === rest.length - 1 ? out.cards : null,
              created_at: new Date(baseTime + i + 1).toISOString(),
            })),
          );
        }
        await sb.from('conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);
        await sb.rpc('ai_end', { p_request_id: body.requestId });

        const invalidate = [...(out.touched.events ? ['events'] : []), ...(out.touched.tasks ? ['tasks'] : [])];
        if (out.error && out.stopped !== 'aborted') {
          send('error', {
            code: out.error.code,
            message: out.error.message,
            done: out.toolsRun.filter((t) => t.ok).map((t) => t.name),
          });
        }
        send('done', {
          text: out.text,
          stopped: out.stopped,
          invalidate,
          costUsd: Math.round(cost * 1e6) / 1e6,
          model: out.calls.at(-1)?.model ?? null,
        });
        } catch {
          send('error', { code: 'internal', message: 'Error interno del asistente', done: [] });
          await sb.rpc('ai_end', { p_request_id: body.requestId });
        }
        if (open) controller.close();
      },
    });

    return new Response(stream, {
      headers: { ...headers, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
    });
  } catch (err) {
    const res = errorResponse(err);
    for (const [k, v] of Object.entries(headers)) res.headers.set(k, v);
    return res;
  }
});
