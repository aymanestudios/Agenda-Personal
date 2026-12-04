// Bucle del agente: modelo ⇄ herramientas, con límites duros (pasos, herramientas, bucles) y
// eventos de actividad REALES para la interfaz. No conoce Supabase ni Anthropic: recibe un
// proveedor y un contexto de herramientas ya ligado al usuario autenticado.
import type { Card } from './cards.ts';
import { renderTemporalContext, temporalContext } from './context.ts';
import { chooseTier, estimateCostConservative, type ModelConfig } from './models.ts';
import { SYSTEM_PROMPT } from './prompt.ts';
import {
  ProviderError,
  type AiProvider,
  type ChatMessage,
  type ContentBlock,
  type ModelTier,
  type Usage,
} from './provider.ts';
import { TOOL_LABELS, runTool, toolSpecs, type Ref, type ToolContext } from './tools.ts';

export type AgentEvent =
  | { type: 'status'; tool: string; label: string }
  | { type: 'tool_done'; tool: string; ok: boolean }
  | { type: 'text'; delta: string }
  | { type: 'card'; card: Card };

export interface CallUsage {
  model: string;
  tier: ModelTier;
  usage: Usage;
  /** Estimación (conservadora si el modelo no tiene tarifa). Nunca null: así ningún modelo cuenta como gratis. */
  costUsd: number;
  /** Primera herramienta que pidió el modelo en esta llamada, o «chat» (para el desglose del consumo). */
  operation: string;
}

export interface AgentInput {
  message: string;
  history: ChatMessage[];
  summary?: string | null;
  ctx: ToolContext;
  provider: AiProvider;
  config: ModelConfig;
  tier?: ModelTier;
  onEvent?: (e: AgentEvent) => void;
  signal?: AbortSignal;
  limits?: { maxIterations?: number; maxToolCalls?: number };
  /** Tope de gasto de ESTA petición (USD). Antes de cada nueva llamada al modelo se comprueba que cabe. */
  budget?: { maxUsd: number };
  /** Se espera tras CADA llamada al modelo (para registrar el consumo al momento, no al final). */
  onCall?: (call: CallUsage) => Promise<void> | void;
}

/** Cuánto puede crecer la siguiente llamada respecto a la anterior (el prompt acumula resultados de herramientas). */
const NEXT_CALL_GROWTH = 1.3;

export interface AgentOutput {
  text: string;
  /** Mensajes nuevos de este turno (usuario + asistente + resultados), para guardarlos en la conversación. */
  newMessages: ChatMessage[];
  cards: Card[];
  calls: CallUsage[];
  toolsRun: Array<{ name: string; ok: boolean }>;
  touched: { events: boolean; tasks: boolean };
  stopped: 'done' | 'limit' | 'loop' | 'aborted' | 'error';
  error?: { code: string; message: string };
}

export const MAX_USER_CHARS = 2000;
const MAX_TOOL_RESULT_CHARS = 6000;

/** Entidades tocadas recientemente (de los resultados guardados en el historial). */
export function recentRefs(history: ChatMessage[], limit = 5): Ref[] {
  const refs: Ref[] = [];
  for (let i = history.length - 1; i >= 0 && refs.length < limit; i--) {
    for (const b of history[i]!.content) {
      if (b.type !== 'tool_result') continue;
      try {
        const r = JSON.parse(b.content) as { ref?: Ref };
        if (r.ref && !refs.some((x) => x.id === r.ref!.id)) refs.push(r.ref);
      } catch {
        /* resultado truncado: se ignora */
      }
    }
  }
  return refs;
}

export async function runAgent(input: AgentInput): Promise<AgentOutput> {
  const { ctx, provider, config } = input;
  const emit = input.onEvent ?? (() => {});
  const maxIterations = input.limits?.maxIterations ?? 6;
  const maxToolCalls = input.limits?.maxToolCalls ?? 12;
  const message = input.message.trim().slice(0, MAX_USER_CHARS);
  const tier = input.tier ?? chooseTier(message);
  const model = config.models[tier === 'advanced' && !config.allowAdvanced ? 'balanced' : tier];

  const cats = await ctx.repo.listCategories().catch(() => []);
  ctx.state.categories = cats;
  const recent = recentRefs(input.history);
  const extra = [
    `Categorías: ${cats.map((c) => c.name).join(', ') || 'ninguna'}.`,
    recent.length ? `<recientes>${recent.map((r) => `${r.type} «${r.title}» id=${r.id}`).join(' | ')}</recientes>` : '',
    input.summary ? `<resumen_conversacion>${input.summary.slice(0, 1500)}</resumen_conversacion>` : '',
  ].filter(Boolean);
  const dynamic = renderTemporalContext(temporalContext(ctx.now, ctx.profile), ctx.profile, extra);

  const userMsg: ChatMessage = { role: 'user', content: [{ type: 'text', text: message }] };
  const messages: ChatMessage[] = [...input.history, userMsg];
  const newMessages: ChatMessage[] = [userMsg];
  const calls: CallUsage[] = [];
  const toolsRun: AgentOutput['toolsRun'] = [];
  const seenCalls = new Map<string, number>();
  let toolCalls = 0;
  let emittedCards = 0;
  let finalText = '';
  const tools = toolSpecs();

  const flushCards = () => {
    for (; emittedCards < ctx.state.cards.length; emittedCards++) emit({ type: 'card', card: ctx.state.cards[emittedCards]! });
  };
  const output = (stopped: AgentOutput['stopped'], error?: AgentOutput['error']): AgentOutput => ({
    text: finalText.trim(),
    newMessages,
    cards: ctx.state.cards,
    calls,
    toolsRun,
    touched: ctx.state.touched,
    stopped,
    error,
  });

  for (let iteration = 0; iteration < maxIterations; iteration++) {
    if (input.signal?.aborted) return output('aborted', { code: 'aborted', message: 'Petición cancelada' });
    if (input.budget && calls.length) {
      const spent = calls.reduce((t, c) => t + c.costUsd, 0);
      const next = calls[calls.length - 1]!.costUsd * NEXT_CALL_GROWTH;
      if (spent + next > input.budget.maxUsd) {
        return output('limit', { code: 'budget', message: 'Esta petición ha llegado a su tope de gasto. Lo que ya se hizo está guardado; pídeme el resto en otro mensaje.' });
      }
    }
    let res;
    try {
      res = await provider.complete(
        { model, system: { stable: SYSTEM_PROMPT, dynamic }, messages, tools, maxTokens: config.maxTokens[tier] },
        {
          signal: input.signal,
          onText: (delta) => {
            finalText += delta;
            emit({ type: 'text', delta });
          },
        },
      );
    } catch (err) {
      const e = err instanceof ProviderError ? err : new ProviderError('network', 'Error del proveedor de IA');
      return output(e.code === 'aborted' ? 'aborted' : 'error', { code: e.code, message: e.message });
    }
    const firstUse = res.content.find((b): b is Extract<ContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    const call: CallUsage = {
      model: res.model || model,
      tier,
      usage: res.usage,
      costUsd: estimateCostConservative(res.model || model, res.usage),
      operation: firstUse?.name ?? 'chat',
    };
    calls.push(call);
    await input.onCall?.(call);
    const assistantMsg: ChatMessage = { role: 'assistant', content: res.content.length ? res.content : [{ type: 'text', text: '…' }] };
    messages.push(assistantMsg);
    newMessages.push(assistantMsg);

    const uses = res.content.filter((b): b is Extract<ContentBlock, { type: 'tool_use' }> => b.type === 'tool_use');
    if (!uses.length || res.stopReason !== 'tool_use') return output('done');

    const results: ContentBlock[] = [];
    let loopDetected = false;
    for (const use of uses) {
      const key = `${use.name}:${JSON.stringify(use.input)}`;
      const seen = (seenCalls.get(key) ?? 0) + 1;
      seenCalls.set(key, seen);
      let result: Record<string, unknown>;
      if (input.signal?.aborted) {
        result = { ok: false, code: 'aborted', message: 'Cancelado por el usuario' };
      } else if (seen > 2) {
        loopDetected = true;
        result = { ok: false, code: 'loop', message: 'Llamada repetida. Responde al usuario con lo que ya tienes.' };
      } else if (++toolCalls > maxToolCalls) {
        result = { ok: false, code: 'limit', message: 'Límite de herramientas alcanzado en esta petición. Resume lo hecho.' };
      } else {
        emit({ type: 'status', tool: use.name, label: TOOL_LABELS[use.name] ?? 'Trabajando' });
        result = await runTool(ctx, use.name, use.input, use.id);
        const ok = result.ok === true || result.status === 'needs_confirmation';
        toolsRun.push({ name: use.name, ok });
        emit({ type: 'tool_done', tool: use.name, ok });
        flushCards();
      }
      results.push({ type: 'tool_result', toolUseId: use.id, content: JSON.stringify(result).slice(0, MAX_TOOL_RESULT_CHARS), isError: result.ok === false });
    }
    const toolMsg: ChatMessage = { role: 'user', content: results };
    messages.push(toolMsg);
    newMessages.push(toolMsg);
    if (input.signal?.aborted) return output('aborted', { code: 'aborted', message: 'Petición cancelada' });
    if (loopDetected && iteration >= maxIterations - 2) return output('loop');
    finalText += finalText && !finalText.endsWith('\n') ? '\n' : '';
  }
  return output('limit', { code: 'limit', message: 'He llegado al límite de pasos de esta petición' });
}

/** Historial que se reenvía: últimos N mensajes, empezando por un mensaje del usuario con texto y con resultados recortados. */
export function trimHistory(history: ChatMessage[], maxMessages = 12): ChatMessage[] {
  let start = Math.max(0, history.length - maxMessages);
  // No se puede empezar con resultados de herramientas huérfanos ni con un mensaje del asistente.
  while (start < history.length) {
    const m = history[start]!;
    if (m.role === 'user' && m.content.some((b) => b.type === 'text')) break;
    start++;
  }
  return history.slice(start).map((m) => ({
    role: m.role,
    content: m.content.map((b) => (b.type === 'tool_result' ? { ...b, content: b.content.slice(0, 1500) } : b)),
  }));
}
