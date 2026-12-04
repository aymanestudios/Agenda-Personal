// Conversaciones, ajustes de IA, consumo y preferencias. Todo con la sesión del usuario (RLS).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/data/supabaseClient';
import { safeCards, type Card } from '@shared/ai/cards';
import type { ContentBlock } from '@shared/ai/provider';

export interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  cards: Card[];
  /** Actividad real de las herramientas ejecutadas en este turno. */
  steps: Array<{ tool: string; label: string; ok?: boolean }>;
  error?: string;
  streaming?: boolean;
}

export interface ConversationSummary {
  id: string;
  title: string | null;
  updatedAt: string;
}

async function sb() {
  const client = await getSupabase();
  if (!client) throw new Error('Sin cuenta');
  return client;
}

export const aiKeys = {
  conversations: ['ai', 'conversations'] as const,
  messages: (id: string) => ['ai', 'messages', id] as const,
  settings: ['ai', 'settings'] as const,
  usage: ['ai', 'usage'] as const,
  prefs: ['ai', 'prefs'] as const,
};

export function useConversations(enabled: boolean) {
  return useQuery({
    queryKey: aiKeys.conversations,
    enabled,
    queryFn: async (): Promise<ConversationSummary[]> => {
      const { data, error } = await (await sb()).from('conversations').select('id,title,updated_at').order('updated_at', { ascending: false }).limit(40);
      if (error) throw error;
      return (data ?? []).map((c) => ({ id: c.id, title: c.title, updatedAt: c.updated_at }));
    },
  });
}

/** Convierte el historial guardado en turnos visibles (agrupa los pasos internos del asistente). */
export async function loadConversation(id: string): Promise<ChatItem[]> {
  const { data, error } = await (await sb())
    .from('conversation_messages')
    .select('id,role,content,cards,created_at')
    .eq('conversation_id', id)
    .order('created_at', { ascending: true })
    .limit(200);
  if (error) throw error;
  const items: ChatItem[] = [];
  for (const m of data ?? []) {
    const blocks = (m.content ?? []) as ContentBlock[];
    const text = blocks.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('');
    if (m.role === 'user') {
      if (!text) continue; // resultados de herramientas: no se muestran como mensajes
      items.push({ id: m.id, role: 'user', text, cards: [], steps: [] });
      continue;
    }
    let last = items[items.length - 1];
    if (!last || last.role !== 'assistant') {
      last = { id: m.id, role: 'assistant', text: '', cards: [], steps: [] };
      items.push(last);
    }
    if (text) last.text += (last.text ? '\n' : '') + text;
    for (const b of blocks) if (b.type === 'tool_use') last.steps.push({ tool: b.name, label: b.name, ok: true });
    last.cards.push(...safeCards(m.cards ?? []));
  }
  return items;
}

export function useConversationMutations() {
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: aiKeys.conversations });
  const rename = useMutation({
    mutationFn: async ({ id, title }: { id: string; title: string }) => {
      const { error } = await (await sb()).from('conversations').update({ title: title.slice(0, 120) }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (await sb()).from('conversations').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: refresh,
  });
  return { rename, remove };
}

// ---------- Ajustes de IA ----------

export interface AiSettings {
  enabled: boolean;
  monthlyLimitUsd: number | null;
}

export function useAiSettings(enabled: boolean) {
  return useQuery({
    queryKey: aiKeys.settings,
    enabled,
    queryFn: async (): Promise<AiSettings> => {
      const client = await sb();
      const { data: u } = await client.auth.getUser();
      const { data, error } = await client.from('profiles').select('ai_enabled, ai_monthly_limit_usd').eq('id', u.user?.id ?? '').maybeSingle();
      if (error) throw error;
      return { enabled: !!data?.ai_enabled, monthlyLimitUsd: data?.ai_monthly_limit_usd == null ? null : Number(data.ai_monthly_limit_usd) };
    },
  });
}

export function useUpdateAiSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<AiSettings>) => {
      const client = await sb();
      const { data: u } = await client.auth.getUser();
      const row: Record<string, unknown> = {};
      if (patch.enabled !== undefined) row.ai_enabled = patch.enabled;
      if (patch.monthlyLimitUsd !== undefined) row.ai_monthly_limit_usd = patch.monthlyLimitUsd;
      const { error } = await client.from('profiles').update(row).eq('id', u.user?.id ?? '');
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: aiKeys.settings }),
  });
}

export interface AiUsageSummary {
  todayRequests: number;
  monthRequests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
  lastModel: string | null;
  byOperation: Array<{ operation: string; requests: number; costUsd: number }>;
}

export function useAiUsage(enabled: boolean) {
  return useQuery({
    queryKey: aiKeys.usage,
    enabled,
    queryFn: async (): Promise<AiUsageSummary> => {
      const { data, error } = await (await sb()).rpc('ai_usage_summary');
      if (error) throw error;
      return data as AiUsageSummary;
    },
  });
}

export interface StoredPreference {
  id: string;
  key: string;
  value: string;
}

export function useAiPreferences(enabled: boolean) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: aiKeys.prefs,
    enabled,
    queryFn: async (): Promise<StoredPreference[]> => {
      const { data, error } = await (await sb()).from('user_preferences').select('id,key,value').order('created_at');
      if (error) throw error;
      return (data ?? []).map((p) => ({ id: p.id, key: p.key, value: typeof p.value === 'string' ? p.value : JSON.stringify(p.value) }));
    },
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await (await sb()).from('user_preferences').delete().eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: aiKeys.prefs }),
  });
  return { ...query, remove };
}
