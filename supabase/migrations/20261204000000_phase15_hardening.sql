-- =====================================================================
-- Kairos · Fase 1.5: estabilización y preparación para la IA
-- Solo añade o reemplaza objetos; no borra datos.
-- =====================================================================

-- ---------- 1. Zonas horarias sin valor fijo de Europe/Madrid ----------

-- Validación barata (antes consultaba pg_timezone_names en cada escritura).
create or replace function public.is_valid_timezone(tz text)
returns boolean language plpgsql immutable as $$
begin
  if tz is null or tz = '' then return false; end if;
  perform now() at time zone tz;
  return true;
exception when others then
  return false;
end $$;

alter table public.profiles alter column timezone set default 'UTC';
-- Cada evento guarda la zona en la que se creó; el cliente siempre la envía.
alter table public.events alter column timezone drop default;

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare tz text := new.raw_user_meta_data ->> 'timezone';
begin
  if not public.is_valid_timezone(tz) then tz := 'UTC'; end if;
  insert into public.profiles (id, timezone) values (new.id, tz);
  insert into public.categories (user_id, name, color, icon, position) values
    (new.id, 'Estudios', '#8174E8', 'graduation-cap', 0),
    (new.id, 'Trabajo',  '#52C5AB', 'briefcase',      1),
    (new.id, 'Personal', '#F4B878', 'heart',          2),
    (new.id, 'Deporte',  '#EC7D8D', 'dumbbell',       3),
    (new.id, 'Ocio',     '#F6D779', 'sparkles',       4);
  return new;
end $$;

-- Eventos de día completo: fecha flotante a medianoche UTC (no se desplazan al cambiar de zona).
alter table public.events drop constraint if exists events_all_day_floating;
alter table public.events add constraint events_all_day_floating check (
  not all_day or (
    starts_at = date_trunc('day', starts_at at time zone 'UTC') at time zone 'UTC'
    and ends_at = date_trunc('day', ends_at at time zone 'UTC') at time zone 'UTC'
  )
);

-- ---------- 1b. Corrección: trigger de propiedad ----------
-- La versión inicial evaluaba `new.task_id` también en la tabla tasks (que no tiene esa columna)
-- porque PL/pgSQL no corta los AND: cualquier INSERT en tasks fallaba. Se separan las ramas.
create or replace function public.assert_same_owner()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name in ('tasks', 'events') then
    if new.category_id is not null and not exists (
      select 1 from public.categories c where c.id = new.category_id and c.user_id = new.user_id
    ) then
      raise exception 'category_id no pertenece al usuario';
    end if;
  end if;
  if tg_table_name in ('events', 'subtasks') then
    if new.task_id is not null and not exists (
      select 1 from public.tasks t where t.id = new.task_id and t.user_id = new.user_id
    ) then
      raise exception 'task_id no pertenece al usuario';
    end if;
  end if;
  return new;
end $$;

-- ---------- 2. Tareas recurrentes idempotentes ----------

alter table public.tasks add column if not exists series_id uuid;
-- Una sola repetición por serie y fecha, aunque dos dispositivos completen a la vez.
-- (Los NULL son distintos entre sí: no afecta a tareas no recurrentes.)
alter table public.tasks drop constraint if exists tasks_series_due_unique;
alter table public.tasks add constraint tasks_series_due_unique unique (user_id, series_id, due_date);
alter table public.tasks drop constraint if exists tasks_recurring_has_series;
alter table public.tasks add constraint tasks_recurring_has_series check (recurrence_rule is null or series_id is not null);

-- ---------- 3. Guardado atómico de tareas + subtareas ----------
-- SECURITY INVOKER: se ejecuta con los permisos del usuario, así que RLS sigue aplicando.
-- Todo el cuerpo es una única transacción: si algo falla, no queda nada a medias.
create or replace function public.save_task(
  p_id uuid,
  p_task jsonb,
  p_subtasks jsonb default null,
  p_create boolean default false
) returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'No autenticado' using errcode = '28000';
  end if;
  if p_subtasks is not null and jsonb_typeof(p_subtasks) <> 'array' then
    raise exception 'subtasks debe ser una lista' using errcode = '22023';
  end if;
  if p_subtasks is not null and jsonb_array_length(p_subtasks) > 100 then
    raise exception 'Demasiadas subtareas' using errcode = '22023';
  end if;

  if p_create then
    insert into public.tasks (
      id, user_id, title, notes, due_date, priority, status, category_id, tags,
      estimated_minutes, recurrence_rule, series_id, completed_at
    ) values (
      coalesce(p_id, gen_random_uuid()),
      v_uid,
      p_task ->> 'title',
      p_task ->> 'notes',
      (p_task ->> 'due_date')::date,
      coalesce((p_task ->> 'priority')::public.priority, 'medium'),
      coalesce((p_task ->> 'status')::public.task_status, 'pending'),
      (p_task ->> 'category_id')::uuid,
      coalesce(array(select jsonb_array_elements_text(coalesce(p_task -> 'tags', '[]'::jsonb))), '{}'),
      (p_task ->> 'estimated_minutes')::integer,
      p_task ->> 'recurrence_rule',
      (p_task ->> 'series_id')::uuid,
      (p_task ->> 'completed_at')::timestamptz
    )
    on conflict do nothing
    returning id into v_id;

    if v_id is null then
      -- Ya existía (mismo id reenviado o misma repetición de la serie): idempotente.
      select t.id into v_id from public.tasks t
      where t.user_id = v_uid
        and (t.id = p_id or (t.series_id = (p_task ->> 'series_id')::uuid and t.due_date = (p_task ->> 'due_date')::date))
      limit 1;
      if v_id is null then
        raise exception 'Conflicto al crear la tarea' using errcode = '23505';
      end if;
      return jsonb_build_object('id', v_id, 'created', false);
    end if;
  else
    update public.tasks t set
      title             = case when p_task ? 'title' then p_task ->> 'title' else t.title end,
      notes             = case when p_task ? 'notes' then p_task ->> 'notes' else t.notes end,
      due_date          = case when p_task ? 'due_date' then (p_task ->> 'due_date')::date else t.due_date end,
      priority          = case when p_task ? 'priority' then (p_task ->> 'priority')::public.priority else t.priority end,
      status            = case when p_task ? 'status' then (p_task ->> 'status')::public.task_status else t.status end,
      category_id       = case when p_task ? 'category_id' then (p_task ->> 'category_id')::uuid else t.category_id end,
      tags              = case when p_task ? 'tags' then array(select jsonb_array_elements_text(p_task -> 'tags')) else t.tags end,
      estimated_minutes = case when p_task ? 'estimated_minutes' then (p_task ->> 'estimated_minutes')::integer else t.estimated_minutes end,
      recurrence_rule   = case when p_task ? 'recurrence_rule' then p_task ->> 'recurrence_rule' else t.recurrence_rule end,
      series_id         = case when p_task ? 'series_id' then (p_task ->> 'series_id')::uuid else t.series_id end,
      completed_at      = case when p_task ? 'completed_at' then (p_task ->> 'completed_at')::timestamptz else t.completed_at end
    where t.id = p_id and t.user_id = v_uid
    returning t.id into v_id;

    if v_id is null then
      raise exception 'Tarea no encontrada' using errcode = 'P0002';
    end if;
  end if;

  if p_subtasks is not null then
    delete from public.subtasks where task_id = v_id;
    insert into public.subtasks (id, user_id, task_id, title, done, position)
    select coalesce((s ->> 'id')::uuid, gen_random_uuid()), v_uid, v_id, s ->> 'title',
           coalesce((s ->> 'done')::boolean, false), (ord - 1)::integer
    from jsonb_array_elements(p_subtasks) with ordinality as x(s, ord);
  end if;

  return jsonb_build_object('id', v_id, 'created', p_create);
end $$;

revoke all on function public.save_task(uuid, jsonb, jsonb, boolean) from public, anon;
grant execute on function public.save_task(uuid, jsonb, jsonb, boolean) to authenticated;

-- ---------- 4. Índices para consultas por rango ----------
create index if not exists events_user_end_idx on public.events (user_id, ends_at);
create index if not exists events_user_series_until_idx on public.events (user_id, recurrence_until)
  where recurrence_rule is not null;
create index if not exists tasks_series_idx on public.tasks (user_id, series_id) where series_id is not null;

-- Recordatorios materializados: una fila por ocurrencia y antelación (programación idempotente, Fase 4).
alter table public.reminders add column if not exists occurrence_start timestamptz;
create unique index if not exists reminders_unique_fire on public.reminders (event_id, occurrence_start, remind_at)
  where event_id is not null;

-- ---------- 5. Rate limiting persistente (válido para funciones serverless) ----------
create table if not exists public.rate_limits (
  user_id uuid not null references auth.users (id) on delete cascade,
  bucket text not null check (char_length(bucket) between 1 and 60),
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (user_id, bucket, window_start)
);
alter table public.rate_limits enable row level security; -- sin políticas: solo vía la función

-- Devuelve true si se permite la petición. Atómico (INSERT … ON CONFLICT … UPDATE).
create or replace function public.check_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_window timestamptz;
  v_hits integer;
begin
  if v_uid is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  if p_limit < 1 or p_window_seconds < 1 or p_window_seconds > 86400 then
    raise exception 'Parámetros de límite no válidos' using errcode = '22023';
  end if;
  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limits as r (user_id, bucket, window_start, hits)
  values (v_uid, p_bucket, v_window, 1)
  on conflict (user_id, bucket, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  -- Limpieza oportunista de ventanas antiguas del propio usuario.
  delete from public.rate_limits where user_id = v_uid and window_start < now() - interval '2 days';
  return v_hits <= p_limit;
end $$;
revoke all on function public.check_rate_limit(text, integer, integer) from public, anon;
grant execute on function public.check_rate_limit(text, integer, integer) to authenticated;

-- ---------- 6. Registro de operaciones importantes (sin contenido privado) ----------
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  entity text not null,
  entity_id uuid,
  created_at timestamptz not null default now()
);
create index if not exists audit_log_user_idx on public.audit_log (user_id, created_at desc);
alter table public.audit_log enable row level security;
drop policy if exists "audit_log: leer el propio" on public.audit_log;
create policy "audit_log: leer el propio" on public.audit_log for select using (user_id = auth.uid());

create or replace function public.log_delete()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- Solo metadatos: nunca títulos, notas ni descripciones.
  -- Si el borrado viene de eliminar la cuenta (o el usuario ya no existe), no se registra nada.
  if coalesce(current_setting('kairos.deleting_account', true), '') <> 'on'
     and exists (select 1 from auth.users u where u.id = old.user_id) then
    insert into public.audit_log (user_id, action, entity, entity_id) values (old.user_id, 'delete', tg_table_name, old.id);
  end if;
  return old;
end $$;

drop trigger if exists events_log_delete on public.events;
create trigger events_log_delete after delete on public.events for each row execute function public.log_delete();
drop trigger if exists tasks_log_delete on public.tasks;
create trigger tasks_log_delete after delete on public.tasks for each row execute function public.log_delete();

-- ---------- 7. Eliminación segura de la cuenta ----------
-- Solo puede borrar la cuenta del propio usuario autenticado (auth.uid()), nunca otra.
-- Requiere confirmación explícita y está limitada a 3 intentos por hora.
create or replace function public.delete_my_account(p_confirmation text)
returns void language plpgsql security definer set search_path = public, auth as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  if p_confirmation is distinct from 'ELIMINAR' then
    raise exception 'Confirmación incorrecta' using errcode = '22023';
  end if;
  if not public.check_rate_limit('delete_account', 3, 3600) then
    raise exception 'Demasiados intentos' using errcode = '54000';
  end if;
  perform set_config('kairos.deleting_account', 'on', true);
  -- ON DELETE CASCADE elimina perfil, eventos, tareas, notas, conversaciones, uso de IA…
  delete from auth.users where id = v_uid;
end $$;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

-- ---------- 8. Preparación de límites de consumo de IA (sin proveedor conectado) ----------
alter table public.profiles add column if not exists ai_enabled boolean not null default false;
alter table public.profiles add column if not exists ai_monthly_limit_usd numeric(8, 2)
  check (ai_monthly_limit_usd is null or ai_monthly_limit_usd >= 0);

-- Gasto del mes en curso (para que la Edge Function corte antes de llamar al proveedor).
create or replace function public.ai_spend_this_month()
returns numeric language sql stable security invoker set search_path = public as $$
  select coalesce(sum(cost_usd), 0) from public.ai_usage
  where user_id = auth.uid() and created_at >= date_trunc('month', now());
$$;
grant execute on function public.ai_spend_this_month() to authenticated;
