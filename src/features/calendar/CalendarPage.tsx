import { useCallback, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { animate, useReducedMotion } from 'motion/react';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import dayGridPlugin from '@fullcalendar/daygrid';
import listPlugin from '@fullcalendar/list';
import interactionPlugin, { type DateClickArg, type EventResizeDoneArg } from '@fullcalendar/interaction';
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
import {
  useCategories,
  useEventMutations,
  useEventsInRange,
  useProfileTz,
  useUpdateProfile,
} from '@/hooks/useData';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { useNow } from '@/hooks/useNow';
import { useUi } from '@/stores/uiStore';
import type { CalendarEvent, Category } from '@shared/types';
import { PALETTE } from '@shared/constants';
import { occurrencesBetween } from '@shared/time/recurrence';
import { addDaysToKey, allDayKeyToIso, diffDaysBetweenKeys, allDayIsoToKey } from '@shared/time/dateKeys';
import { dateKeyInZone, instantAt } from '@shared/time/zoned';
import { findConflicts } from '@shared/time/conflicts';
import { freeSlotsForDay, queryRangeForDays } from '@shared/time/agenda';
import { fmtKeyLong, fmtTime, capitalize } from '@/lib/time/format';
import { formatMinutes } from '@shared/time/duration';
import { onTabsKeyDown } from '@/lib/utils/a11y';
import { cn, tint } from '@/lib/utils/cn';
import { fcDateToKey, fromFcDate, toFcWall } from './fcTime';
import './calendar.css';

type ViewId = 'timeGridDay' | 'timeGrid3Day' | 'timeGridWeek' | 'dayGridMonth' | 'listWeek';

const VIEWS: Array<{ id: ViewId; label: string; short: string }> = [
  { id: 'timeGridDay', label: 'Día', short: 'D' },
  { id: 'timeGrid3Day', label: '3 días', short: '3D' },
  { id: 'timeGridWeek', label: 'Semana', short: 'S' },
  { id: 'dayGridMonth', label: 'Mes', short: 'M' },
  { id: 'listWeek', label: 'Agenda', short: 'A' },
];
const VIEW_IDS = VIEWS.map((v) => v.id);

/** Expande un evento en las ocurrencias visibles, ya convertidas a hora de reloj del perfil. */
function toFcEvents(e: CalendarEvent, cat: Category | undefined, from: Date, to: Date, tz: string, isNew: boolean): FcEventInput[] {
  const color = e.color ?? cat?.color ?? PALETTE.lavender;
  const recurring = !!e.recurrenceRule;
  const classNames = [
    e.flexibility === 'flexible' ? 'ev-flexible' : '',
    e.status === 'tentative' ? 'ev-tentative' : '',
    isNew ? 'ev-new' : '',
  ].filter(Boolean);
  const spanDays = e.allDay ? Math.max(1, diffDaysBetweenKeys(allDayIsoToKey(e.start), allDayIsoToKey(e.end))) : 0;

  return occurrencesBetween(e, from, to, tz).map((o) => ({
    id: recurring ? `${e.id}::${o.start.toISOString()}` : e.id,
    groupId: e.id,
    title: e.title,
    allDay: e.allDay,
    start: e.allDay ? o.dateKey : toFcWall(o.start, tz),
    end: e.allDay ? addDaysToKey(o.dateKey, spanDays) : toFcWall(o.end, tz),
    backgroundColor: tint(color, 24),
    borderColor: color,
    textColor: 'var(--app-fg)',
    classNames,
    // Las series se editan desde el diálogo para no romper la recurrencia al arrastrar.
    editable: !recurring,
    extendedProps: { eventId: e.id },
  }));
}

export default function CalendarPage() {
  const calRef = useRef<FullCalendar>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const isDesktop = useMediaQuery('(min-width: 1024px)');
  const isCoarse = useMediaQuery('(pointer: coarse)');
  const [params] = useSearchParams();
  const now = useNow(60_000);

  const { profile, tz } = useProfileTz();
  const todayKey = dateKeyInZone(now, tz);
  const { data: categories = [] } = useCategories();
  const updateProfile = useUpdateProfile();
  const { update } = useEventMutations();
  const openEvent = useUi((s) => s.openEvent);
  const toast = useUi((s) => s.toast);
  const recentEventIds = useUi((s) => s.recentEventIds);

  const [title, setTitle] = useState('');
  const [view, setView] = useState<ViewId>(isDesktop ? 'timeGridWeek' : 'timeGrid3Day');
  const [visible, setVisible] = useState(() => {
    const start = params.get('date') ?? todayKey;
    return { startKey: start, endKey: addDaysToKey(start, 7) };
  });
  const [query, setQuery] = useState('');
  const [hiddenCats, setHiddenCats] = useState<Set<string>>(new Set());
  const [slotsOpen, setSlotsOpen] = useState(false);

  // Solo se piden los eventos del intervalo visible (± 1 día de margen por zonas horarias).
  const range = useMemo(() => queryRangeForDays(visible.startKey, visible.endKey, tz, 1), [visible, tz]);
  const { data: events = [], isLoading, isFetching, error, refetch } = useEventsInRange(range.from, range.to);

  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const fcEvents = useMemo(() => {
    const from = new Date(range.from);
    const to = new Date(range.to);
    const q = query.trim().toLowerCase();
    return events
      .filter((e) => e.status !== 'cancelled')
      .filter((e) => !(e.categoryId && hiddenCats.has(e.categoryId)))
      .filter(
        (e) =>
          !q ||
          e.title.toLowerCase().includes(q) ||
          (e.description ?? '').toLowerCase().includes(q) ||
          (e.location ?? '').toLowerCase().includes(q),
      )
      .flatMap((e) =>
        toFcEvents(e, e.categoryId ? catById.get(e.categoryId) : undefined, from, to, tz, e.id in recentEventIds),
      );
  }, [events, catById, hiddenCats, query, range, tz, recentEventIds]);

  const api = () => calRef.current?.getApi();

  const onDatesSet = useCallback(
    (arg: DatesSetArg) => {
      setTitle(capitalize(arg.view.title));
      setView(arg.view.type as ViewId);
      setVisible({ startKey: fcDateToKey(arg.view.activeStart), endKey: fcDateToKey(arg.view.activeEnd) });
      if (!reduceMotion && shellRef.current) {
        void animate(shellRef.current, { opacity: [0.55, 1], y: [6, 0] }, { duration: 0.28, ease: [0.22, 1, 0.36, 1] });
      }
    },
    [reduceMotion],
  );

  async function persistMove(arg: EventDropArg | EventResizeDoneArg) {
    const ev = arg.event;
    const eventId = (ev.extendedProps.eventId as string | undefined) ?? ev.id;
    if (!ev.start) return arg.revert();
    let patch: Pick<CalendarEvent, 'start' | 'end' | 'allDay'> & { timezone?: string };
    let start: Date;
    let end: Date;
    if (ev.allDay) {
      const sk = fcDateToKey(ev.start);
      const ek = ev.end ? fcDateToKey(ev.end) : addDaysToKey(sk, 1);
      patch = { start: allDayKeyToIso(sk), end: allDayKeyToIso(ek), allDay: true };
      start = new Date(patch.start);
      end = new Date(patch.end);
    } else {
      start = fromFcDate(ev.start, tz);
      end = ev.end ? fromFcDate(ev.end, tz) : new Date(start.getTime() + 60 * 60000);
      patch = { start: start.toISOString(), end: end.toISOString(), allDay: false, timezone: tz };
    }
    try {
      await update.mutateAsync({ id: eventId, patch });
      const clashes = findConflicts({ id: eventId, start, end, allDay: ev.allDay }, events, tz);
      if (clashes.length) toast(`Ahora se solapa con «${clashes[0]?.title}»`, 'warning');
    } catch {
      arg.revert();
    }
  }

  function draftFromFc(start: Date, end: Date, allDay: boolean) {
    return allDay
      ? { allDay: true, start: allDayKeyToIso(fcDateToKey(start)), end: allDayKeyToIso(fcDateToKey(end)) }
      : { allDay: false, start: fromFcDate(start, tz).toISOString(), end: fromFcDate(end, tz).toISOString() };
  }

  function onSelect(arg: DateSelectArg) {
    openEvent({ draft: draftFromFc(arg.start, arg.end, arg.allDay) });
    api()?.unselect();
  }

  function onDateClick(arg: DateClickArg) {
    // En pantallas táctiles, un toque crea el evento (el ratón ya usa la selección).
    if (!isCoarse) return;
    const end = arg.allDay
      ? new Date(arg.date.getTime() + 86_400_000)
      : new Date(arg.date.getTime() + profile.slotMinutes * 2 * 60000);
    openEvent({ draft: draftFromFc(arg.date, end, arg.allDay) });
  }

  function onEventClick(arg: EventClickArg) {
    const eventId = (arg.event.extendedProps.eventId as string | undefined) ?? arg.event.id;
    const ev = events.find((e) => e.id === eventId);
    if (ev) openEvent({ event: ev });
  }

  // Día de referencia para los huecos libres: hoy si está a la vista; si no, el primer día visible.
  const slotDay = view === 'timeGridDay' || todayKey < visible.startKey || todayKey >= visible.endKey ? visible.startKey : todayKey;
  const freeSlots = useMemo(() => freeSlotsForDay(events, slotDay, profile, tz, now), [events, slotDay, profile, tz, now]);

  function createInView() {
    if (slotDay === todayKey) return openEvent();
    const start = instantAt(slotDay, profile.wakeTime, tz);
    openEvent({ draft: { start: start.toISOString(), end: new Date(start.getTime() + 3_600_000).toISOString() } });
  }

  const slotsList = (
    <div>
      <p className="mb-3 text-sm font-semibold">{capitalize(fmtKeyLong(slotDay))}</p>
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
                  className="group flex min-h-11 w-full items-center justify-between rounded-xl border border-dashed border-mint-500/50 bg-mint-100/50 px-3 py-2.5 text-left text-sm transition-colors hover:bg-mint-100 dark:bg-mint-700/10 dark:hover:bg-mint-700/20"
                >
                  <span className="font-semibold">
                    {fmtTime(s.start, tz)} – {fmtTime(s.end, tz)}
                  </span>
                  <span className="flex items-center gap-1 text-xs text-muted">
                    {formatMinutes(mins)}
                    <Plus className="size-3.5 opacity-60 transition-opacity group-hover:opacity-100" aria-hidden />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted">
        Calculado en tu dispositivo con tu horario ({profile.wakeTime}–{profile.sleepTime}, {tz}).
      </p>
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-5.5rem-env(safe-area-inset-bottom))] flex-col px-3 pt-4 sm:px-6 lg:h-dvh lg:py-6">
      {/* Cabecera */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="mr-auto flex min-w-0 items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Anterior" onClick={() => api()?.prev()}>
            <ChevronLeft className="size-5" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Siguiente" onClick={() => api()?.next()}>
            <ChevronRight className="size-5" />
          </Button>
          <h1 className="ml-1 truncate text-lg font-extrabold tracking-tight sm:text-2xl">{title}</h1>
          {isFetching && !isLoading && <span className="ml-2 size-2 animate-pulse rounded-full bg-lavender-400" aria-label="Actualizando" />}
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
        <Button variant="soft" size="sm" onClick={() => setSlotsOpen(true)} className="xl:hidden">
          <Clock4 className="size-4" aria-hidden />
          Huecos
        </Button>
        {/* En móvil el botón flotante se oculta aquí para no tapar la rejilla: este lo sustituye. */}
        <Button size="sm" onClick={createInView} className="lg:hidden" aria-label="Nuevo evento">
          <Plus className="size-4" aria-hidden />
          Nuevo
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div
          role="tablist"
          aria-label="Vista"
          className="flex gap-0.5 rounded-2xl bg-surface-2/70 p-1"
          onKeyDown={(e) => onTabsKeyDown(e, VIEW_IDS, view, (id) => api()?.changeView(id))}
        >
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              tabIndex={view === v.id ? 0 : -1}
              onClick={() => api()?.changeView(v.id)}
              className={cn(
                'h-9 rounded-xl px-2.5 text-xs font-bold transition-colors sm:px-3',
                view === v.id ? 'bg-surface text-fg shadow-soft' : 'text-muted hover:text-fg',
              )}
            >
              <span className="sm:hidden" aria-hidden>
                {v.short}
              </span>
              <span className="sr-only sm:not-sr-only">{v.label}</span>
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
            <button type="button" aria-label="Limpiar búsqueda" onClick={() => setQuery('')} className="absolute right-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center text-muted">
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
            plugins={[timeGridPlugin, dayGridPlugin, listPlugin, interactionPlugin]}
            locale={esLocale}
            // Ver fcTime.ts: hora de reloj del perfil presentada como UTC.
            timeZone="UTC"
            now={() => toFcWall(new Date(), tz)}
            initialView={view}
            initialDate={params.get('date') ?? todayKey}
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
    </div>
  );
}
