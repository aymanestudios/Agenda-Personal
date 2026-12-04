// Proveedor simulado para pruebas: no hace llamadas de red ni genera costes.
// Cada turno puede ser fijo o calculado a partir de los mensajes (p. ej. leer un id de un resultado).
import type { AiProvider, ChatMessage, CompletionRequest, CompletionResult, ContentBlock } from './provider.ts';

export type ScriptedTurn = ContentBlock[] | ((messages: ChatMessage[], req: CompletionRequest) => ContentBlock[]);

export function createMockProvider(turns: ScriptedTurn[]): AiProvider & { requests: CompletionRequest[] } {
  const requests: CompletionRequest[] = [];
  let i = 0;
  return {
    name: 'mock',
    requests,
    async complete(req, hooks = {}) {
      requests.push(structuredClone(req));
      if (hooks.signal?.aborted) {
        const { ProviderError } = await import('./provider.ts');
        throw new ProviderError('aborted', 'Petición cancelada');
      }
      const turn = turns[i++] ?? [{ type: 'text', text: 'Fin del guion.' }];
      const content = typeof turn === 'function' ? turn(req.messages, req) : turn;
      for (const b of content) if (b.type === 'text') hooks.onText?.(b.text);
      const result: CompletionResult = {
        content,
        stopReason: content.some((b) => b.type === 'tool_use') ? 'tool_use' : 'end_turn',
        usage: { inputTokens: 1200, outputTokens: 80, cacheReadTokens: 3000, cacheWriteTokens: 0 },
        model: req.model,
      };
      return result;
    },
  };
}

export const toolUse = (id: string, name: string, input: unknown): ContentBlock => ({ type: 'tool_use', id, name, input });
export const say = (text: string): ContentBlock => ({ type: 'text', text });

/** Último resultado de herramienta (parseado) visible en los mensajes. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lastToolResult(messages: ChatMessage[]): Record<string, any> {
  for (let i = messages.length - 1; i >= 0; i--) {
    for (const b of [...messages[i]!.content].reverse()) if (b.type === 'tool_result') return JSON.parse(b.content);
  }
  return {};
}
