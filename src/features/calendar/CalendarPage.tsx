import { useCallback, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { animate, useReducedMotion } from 'motion/react';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin, { type DateClickArg, type EventResizeDoneArg } from '@fullcalendar/interaction';
import rrulePlugin from '@fullcalendar/rrule';
import esLocale from '@fullcalendar/core/locales/es';
import type {
  DateSelectArg,
  DatesSetArg,
  EventClickArg,
  EventDropArg,
  EventInput as FcEventInput,
} from '@fullcalendar/core';
import { CalendarSearch, ChevronLeft, ChevronRight, Clock4, Plus, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Chip, ErrorState, Skeleton } from '@/components/ui/misc';
import { Modal } from '@/components/ui/Modal';
import { useCategories, useEventMutations, useEvents, useProfile, useUpdateProfile } from '@/hooks/useData';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useNow } from '@/hooks/useNow';
import { useUi } from '@/stores/uiStore';
import type { CalendarEvent, Category } from '@/types/domain';
import { PALETTE, defaultProfile } from '@/lib/constants';
import { toFullCalendarRrule } from '@/lib/time/recurrence';
import { addLocalDays, startOfLocalDay, toDateKey, toLocalIsoNoZone } from '@/lib/time/dateKeys';
import { findConflicts } from '@/lib/time/conflicts';
import { freeSlotsForDay } from '@/lib/time/agenda';
import { fmtDayLong, fmtTime, capitalize } from '@/lib/time/format';
import { formatMinutes } from '@/lib/time/duration';
import { cn, tint } from '@/lib/utils/cn';
import './calendar.css';

type ViewId = 'timeGridDay' | 'timeGrid3Day' | 'timeGridWeek' | 'dayGridMonth' | 'listWeek';

const VIEWS: Array<{ id: ViewId; label: string; short: string }> = [
  { id: 'timeGridDay', label: 'Día', short: 'D' },
  { id: 'timeGrid3Day', label: '3 días', short: '3D' },
  { id: 'timeGridWeek', label: 'Semana', short: 'S' },
  { id: 'dayGridMonth', label: 'Mes', short: 'M' },
  { id: 'listWeek', label: 'Agenda', short: 'A' },
];

function toFc(e: CalendarEvent, cat: Category | undefined, isNew: boolean): FcEventInput {
  const color = e.color ?? cat?.color ?? PALETTE.lavender;
  const base: FcEventInput = {
    id: e.id,
    title: e.title,
    allDay: e.allDay,
    backgroundColor: tint(color, 24),
    borderColor: color,
    textColor: 'var(--app-fg)',
    classNames: [
      e.flexibility === 'flexible' ? 'ev-flexible' : '',
      e.status === 'tentative' ? 'ev-tentative' : '',
      isNew ? 'ev-new' : '',
    ].filter(Boolean),
  };
  if (e.recurrenceRule) {
    const start = new Date(e.start);
    const duration = new Date(e.end).getTime() - start.getTime();
    return {
      ...base,
      rrule: toFullCalendarRrule(e.recurrenceRule, toLocalIsoNoZone(start), e.recurrenceUntil),
      duration,
      // Las series se editan desde el diálogo para no romper la recurrencia al arrastrar.
      editable: false,
    };
  }
  return { ...base, start: e.start, end: e.end };
}

export default function CalendarPage() {
  const calRef = useRef<FullCalendar>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isCoarse = useMediaQuery('(pointer: coarse)');
  const [params] = useSearchParams();
  const now = useNow(60_000);

  const { data: events = [], isLoading, error, refetch } = useEvents();
  const { data: categories = [] } = useCategories();
  const { data: profile = defaultProfile() } = useProfile();
  const updateProfile = useUpdateProfile();
  const { update } = useEventMutations();
  const openEvent = useUi((s) => s.openEvent);
  const toast = useUi((s) => s.toast);

  const [title, setTitle] = useState('');
  const [view, setView] = useState<ViewId>(isDesktop ? 'timeGridWeek' : 'timeGrid3Day');
  const [rangeStart, setRangeStart] = useState<Date>(() => startOfLocalDay(new Date()));
  const [query, setQuery] = useState('');
  const [hiddenCats, setHiddenCats] = useState<Set<string>>(new Set());
  const [slotsOpen, setSlotsOpen] = useState(false);
  const seenIds = useRef<Set<string> | null>(null);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const fcEvents = useMemo(() => {
    // Marca como "nuevos" los eventos que no estaban en el render anterior (animación de entrada).
    const prev = seenIds.current;
    const q = query.trim().toLowerCase();
    const list = events
      .filter((e) => e.status !== 'cancelled')
      .filter((e) => !(e.categoryId && hiddenCats.has(e.categoryId)))
      .filter(
        (e) =>
          !q ||
          e.title.toLowerCase().includes(q) ||
          (e.description ?? '').toLowerCase().includes(q) ||
          (e.location ?? '').toLowerCase().includes(q),
      )
      .map((e) => toFc(e, e.categoryId ? catById.get(e.categoryId) : undefined, !!prev && !prev.has(e.id)));
    seenIds.current = new Set(events.map((e) => e.id));
    return list;
  }, [events, catById, hiddenCats, query]);

  const api = () => calRef.current?.getApi();

  const onDatesSet = useCallback(
    (arg: DatesSetArg) => {
      setTitle(capitalize(arg.view.title));
      setRangeStart(arg.view.currentStart);
      setView(arg.view.type as ViewId);
      if (!reduceMotion && shellRef.current) {
        void animate(shellRef.current, { opacity: [0.55, 1], y: [6, 0] }, { duration: 0.28, ease: [0.22, 1, 0.36, 1] });
      }
    },
    [reduceMotion],
  );

  async function persistMove(arg: EventDropArg | EventResizeDoneArg) {
    const ev = arg.event;
    if (!ev.start) return arg.revert();
    const start = ev.start;
    const end = ev.end ?? (ev.allDay ? addLocalDays(start, 1) : new Date(start.getTime() + 60 * 60000));
    const original = events.find((e) => e.id === ev.id);
    try {
      await update.mutateAsync({
        id: ev.id,
        patch: { start: start.toISOString(), end: end.toISOString(), allDay: ev.allDay },
      });
      if (original) {
        const clashes = findConflicts({ id: ev.id, start, end, allDay: ev.allDay }, events);
        if (clashes.length) toast(`Ahora se solapa con «${clashes[0]?.title}»`, 'warning');
      }
    } catch {
      arg.revert();
    }
  }

  function onSelect(arg: DateSelectArg) {
    openEvent({ draft: { start: arg.start.toISOString(), end: arg.end.toISOString(), allDay: arg.allDay } });
    api()?.unselect();
  }

  function onDateClick(arg: DateClickArg) {
    // En pantallas táctiles, un toque crea el evento (el ratón ya usa la selección).
    if (!isCoarse) return;
    const end = arg.allDay ? addLocalDays(arg.date, 1) : new Date(arg.date.getTime() + profile.slotMinutes * 2 * 60000);
    openEvent({ draft: { start: arg.date.toISOString(), end: end.toISOString(), allDay: arg.allDay } });
  }

  function onEventClick(arg: EventClickArg) {
    const ev = events.find((e) => e.id === arg.event.id);
    if (ev) openEvent({ event: ev });
  }

  // Día de referencia para los huecos libres.
  const slotDay = useMemo(() => {
    if (view === 'timeGridDay') return rangeStart;
    const today = startOfLocalDay(now);
    const span = view === 'dayGridMonth' ? 31 : view === 'timeGrid3Day' ? 3 : 7;
    return today >= rangeStart && today < addLocalDays(rangeStart, span) ? today : rangeStart;
  }, [view, rangeStart, now]);

  const freeSlots = useMemo(() => freeSlotsForDay(events, slotDay, profile, now), [events, slotDay, profile, now]);

  const slotsList = (
    <div>
      <p className="mb-3 text-sm font-semibold">{capitalize(fmtDayLong(slotDay))}</p>
      {freeSlots.length === 0 ? (
        <p className="text-sm text-muted">No quedan huecos de 30 min o más entre {profile.wakeTime} y {profile.sleepTime}.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {freeSlots.map((s) => {
            const mins = Math.round((s.end.getTime() - s.start.getTime()) / 60000);
            return (
              <li key={s.start.toISOString()}>
                <button
                  type="button"
                  onClick={() => {
                    setSlotsOpen(false);
                    const end = new Date(s.start.getTime() + Math.min(mins, 60) * 60000);
                    openEvent({ draft: { start: s.start.toISOString(), end: end.toISOString() } });
                  }}
                  className="group flex w-full items-center justify-between rounded-xl border border-dashed border-mint-500/50 bg-mint-100/50 px-3 py-2.5 text-left text-sm transition-colors hover:bg-mint-100 dark:bg-mint-700/10 dark:hover:bg-mint-700/20"
                >
                  <span className="font-semibold">
                    {fmtTime(s.start)} – {fmtTime(s.end)}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-muted">
                    {formatMinutes(mins)}
                    <Plus className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">Calculado localmente con tu horario de {profile.wakeTime} a {profile.sleepTime}.</p>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom))] flex-col px-3 pt-4 sm:px-6 lg:h-dvh lg:py-6">
      {/* Cabecera */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="mr-auto flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Anterior" onClick={() => api()?.prev()}>
            <ChevronLeft className="size-5" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Siguiente" onClick={() => api()?.next()}>
            <ChevronRight className="size-5" />
          </Button>
          <h1 className="ml-1 text-lg font-extrabold tracking-tight sm:text-2xl">{title}</h1>
        </div>
        <Button variant="secondary" size="sm" onClick={() => api()?.today()}>
          Hoy
        </Button>
        <label className="relative">
          <span className="sr-only">Ir a una fecha</span>
          <CalendarSearch className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input
            type="date"
            aria-label="Ir a una fecha"
            onChange={(e) => e.target.value && api()?.gotoDate(e.target.value)}
            className="h-9 w-[9.5rem] rounded-xl border border-line bg-surface pl-8 pr-2 text-sm"
          />
        </label>
        <Button variant="soft" size="sm" onClick={() => setSlotsOpen(true)} className={isDesktop ? 'xl:hidden' : ''}>
          <Clock4 className="size-4" aria-hidden />
          Huecos
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div role="tablist" aria-label="Vista" className="flex gap-0.5 rounded-2xl bg-surface-2/70 p-1">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              onClick={() => api()?.changeView(v.id)}
              className={cn(
                'h-8 rounded-xl px-2.5 text-xs font-bold transition-colors sm:px-3',
                view === v.id ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:text-fg',
              )}
            >
              <span className="sm:hidden">{v.short}</span>
              <span className="hidden sm:inline">{v.label}</span>
            </button>
          ))}
        </div>
        <label className="relative min-w-36 flex-1 sm:max-w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <span className="sr-only">Buscar eventos</span>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar eventos"
            className="h-9 w-full rounded-xl border border-line bg-surface pl-9 pr-8 text-sm focus:border-lavender-400 focus:outline-none"
          />
          {query && (
            <button type="button" aria-label="Limpiar búsqueda" onClick={() => setQuery('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted">
              <X className="size-4" />
            </button>
          )}
        </label>
        <div className="-mx-1 flex max-w-full gap-1.5 overflow-x-auto px-1 scrollbar-none">
          {categories.map((c) => (
            <Chip
              key={c.id}
              color={c.color}
              active={!hiddenCats.has(c.id)}
              onClick={() =>
                setHiddenCats((s) => {
                  const n = new Set(s);
                  if (n.has(c.id)) n.delete(c.id);
                  else n.add(c.id);
                  return n;
                })
              }
            >
              {c.name}
            </Chip>
          ))}
        </div>
        <button
          type="button"
          onClick={() => updateProfile.mutate({ slotMinutes: profile.slotMinutes === 30 ? 15 : 30 })}
          className="h-8 rounded-full border border-line px-3 text-xs font-semibold text-muted hover:text-fg"
          title="Cambiar intervalo de la rejilla"
        >
          {profile.slotMinutes} min
        </button>
      </div>

      {error && (
        <div className="mb-3">
          <ErrorState message={(error as Error).message} onRetry={() => void refetch()} />
        </div>
      )}

      <div className="flex min-h-0 flex-1 gap-4">
        <div
          ref={shellRef}
          className={cn('kairos-calendar card relative min-h-0 flex-1 overflow-hidden p-1 sm:p-2', profile.slotMinutes === 15 && 'slots-15')}
        >
          {isLoading && (
            <div className="absolute inset-0 z-10 flex flex-col gap-3 bg-surface p-4">
              <Skeleton className="h-8 w-1/3" />
              <Skeleton className="flex-1" />
            </div>
          )}
          <FullCalendar
            ref={calRef}
            plugins={[timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin, rrulePlugin]}
            locale={esLocale}
            initialView={view}
            initialDate={params.get('date') ?? undefined}
            headerToolbar={false}
            views={{ timeGrid3Day: { type: 'timeGrid', duration: { days: 3 } } }}
            height="100%"
            firstDay={profile.weekStartsOn}
            slotDuration={profile.slotMinutes === 15 ? '00:15:00' : '00:30:00'}
            snapDuration="00:15:00"
            slotLabelInterval="01:00"
            slotLabelFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
            eventTimeFormat={{ hour: '2-digit', minute: '2-digit', hour12: false }}
            scrollTime={profile.wakeTime}
            nowIndicator
            allDayText="Todo el día"
            noEventsText="No hay eventos en este periodo"
            dayMaxEvents
            selectable
            selectMirror
            editable
            eventResizableFromStart
            longPressDelay={350}
            events={fcEvents}
            datesSet={onDatesSet}
            select={onSelect}
            dateClick={onDateClick}
            eventClick={onEventClick}
            eventDrop={(a) => void persistMove(a)}
            eventResize={(a) => void persistMove(a)}
          />
        </div>

        {isDesktop && (
          <aside className="card hidden w-72 shrink-0 overflow-y-auto p-5 xl:block">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-bold">
              <Clock4 className="size-4 text-accent" aria-hidden />
              Huecos disponibles
            </h2>
            {slotsList}
          </aside>
        )}
      </div>

      <Modal open={slotsOpen} onClose={() => setSlotsOpen(false)} title="Huecos disponibles">
        {slotsList}
      </Modal>

      <span className="sr-only" aria-live="polite">
        {title} · {toDateKey(rangeStart)}
      </span>
    </div>
  );
}
