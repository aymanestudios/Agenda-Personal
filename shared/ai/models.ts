// Modelos, precios y selección por nivel. Todo configurable por variables de entorno del servidor.
// Precios oficiales (USD por millón de tokens) consultados el 04/12/2026 en
// https://platform.claude.com/docs/en/about-claude/pricing. Son ESTIMACIONES: la factura real
// es la de la consola de Anthropic.
import type { ModelTier, Usage } from './provider.ts';

export interface ModelPrice {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
}

const PRICES: Record<string, ModelPrice> = {
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 },
  'claude-opus-5-5': { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 },
};
/** Haiku 5.5 multiplica ×5 todas sus tarifas si el prompt supera 100k tokens (no debería ocurrir: el contexto está acotado). */
const HAIKU_LONG_PROMPT = 100_000;

export const DEFAULT_MODELS: Record<ModelTier, string> = {
  fast: 'claude-haiku-5-5',
  balanced: 'claude-sonnet-5-5',
  advanced: 'claude-opus-5-5',
};

export interface ModelConfig {
  models: Record<ModelTier, string>;
  /** El nivel avanzado está desactivado salvo que se habilite explícitamente. */
  allowAdvanced: boolean;
  maxTokens: Record<ModelTier, number>;
}

export function modelConfigFromEnv(get: (k: string) => string | undefined): ModelConfig {
  return {
    models: {
      fast: get('KAIROS_MODEL_FAST') || DEFAULT_MODELS.fast,
      balanced: get('KAIROS_MODEL_BALANCED') || DEFAULT_MODELS.balanced,
      advanced: get('KAIROS_MODEL_ADVANCED') || DEFAULT_MODELS.advanced,
    },
    allowAdvanced: get('KAIROS_ALLOW_ADVANCED') === 'true',
    maxTokens: { fast: 1024, balanced: 2048, advanced: 2048 },
  };
}

/** Coste estimado de una llamada. Modelos sin precio conocido → null (no se inventa un importe). */
export function estimateCost(model: string, u: Usage): number | null {
  const base = Object.entries(PRICES).find(([id]) => model === id || model.startsWith(`${id}-`))?.[1];
  if (!base) return null;
  const promptTokens = u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens;
  const k = model.startsWith('claude-haiku-5-5') && promptTokens > HAIKU_LONG_PROMPT ? 5 : 1;
  const usd =
    (u.inputTokens * base.input + u.outputTokens * base.output + u.cacheWriteTokens * base.cacheWrite + u.cacheReadTokens * base.cacheRead) *
    k;
  return Math.round((usd / 1_000_000) * 1e6) / 1e6;
}

const PLANNING = /\b(organiza|organízame|planifica|planifícame|distribuye|reparte|reorganiza|planning|horario de estudio|plan de estudio|semana completa)\b/i;

/**
 * Nivel por defecto: económico. Solo sube a intermedio para planificación o peticiones largas
 * con varias instrucciones. El avanzado nunca se elige automáticamente.
 */
export function chooseTier(message: string): ModelTier {
  const instructions = message.split(/[,;.]|\by luego\b|\by después\b|\badem[aá]s\b/i).filter((s) => s.trim().length > 8).length;
  if (PLANNING.test(message) || message.length > 500 || instructions > 4) return 'balanced';
  return 'fast';
}
