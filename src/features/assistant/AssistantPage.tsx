import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUp, Check, History, Loader2, MessageSquarePlus, Pencil, Square, Trash2, Wifi, WifiOff, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useAuth } from '@/features/auth/authContext';
import { useEventsInRange, useProfileTz, useTasks } from '@/hooks/useData';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useUi } from '@/stores/uiStore';
import { cn } from '@/lib/utils/cn';
import { fmtRange } from '@/lib/time/format';
import { greetingFor, getDayPeriod } from '@shared/time/dayPeriod';
import { dateKeyInZone } from '@shared/time/zoned';
import { addDaysToKey } from '@shared/time/dateKeys';
import { agendaForDay, queryRangeForDays } from '@shared/time/agenda';
import { isOpen } from '@shared/tasks/filters';
import { Orb } from './Orb';
import { AssistantCard, type CardActions } from './AssistantCards';
import { useAiSettings, useConversationMutations, useConversations, type ChatItem, type ConversationSummary } from './data';
import { useAssistantChat } from './useAssistantChat';

const MAX = 2000;

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);
  return online;
}

/** Sugerencias según el momento del día y los datos reales (todas se pueden ejecutar con herramientas). */
function useSuggestions(): string[] {
  const { tz } = useProfileTz();
  const { data: tasks = [] } = useTasks();
  return useMemo(() => {
    const now = new Date();
    const period = getDayPeriod(now, tz);
    const today = dateKeyInZone(now, tz);
    const overdue = tasks.some((t) => isOpen(t) && t.dueDate && t.dueDate < today);
    const exams = tasks.some((t) => isOpen(t) && /examen|entrega/i.test(t.title));
    const base =
      period === 'morning'
        ? ['¿Qué tengo que hacer hoy?', 'Organiza mi día', '¿Qué huecos tengo libres hoy?']
        : period === 'afternoon'
          ? ['¿Qué me queda por hoy?', 'Encuentra una hora para estudiar mañana', '¿Qué huecos tengo libres mañana?']
          : ['Prepara mañana', '¿Qué tengo mañana?', '¿Qué compromisos tengo esta semana?'];
    if (overdue) base.push('Revisa mis tareas atrasadas');
    if (exams) base.push('¿Cuándo son mis próximos exámenes?');
    base.push('Revisa mis tareas pendientes');
    return [...new Set(base)].slice(0, 5);
  }, [tasks, tz]);
}

function Steps({ steps, streaming }: { steps: ChatItem['steps']; streaming?: boolean }) {
  if (!steps.length) return null;
  return (
    <ul className="mb-2 flex flex-wrap gap-1.5" aria-label="Actividad del asistente">
      {steps.map((s, i) => (
        <motion.li
          key={i}
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium text-muted"
        >
          {s.ok === undefined && streaming ? (
            <Loader2 className="size-3 animate-spin text-accent" aria-hidden />
          ) : s.ok === false ? (
            <X className="size-3 text-coral-500" aria-hidden />
          ) : (
            <Check className="size-3 text-mint-500" aria-hidden />
          )}
          {s.label}
        </motion.li>
      ))}
    </ul>
  );
}

function Message({ item, actions }: { item: ChatItem; actions: CardActions }) {
  if (item.role === 'user') {
    return (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-3xl rounded-br-lg bg-linear-to-br from-lavender-500 to-lavender-600 px-4 py-2.5 text-[15px] text-white shadow-[0_8px_20px_-10px_rgb(101_83_199/0.7)]">
          {item.text}
        </p>
      </motion.div>
    );
  }
  const empty = !item.text && !item.cards.length && !item.error;
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex gap-2.5">
      <Orb state="idle" size={30} className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <Steps steps={item.steps} streaming={item.streaming} />
        {empty && item.streaming && (
          <p className="flex items-center gap-1.5 text-sm text-muted">
            <span className="inline-flex gap-1">
              {[0, 1, 2].map((i) => (
                <motion.span key={i} className="size-1.5 rounded-full bg-lavender-400" animate={{ opacity: [0.3, 1, 0.3] }} transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }} />
              ))}
            </span>
            Pensando
          </p>
        )}
        {item.text && <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{item.text}</p>}
        {item.cards.length > 0 && (
          <div className="mt-2.5 grid gap-2.5">
            {item.cards.map((c, i) => (
              <motion.div key={i} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i, ease: [0.22, 1, 0.36, 1] }}>
                <AssistantCard card={c} actions={actions} />
              </motion.div>
            ))}
          </div>
        )}
        {item.error && <p className="mt-2 rounded-xl bg-coral-100 px-3 py-2 text-sm text-coral-700 dark:bg-coral-700/25 dark:text-coral-100">{item.error}</p>}
      </div>
    </motion.div>
  );
}

function ConversationList({
  list,
  activeId,
  onOpen,
}: {
  list: ConversationSummary[];
  activeId: string | null;
  onOpen: (id: string | null) => void;
}) {
  const { rename, remove } = useConversationMutations();
  const [editing, setEditing] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const toast = useUi((s) => s.toast);
  return (
    <div className="flex h-full flex-col gap-2">
      <Button variant="soft" onClick={() => onOpen(null)} className="w-full justify-start">
        <MessageSquarePlus className="size-4" aria-hidden /> Nueva conversación
      </Button>
      <ul className="-mx-1 flex-1 space-y-0.5 overflow-y-auto px-1">
        {list.map((c) => (
          <li key={c.id} className={cn('group flex items-center gap-1 rounded-xl', c.id === activeId ? 'bg-surface-2' : 'hover:bg-surface-2/70')}>
            {editing === c.id ? (
              <form
                className="flex flex-1 items-center gap-1 p-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  rename.mutate({ id: c.id, title: title.trim() || 'Conversación' }, { onError: () => toast('No se pudo renombrar', 'error') });
                  setEditing(null);
                }}
              >
                <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} aria-label="Nuevo nombre" className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2 text-sm" />
                <Button type="submit" variant="ghost" size="sm" aria-label="Guardar nombre">
                  <Check className="size-4" />
                </Button>
              </form>
            ) : (
              <>
                <button type="button" onClick={() => onOpen(c.id)} className="min-h-11 min-w-0 flex-1 truncate px-3 text-left text-sm">
                  {c.title || 'Conversación'}
                </button>
                <button type="button" aria-label="Renombrar" onClick={() => { setEditing(c.id); setTitle(c.title ?? ''); }} className="grid size-9 place-items-center rounded-lg text-muted opacity-70 hover:bg-surface hover:text-fg group-hover:opacity-100">
                  <Pencil className="size-3.5" />
                </button>
                <button
                  type="button"
                  aria-label="Eliminar conversación"
                  onClick={() => {
                    remove.mutate(c.id, { onError: () => toast('No se pudo eliminar', 'error') });
                    if (c.id === activeId) onOpen(null);
                  }}
                  className="grid size-9 place-items-center rounded-lg text-muted opacity-70 hover:bg-surface hover:text-coral-500 group-hover:opacity-100"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </>
            )}
          </li>
        ))}
        {!list.length && <li className="px-3 py-2 text-sm text-muted">Aún no hay conversaciones.</li>}
      </ul>
    </div>
  );
}

/** Agenda de hoy junto al chat (escritorio ancho): se actualiza al instante cuando Kairos cambia algo. */
function TodayPanel() {
  const { tz } = useProfileTz();
  const today = dateKeyInZone(new Date(), tz);
  const range = queryRangeForDays(today, addDaysToKey(today, 1), tz);
  const { data: events = [] } = useEventsInRange(range.from, range.to);
  const items = agendaForDay(events, today, tz);
  return (
    <aside className="hidden w-72 shrink-0 flex-col gap-2 overflow-y-auto py-6 xl:flex">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">Hoy</p>
      <AnimatePresence initial={false}>
        {items.map((i) => (
          <motion.div key={i.key} layout initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 10 }} className="rounded-2xl border border-line bg-surface p-3">
            <div className="flex items-center gap-2">
              <span className="size-2.5 rounded-full" style={{ background: i.event.color ?? '#8174E8' }} />
              <p className="truncate text-sm font-semibold">{i.event.title}</p>
            </div>
            <p className="mt-0.5 text-xs text-muted">{fmtRange(i.start, i.end, i.event.allDay, tz)}</p>
          </motion.div>
        ))}
      </AnimatePresence>
      {!items.length && <p className="text-sm text-muted">Nada más por hoy.</p>}
      <Link to="/calendario" className="mt-1 text-sm font-semibold text-accent hover:underline">
        Abrir calendario
      </Link>
    </aside>
  );
}

export default function AssistantPage() {
  const { mode, user } = useAuth();
  const account = mode === 'supabase' && !!user;
  const online = useOnline();
  const settings = useAiSettings(account);
  const conversations = useConversations(account);
  const chat = useAssistantChat();
  const suggestions = useSuggestions();
  const { profile, tz } = useProfileTz();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const [text, setText] = useState('');
  const [historyOpen, setHistoryOpen] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  const enabled = !!settings.data?.enabled;
  const available = account && enabled && online;
  const status = !account ? 'Necesita una cuenta' : !enabled ? 'Desactivado' : !online ? 'Sin conexión' : chat.busy ? 'Trabajando…' : 'Disponible';

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.items]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  const actions: CardActions = {
    decide: chat.decideCard,
    undo: chat.undoCard,
    edit: (t) => {
      setText(t);
      inputRef.current?.focus();
    },
  };

  function submit(e?: FormEvent) {
    e?.preventDefault();
    if (!text.trim() || chat.busy || !available) return;
    void chat.send(text);
    setText('');
  }

  function onKey(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  }

  const openConversation = (id: string | null) => {
    setHistoryOpen(false);
    void chat.open(id);
  };

  const empty = chat.items.length === 0;
  const greeting = greetingFor(getDayPeriod(new Date(), tz), profile.displayName);

  return (
    <div className="mx-auto flex h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom)-env(safe-area-inset-top))] max-w-7xl gap-6 px-3 sm:px-6 lg:h-dvh">
      {isDesktop && account && (
        <aside className="hidden w-64 shrink-0 py-6 lg:block">
          <ConversationList list={conversations.data ?? []} activeId={chat.conversationId} onOpen={openConversation} />
        </aside>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 py-3 lg:py-6">
          <Orb state={chat.orb} size={44} />
          <div className="min-w-0 flex-1">
            <h1 className="text-lg font-extrabold tracking-tight sm:text-xl">
              Kairos <span className="bg-linear-to-r from-lavender-500 to-mint-500 bg-clip-text text-transparent">AI</span>
            </h1>
            <p className="flex items-center gap-1.5 text-xs text-muted" aria-live="polite">
              {online ? <Wifi className="size-3" aria-hidden /> : <WifiOff className="size-3" aria-hidden />}
              <span className={cn('size-1.5 rounded-full', available ? 'bg-mint-500' : 'bg-peach-500')} />
              {status}
            </p>
          </div>
          {account && (
            <>
              <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Historial de conversaciones" onClick={() => setHistoryOpen(true)}>
                <History className="size-5" />
              </Button>
              <Button variant="ghost" size="icon" aria-label="Nueva conversación" onClick={() => openConversation(null)}>
                <MessageSquarePlus className="size-5" />
              </Button>
            </>
          )}
        </header>

        <div className="-mx-1 flex-1 overflow-y-auto px-1 pb-4">
          {empty ? (
            <div className="flex min-h-full flex-col items-center justify-center gap-5 py-6 text-center">
              <Orb state={chat.orb} size={168} />
              <div>
                <p className="text-2xl font-extrabold tracking-tight sm:text-3xl">{greeting}</p>
                <p className="mt-1 text-muted">¿Qué organizamos? Pídemelo como se lo dirías a un amigo.</p>
              </div>
              {!account ? (
                <div className="max-w-sm rounded-2xl border border-line bg-surface p-4 text-sm">
                  Kairos AI trabaja con tu agenda guardada en tu cuenta. En Modo local tus datos solo están en este navegador, así que el asistente no
                  puede acceder a ellos. <Link to="/ajustes" className="font-semibold text-accent">Crea una cuenta o inicia sesión</Link>.
                </div>
              ) : settings.isSuccess && !enabled ? (
                <div className="max-w-sm rounded-2xl border border-line bg-surface p-4 text-sm">
                  El asistente está desactivado. Actívalo en <Link to="/ajustes" className="font-semibold text-accent">Ajustes → Kairos AI</Link>: allí verás qué
                  datos se envían y podrás fijar un límite de gasto.
                </div>
              ) : (
                <div className="flex max-w-xl flex-wrap justify-center gap-2">
                  {suggestions.map((s, i) => (
                    <motion.button
                      key={s}
                      type="button"
                      disabled={!available || chat.busy}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.05 * i }}
                      onClick={() => void chat.send(s)}
                      className="min-h-11 rounded-2xl border border-line bg-surface px-4 text-sm font-medium shadow-soft transition-colors hover:border-lavender-300 hover:bg-surface-2 disabled:opacity-50"
                    >
                      {s}
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-5 py-2">
              {chat.items.map((m) => (
                <Message key={m.id} item={m} actions={actions} />
              ))}
              <div ref={endRef} />
            </div>
          )}
        </div>

        <form onSubmit={submit} className="mx-auto w-full max-w-3xl pb-3 lg:pb-6">
          <div className="flex items-end gap-2 rounded-3xl border border-line bg-surface p-2 shadow-soft focus-within:border-lavender-400">
            <textarea
              ref={inputRef}
              rows={1}
              value={text}
              maxLength={MAX}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
              disabled={!available}
              enterKeyHint="send"
              aria-label="Escribe a Kairos"
              placeholder={available ? 'Ej.: «Mañana tengo que estudiar de diez a doce»' : 'El asistente no está disponible'}
              className="max-h-40 min-h-11 flex-1 resize-none bg-transparent px-3 py-2.5 text-[15px] outline-none placeholder:text-muted disabled:opacity-60"
            />
            {chat.busy ? (
              <Button variant="secondary" size="icon" aria-label="Detener" onClick={chat.cancel}>
                <Square className="size-4 fill-current" />
              </Button>
            ) : (
              <Button type="submit" size="icon" aria-label="Enviar" disabled={!text.trim() || !available}>
                <ArrowUp className="size-5" />
              </Button>
            )}
          </div>
          <p className="mt-1.5 px-3 text-center text-[11px] text-muted">
            Kairos puede equivocarse. Borrar o reorganizar siempre te pide confirmación.
          </p>
        </form>
      </section>

      <TodayPanel />

      <Modal open={historyOpen} onClose={() => setHistoryOpen(false)} title="Conversaciones">
        <div className="h-[60dvh]">
          <ConversationList list={conversations.data ?? []} activeId={chat.conversationId} onOpen={openConversation} />
        </div>
      </Modal>
    </div>
  );
}
