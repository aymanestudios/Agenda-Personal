-- =====================================================================
-- Kairos · Migración inicial (Fase 1)
-- Esquema multiusuario con Row Level Security en todas las tablas.
-- Las tablas de fases futuras se crean ya para fijar el modelo de datos.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- Tipos ----------
create type public.priority as enum ('low', 'medium', 'high', 'urgent');
create type public.task_status as enum ('pending', 'in_progress', 'completed', 'postponed', 'cancelled');
create type public.event_status as enum ('confirmed', 'tentative', 'cancelled');
create type public.event_flexibility as enum ('fixed', 'flexible');
create type public.preference_source as enum ('explicit', 'inferred');
create type public.action_status as enum ('proposed', 'applied', 'undone', 'failed', 'rejected');

-- ---------- Utilidades ----------
create or replace function public.set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- Valida que un identificador sea una zona horaria IANA conocida por PostgreSQL.
create or replace function public.is_valid_timezone(tz text)
returns boolean language sql stable as $$
  select exists (select 1 from pg_timezone_names where name = tz);
$$;

-- =====================================================================
-- profiles: 1 fila por usuario (id = auth.users.id)
-- =====================================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text check (char_length(display_name) <= 60),
  timezone text not null default 'Europe/Madrid' check (public.is_valid_timezone(timezone)),
  wake_time time not null default '07:30',
  sleep_time time not null default '23:30',
  week_starts_on smallint not null default 1 check (week_starts_on in (0, 1)),
  slot_minutes smallint not null default 30 check (slot_minutes in (15, 30)),
  onboarding_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- =====================================================================
-- user_preferences: memoria personal (Fase 4). Distingue explícitas e inferidas.
-- =====================================================================
create table public.user_preferences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null check (char_length(key) between 1 and 80),
  value jsonb not null,
  source public.preference_source not null default 'explicit',
  -- Una inferencia no se convierte en regla hasta que el usuario la confirma.
  confirmed boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, key)
);

-- =====================================================================
-- categories
-- =====================================================================
create table public.categories (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  icon text,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, name)
);
create index categories_user_idx on public.categories (user_id, position);

-- =====================================================================
-- tasks
-- =====================================================================
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  notes text check (char_length(notes) <= 10000),
  due_date date,
  priority public.priority not null default 'medium',
  status public.task_status not null default 'pending',
  category_id uuid references public.categories (id) on delete set null,
  tags text[] not null default '{}',
  estimated_minutes integer check (estimated_minutes between 1 and 10080),
  recurrence_rule text check (char_length(recurrence_rule) <= 200),
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint tasks_completed_consistency check ((status = 'completed') = (completed_at is not null))
);
create index tasks_user_due_idx on public.tasks (user_id, due_date) where status <> 'cancelled';
create index tasks_user_status_idx on public.tasks (user_id, status);

create table public.subtasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 300),
  done boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index subtasks_task_idx on public.subtasks (task_id, position);

-- =====================================================================
-- events
-- =====================================================================
create table public.events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 200),
  description text check (char_length(description) <= 5000),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  all_day boolean not null default false,
  category_id uuid references public.categories (id) on delete set null,
  color text check (color ~ '^#[0-9A-Fa-f]{6}$'),
  priority public.priority not null default 'medium',
  location text check (char_length(location) <= 300),
  reminder_offsets integer[] not null default '{}' check (cardinality(reminder_offsets) <= 5),
  recurrence_rule text check (char_length(recurrence_rule) <= 200),
  recurrence_until date,
  -- Zona en la que se creó (las recurrencias se expanden en hora local de esta zona).
  timezone text not null default 'Europe/Madrid' check (public.is_valid_timezone(timezone)),
  status public.event_status not null default 'confirmed',
  flexibility public.event_flexibility not null default 'fixed',
  task_id uuid references public.tasks (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_time_order check (ends_at > starts_at)
);
create index events_user_start_idx on public.events (user_id, starts_at);
create index events_user_recurring_idx on public.events (user_id) where recurrence_rule is not null;
create index events_task_idx on public.events (task_id) where task_id is not null;

-- Excepciones de series recurrentes: ocurrencias canceladas o modificadas (editor de series: fase posterior).
create table public.event_recurrences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id uuid not null references public.events (id) on delete cascade,
  original_start timestamptz not null,
  is_cancelled boolean not null default false,
  override_start timestamptz,
  override_end timestamptz,
  override_title text,
  created_at timestamptz not null default now(),
  unique (event_id, original_start),
  constraint event_recurrences_override check (override_end is null or override_start is null or override_end > override_start)
);

-- Bloques de trabajo de una tarea (p. ej. 5 h de estudio en 5 bloques). Un bloque = un evento.
create table public.task_time_blocks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid not null references public.tasks (id) on delete cascade,
  event_id uuid references public.events (id) on delete set null,
  planned_minutes integer not null check (planned_minutes > 0),
  completed boolean not null default false,
  created_at timestamptz not null default now()
);
create index task_time_blocks_task_idx on public.task_time_blocks (task_id);

-- Recordatorios materializados (los genera el servidor en la Fase 4 a partir de reminder_offsets / fechas límite).
create table public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  event_id uuid references public.events (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete cascade,
  remind_at timestamptz not null,
  channel text not null default 'push' check (channel in ('push', 'in_app')),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint reminders_target check (event_id is not null or task_id is not null)
);
create index reminders_due_idx on public.reminders (remind_at) where sent_at is null;

-- =====================================================================
-- Fases 2–5 (estructura preparada)
-- =====================================================================
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text check (char_length(title) <= 200),
  content text not null default '' check (char_length(content) <= 50000),
  tags text[] not null default '{}',
  is_favorite boolean not null default false,
  archived_at timestamptz,
  task_id uuid references public.tasks (id) on delete set null,
  event_id uuid references public.events (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_user_idx on public.notes (user_id, updated_at desc);

create table public.focus_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  task_id uuid references public.tasks (id) on delete set null,
  started_at timestamptz not null,
  ended_at timestamptz,
  planned_minutes integer check (planned_minutes > 0),
  -- Tiempo realmente trabajado (separado del planificado).
  worked_seconds integer not null default 0 check (worked_seconds >= 0),
  technique text check (technique in ('free', 'pomodoro')),
  created_at timestamptz not null default now()
);
create index focus_sessions_user_idx on public.focus_sessions (user_id, started_at desc);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text,
  summary text, -- resumen para no reenviar todo el historial
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.conversation_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant', 'tool')),
  content jsonb not null,
  created_at timestamptz not null default now()
);
create index conversation_messages_conv_idx on public.conversation_messages (conversation_id, created_at);

-- Historial de acciones de la IA (y base para deshacer).
create table public.assistant_actions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  tool_name text not null,
  input jsonb not null,
  result jsonb,
  -- Estado previo de lo modificado, para poder deshacer.
  undo_payload jsonb,
  status public.action_status not null default 'proposed',
  idempotency_key text,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);
create index assistant_actions_user_idx on public.assistant_actions (user_id, created_at desc);

create table public.weekly_plans (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  week_start date not null,
  request text,
  proposal jsonb not null,
  status text not null default 'draft' check (status in ('draft', 'applied', 'discarded')),
  applied_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);

create table public.ai_usage (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  model text not null,
  tier text not null check (tier in ('fast', 'balanced', 'advanced')),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cost_usd numeric(10, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index ai_usage_user_month_idx on public.ai_usage (user_id, created_at desc);

-- ---------- Triggers updated_at ----------
do $$
declare t text;
begin
  foreach t in array array['profiles','user_preferences','categories','tasks','events','notes','conversations'] loop
    execute format('create trigger %I_updated_at before update on public.%I for each row execute function public.set_updated_at()', t, t);
  end loop;
end $$;

-- =====================================================================
-- Integridad de propiedad: una fila nunca puede apuntar a recursos de otro usuario
-- =====================================================================
create or replace function public.assert_same_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name in ('tasks', 'events') and new.category_id is not null then
    if not exists (select 1 from public.categories c where c.id = new.category_id and c.user_id = new.user_id) then
      raise exception 'category_id no pertenece al usuario';
    end if;
  end if;
  if tg_table_name = 'events' and new.task_id is not null then
    if not exists (select 1 from public.tasks t where t.id = new.task_id and t.user_id = new.user_id) then
      raise exception 'task_id no pertenece al usuario';
    end if;
  end if;
  if tg_table_name = 'subtasks' then
    if not exists (select 1 from public.tasks t where t.id = new.task_id and t.user_id = new.user_id) then
      raise exception 'task_id no pertenece al usuario';
    end if;
  end if;
  return new;
end $$;

create trigger tasks_owner before insert or update on public.tasks for each row execute function public.assert_same_owner();
create trigger events_owner before insert or update on public.events for each row execute function public.assert_same_owner();
create trigger subtasks_owner before insert or update on public.subtasks for each row execute function public.assert_same_owner();

-- =====================================================================
-- Alta de usuario: crea su perfil y categorías iniciales
-- =====================================================================
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare tz text := coalesce(new.raw_user_meta_data ->> 'timezone', 'Europe/Madrid');
begin
  if not public.is_valid_timezone(tz) then tz := 'Europe/Madrid'; end if;
  insert into public.profiles (id, timezone) values (new.id, tz);
  insert into public.categories (user_id, name, color, icon, position) values
    (new.id, 'Estudios', '#8174E8', 'graduation-cap', 0),
    (new.id, 'Trabajo',  '#52C5AB', 'briefcase',      1),
    (new.id, 'Personal', '#F4B878', 'heart',          2),
    (new.id, 'Deporte',  '#EC7D8D', 'dumbbell',       3),
    (new.id, 'Ocio',     '#F6D779', 'sparkles',       4);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- =====================================================================
-- Row Level Security: cada usuario solo ve y modifica lo suyo
-- =====================================================================
alter table public.profiles enable row level security;
create policy "profiles: leer el propio" on public.profiles for select using (id = auth.uid());
create policy "profiles: actualizar el propio" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array[
    'user_preferences','categories','tasks','subtasks','events','event_recurrences','task_time_blocks',
    'reminders','notes','focus_sessions','conversations','conversation_messages','weekly_plans','push_subscriptions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "%s: propietario" on public.%I for all using (user_id = auth.uid()) with check (user_id = auth.uid())', t, t);
  end loop;
end $$;

-- assistant_actions y ai_usage: el cliente solo puede leer. Escriben las Edge Functions (service role).
alter table public.assistant_actions enable row level security;
create policy "assistant_actions: leer las propias" on public.assistant_actions for select using (user_id = auth.uid());
alter table public.ai_usage enable row level security;
create policy "ai_usage: leer el propio" on public.ai_usage for select using (user_id = auth.uid());
