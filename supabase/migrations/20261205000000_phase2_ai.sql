-- =====================================================================
-- Kairos · Fase 2: asistente IA
-- Solo añade objetos; no borra datos. Las Edge Functions actúan COMO EL USUARIO (JWT):
-- RLS aplica siempre y nunca se usa la service role para datos personales.
-- =====================================================================

-- ---------- 1. Consumo de IA ----------
alter table public.ai_usage add column if not exists cache_write_tokens integer not null default 0;
alter table public.ai_usage add column if not exists operation text not null default 'chat';
alter table public.ai_usage add column if not exists request_id uuid;
alter table public.ai_usage drop constraint if exists ai_usage_non_negative;
alter table public.ai_usage add constraint ai_usage_non_negative check (
  input_tokens >= 0 and output_tokens >= 0 and cache_read_tokens >= 0 and cache_write_tokens >= 0
  and cost_usd >= 0 and char_length(operation) <= 40
);
create index if not exists ai_usage_user_request_idx on public.ai_usage (user_id, request_id);

-- El servidor registra el consumo con esta función (el usuario sale del JWT, nunca de los argumentos).
create or replace function public.ai_record_usage(
  p_model text, p_tier text, p_operation text,
  p_input integer, p_output integer, p_cache_read integer, p_cache_write integer,
  p_cost numeric, p_request_id uuid
) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  insert into public.ai_usage (user_id, model, tier, operation, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, request_id)
  values (auth.uid(), left(p_model, 80), p_tier, left(coalesce(p_operation, 'chat'), 40),
          greatest(p_input, 0), greatest(p_output, 0), greatest(p_cache_read, 0), greatest(p_cache_write, 0),
          greatest(coalesce(p_cost, 0), 0), p_request_id);
end $$;
revoke all on function public.ai_record_usage(text, text, text, integer, integer, integer, integer, numeric, uuid) from public, anon;
grant execute on function public.ai_record_usage(text, text, text, integer, integer, integer, integer, numeric, uuid) to authenticated;

-- Resumen para el panel de Ajustes (peticiones = request_id distintos; una petición puede hacer varias llamadas).
create or replace function public.ai_usage_summary()
returns jsonb language sql stable security invoker set search_path = public as $$
  with mine as (select * from public.ai_usage where user_id = auth.uid() and created_at >= date_trunc('month', now()))
  select jsonb_build_object(
    'todayRequests', (select count(distinct coalesce(request_id, id)) from mine where created_at >= date_trunc('day', now())),
    'monthRequests', (select count(distinct coalesce(request_id, id)) from mine),
    'inputTokens', (select coalesce(sum(input_tokens), 0) from mine),
    'outputTokens', (select coalesce(sum(output_tokens), 0) from mine),
    'cacheReadTokens', (select coalesce(sum(cache_read_tokens), 0) from mine),
    'cacheWriteTokens', (select coalesce(sum(cache_write_tokens), 0) from mine),
    'costUsd', (select coalesce(sum(cost_usd), 0) from mine),
    'lastModel', (select model from mine order by created_at desc limit 1),
    'byOperation', (select coalesce(jsonb_agg(jsonb_build_object('operation', operation, 'requests', n, 'costUsd', c)), '[]'::jsonb)
                    from (select operation, count(distinct coalesce(request_id, id)) n, sum(cost_usd) c from mine group by operation) x)
  );
$$;
grant execute on function public.ai_usage_summary() to authenticated;

-- Peticiones de hoy (para el límite diario).
create or replace function public.ai_requests_today()
returns integer language sql stable security invoker set search_path = public as $$
  select count(distinct coalesce(request_id, id))::integer from public.ai_usage
  where user_id = auth.uid() and created_at >= date_trunc('day', now());
$$;
grant execute on function public.ai_requests_today() to authenticated;

-- ---------- 2. Una petición de IA a la vez por usuario ----------
create table if not exists public.ai_inflight (
  user_id uuid primary key references auth.users (id) on delete cascade,
  request_id uuid not null,
  started_at timestamptz not null default now()
);
alter table public.ai_inflight enable row level security; -- sin políticas: solo vía funciones

create or replace function public.ai_begin(p_request_id uuid, p_stale_seconds integer default 120)
returns boolean language plpgsql security definer set search_path = public as $$
declare v_ok boolean;
begin
  if auth.uid() is null then raise exception 'No autenticado' using errcode = '28000'; end if;
  insert into public.ai_inflight as f (user_id, request_id, started_at) values (auth.uid(), p_request_id, now())
  on conflict (user_id) do update set request_id = excluded.request_id, started_at = now()
    where f.started_at < now() - make_interval(secs => p_stale_seconds) or f.request_id = excluded.request_id
  returning true into v_ok;
  return coalesce(v_ok, false);
end $$;

create or replace function public.ai_end(p_request_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.ai_inflight where user_id = auth.uid() and request_id = p_request_id;
$$;
revoke all on function public.ai_begin(uuid, integer) from public, anon;
revoke all on function public.ai_end(uuid) from public, anon;
grant execute on function public.ai_begin(uuid, integer) to authenticated;
grant execute on function public.ai_end(uuid) to authenticated;

-- ---------- 3. Acciones del asistente (propuestas, aplicadas, deshechas) ----------
alter table public.assistant_actions add column if not exists preview jsonb;
alter table public.assistant_actions add column if not exists conflict_signature text;
alter table public.assistant_actions add column if not exists expires_at timestamptz;
alter table public.assistant_actions add column if not exists updated_at timestamptz not null default now();
create index if not exists assistant_actions_conv_idx on public.assistant_actions (user_id, conversation_id, created_at desc);
drop trigger if exists assistant_actions_updated_at on public.assistant_actions;
create trigger assistant_actions_updated_at before update on public.assistant_actions
  for each row execute function public.set_updated_at();

-- El servidor (como el usuario) guarda y actualiza solo sus propias acciones. Borrar: no.
drop policy if exists "assistant_actions: crear las propias" on public.assistant_actions;
create policy "assistant_actions: crear las propias" on public.assistant_actions
  for insert with check (user_id = auth.uid());
drop policy if exists "assistant_actions: actualizar las propias" on public.assistant_actions;
create policy "assistant_actions: actualizar las propias" on public.assistant_actions
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- ---------- 4. Conversaciones ----------
-- Tablas y RLS ya existen (Fase 1). Mensaje con id del cliente = petición idempotente.
alter table public.conversation_messages add column if not exists cards jsonb;
create index if not exists conversations_user_updated_idx on public.conversations (user_id, updated_at desc);
alter table public.conversations drop constraint if exists conversations_title_len;
alter table public.conversations add constraint conversations_title_len check (title is null or char_length(title) <= 120);
alter table public.conversation_messages drop constraint if exists conversation_messages_size;
alter table public.conversation_messages add constraint conversation_messages_size check (pg_column_size(content) <= 65536);

-- ---------- 5. Preferencias: valor máximo razonable ----------
alter table public.user_preferences drop constraint if exists user_preferences_value_size;
alter table public.user_preferences add constraint user_preferences_value_size check (pg_column_size(value) <= 2048);
