// Abstracción del proveedor de IA. El agente solo conoce estos tipos: cambiar de proveedor
// significa escribir otra implementación de `AiProvider`, sin tocar herramientas ni UI.

export type ModelTier = 'fast' | 'balanced' | 'advanced';

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown }
  | { type: 'tool_result'; toolUseId: string; content: string; isError?: boolean };

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: ContentBlock[];
}

export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema del objeto de entrada (sin `$schema`). */
  inputSchema: Record<string, unknown>;
}

export interface CompletionRequest {
  model: string;
  /** Bloques del prompt de sistema. El primero (estable) se marca para caché. */
  system: { stable: string; dynamic: string };
  messages: ChatMessage[];
  tools: ToolSpec[];
  maxTokens: number;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface CompletionResult {
  content: ContentBlock[];
  stopReason: 'end_turn' | 'tool_use' | 'max_tokens' | 'stop_sequence' | 'refusal' | 'other';
  usage: Usage;
  model: string;
}

export interface CompletionHooks {
  /** Texto en streaming (solo bloques de texto, nunca razonamiento interno). */
  onText?: (delta: string) => void;
  signal?: AbortSignal;
}

export interface AiProvider {
  readonly name: string;
  complete(req: CompletionRequest, hooks?: CompletionHooks): Promise<CompletionResult>;
}

export type ProviderErrorCode = 'auth' | 'rate_limited' | 'overloaded' | 'bad_request' | 'network' | 'aborted' | 'invalid_response';

export class ProviderError extends Error {
  constructor(
    readonly code: ProviderErrorCode,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export const emptyUsage = (): Usage => ({ inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });

export function addUsage(a: Usage, b: Usage): Usage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
    cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  };
}
