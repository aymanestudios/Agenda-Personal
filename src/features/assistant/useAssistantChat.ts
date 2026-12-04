import { useCallback, useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/data';
import { uid } from '@/lib/utils/cn';
import { logError } from '@/lib/utils/logger';
import type { Card } from '@shared/ai/cards';
import { AssistantError, decide, streamChat, undo, type StreamEvent } from './api';
import { aiKeys, loadConversation, type ChatItem } from './data';
import type { OrbState } from './Orb';

const READ_TOOLS = /^(get_|search_|detect_)/;

/** Estado del chat: mensajes, streaming, esfera y acciones sobre tarjetas. */
export function useAssistantChat() {
  const qc = useQueryClient();
  const [items, setItems] = useState<ChatItem[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [orb, setOrb] = useState<OrbState>('idle');
  const abortRef = useRef<AbortController | null>(null);
  const settleTimer = useRef<number | undefined>(undefined);

  useEffect(() => () => abortRef.current?.abort(), []);

  const settle = useCallback((state: OrbState) => {
    setOrb(state);
    window.clearTimeout(settleTimer.current);
    if (state === 'success' || state === 'error') settleTimer.current = window.setTimeout(() => setOrb('idle'), 1400);
  }, []);

  const invalidate = useCallback(
    (what: Array<'events' | 'tasks'>) => {
      if (what.includes('events')) void qc.invalidateQueries({ queryKey: queryKeys.eventsAll });
      if (what.includes('tasks')) void qc.invalidateQueries({ queryKey: queryKeys.tasks });
    },
    [qc],
  );

  const patchLast = useCallback(
    (fn: (m: ChatItem) => ChatItem) =>
      setItems((list) => {
        const i = list.length - 1;
        if (i < 0 || list[i]!.role !== 'assistant') return list;
        const copy = list.slice();
        copy[i] = fn(copy[i]!);
        return copy;
      }),
    [],
  );

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || busy) return;
      const requestId = crypto.randomUUID();
      const controller = new AbortController();
      abortRef.current = controller;
      setBusy(true);
      setOrb('thinking');
      setItems((l) => [
        ...l,
        { id: requestId, role: 'user', text: message, cards: [], steps: [] },
        { id: uid(), role: 'assistant', text: '', cards: [], steps: [], streaming: true },
      ]);
      let pendingConfirm = false;
      const onEvent = (e: StreamEvent) => {
        switch (e.type) {
          case 'meta':
            setConversationId(e.conversationId);
            break;
          case 'status':
            setOrb(READ_TOOLS.test(e.tool) ? 'querying' : 'acting');
            patchLast((m) => ({ ...m, steps: [...m.steps, { tool: e.tool, label: e.label }] }));
            break;
          case 'tool_done':
            patchLast((m) => {
              const steps = m.steps.slice();
              const idx = steps.map((s) => s.tool).lastIndexOf(e.tool);
              if (idx >= 0) steps[idx] = { ...steps[idx]!, ok: e.ok };
              return { ...m, steps };
            });
            break;
          case 'text':
            setOrb('responding');
            patchLast((m) => ({ ...m, text: m.text + e.delta }));
            break;
          case 'card':
            if (e.card.kind === 'confirmation' || e.card.kind === 'plan') pendingConfirm = true;
            patchLast((m) => ({ ...m, cards: [...m.cards, e.card] }));
            break;
          case 'error':
            patchLast((m) => ({
              ...m,
              error: e.done.length ? `${e.message}. Lo que ya se hizo se ha guardado.` : e.message,
            }));
            break;
          case 'done':
            invalidate(e.invalidate);
            break;
        }
      };
      try {
        await streamChat({ requestId, conversationId, message }, onEvent, controller.signal);
        settle(pendingConfirm ? 'confirm' : 'success');
      } catch (e) {
        const err = e instanceof AssistantError ? e : new AssistantError('unknown', 'Algo ha fallado');
        if (err.code !== 'aborted') {
          logError('assistant.stream', e);
          patchLast((m) => ({ ...m, error: err.message }));
          settle('error');
        } else {
          patchLast((m) => ({ ...m, error: m.text || m.steps.length ? 'Detenido. Lo ya hecho se ha guardado.' : 'Cancelado.' }));
          settle('idle');
        }
        // Lo que el servidor sí aplicó antes del corte debe verse en la app.
        invalidate(['events', 'tasks']);
      } finally {
        patchLast((m) => ({ ...m, streaming: false }));
        setBusy(false);
        abortRef.current = null;
        void qc.invalidateQueries({ queryKey: aiKeys.conversations });
        void qc.invalidateQueries({ queryKey: aiKeys.usage });
      }
    },
    [busy, conversationId, invalidate, patchLast, qc, settle],
  );

  const cancel = useCallback(() => abortRef.current?.abort(), []);

  const open = useCallback(async (id: string | null) => {
    abortRef.current?.abort();
    setConversationId(id);
    setOrb('idle');
    setItems(id ? await loadConversation(id).catch(() => []) : []);
  }, []);

  /** Confirmar o rechazar una propuesta. Devuelve la respuesta del servidor (la tarjeta muestra el resultado real). */
  const decideCard = useCallback(
    async (actionId: string, decision: 'accept' | 'reject') => {
      setOrb(decision === 'accept' ? 'acting' : 'idle');
      const res = await decide(actionId, decision);
      if (res.ok && res.touched) invalidate([...(res.touched.events ? ['events' as const] : []), ...(res.touched.tasks ? ['tasks' as const] : [])]);
      settle(res.ok ? (decision === 'accept' ? 'success' : 'idle') : res.code === 'stale' ? 'confirm' : 'error');
      if (res.cards?.length && res.ok) {
        setItems((l) => [...l, { id: uid(), role: 'assistant', text: res.summary ?? '', cards: res.cards as Card[], steps: [] }]);
      }
      return res;
    },
    [invalidate, settle],
  );

  const undoCard = useCallback(
    async (actionId: string) => {
      const res = await undo(actionId);
      if (res.ok) {
        invalidate(['events', 'tasks']);
        settle('success');
      } else settle('error');
      return res;
    },
    [invalidate, settle],
  );

  return { items, conversationId, busy, orb, send, cancel, open, decideCard, undoCard };
}
