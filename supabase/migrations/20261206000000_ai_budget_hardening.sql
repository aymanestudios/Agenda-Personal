-- =====================================================================
-- Kairos · Fase 2 (endurecimiento): presupuesto global, reserva atómica y consumo a prueba de manipulación
-- Solo toca objetos de IA. No borra datos de usuario.
--
-- Problema que corrige: ai_record_usage / ai_begin / ai_end eran ejecutables por CUALQUIER usuario
-- autenticado vía rpc(). Con un límite global, un usuario podría inflar el consumo ajeno compartido
-- (o saltarse límites). Ahora solo el servidor (service_role) puede registrar consumo y reservar cupo,
-- y lo hace en UNA función atómica (ai_gate) con bloqueo, así dos peticiones simultáneas no pueden
-- gastar más que el presupuesto.
-- =====================================================================

-- ---------- 1. Cerrar a los clientes lo que no deben tocar ----------
drop function if exists public.ai_record_usage(text, text, text, integer, integer, integer, integer, numeric, uuid);
drop function if exists public.ai_begin(uuid, integer);
drop function if exists public.ai_end(uuid);

revoke insert, update, delete, truncate on public.ai_usage from anon, authenticated;
revoke all on public.ai_inflight from anon, authenticated;
revoke all on public.rate_limits from anon, authenticated;

create index if not exists ai_usage_created_idx on public.ai_usage (created_at);
alter table public.ai_inflight add column if not exists reserved_usd numeric(10, 6) not null default 0
  check (reserved_usd >= 0);

-- ---------- 2. Puerta atómica: límites + reserva de cupo ----------
-- Devuelve {"ok":true,"allowanceUsd":x} o {"ok":false,"code":"..."}; códigos:
--   rate_limited · busy · daily_limit · budget_exceeded (usuario) · global_budget · global_daily
-- allowanceUsd = lo máximo que puede gastar ESTA petición (mín. entre el tope por petición y lo que
-- queda en el presupuesto del usuario, del mes global y del día global). Se reserva mientras dura.
create or replace function public.ai_gate(
  p_user uuid,
  p_request_id uuid,
  p_per_minute integer,
  p_daily_requests integer,
  p_user_limit_usd numeric,
  p_global_month_usd numeric,
  p_global_day_usd numeric,
  p_request_cap_usd numeric,
  p_min_usd numeric default 0.002,
  p_stale_seconds integer default 150
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_month timestamptz := date_trunc('month', now());
  v_day timestamptz := date_trunc('day', now());
  v_window timestamptz;
  v_hits integer;
  v_user_spent numeric;
  v_g_month numeric;
  v_g_day numeric;
  v_reserved numeric;
  v_requests integer;
  v_allow numeric;
begin
  if p_user is null or p_request_id is null or p_per_minute < 1 or p_daily_requests < 1
     or p_user_limit_usd is null or p_global_month_usd is null or p_global_day_usd is null
     or p_request_cap_usd is null or p_request_cap_usd <= 0 then
    raise exception 'Parámetros no válidos' using errcode = '22023';
  end if;
  -- Un solo bloqueo para toda la app: las comprobaciones y la reserva son indivisibles.
  perform pg_advisory_xact_lock(hashtext('kairos.ai_gate'));

  -- Las reservas de peticiones que murieron a medias caducan solas.
  delete from public.ai_inflight where started_at < now() - make_interval(secs => p_stale_seconds);

  -- Ritmo por minuto (cuenta también los intentos rechazados).
  v_window := to_timestamp(floor(extract(epoch from now()) / 60) * 60);
  insert into public.rate_limits as r (user_id, bucket, window_start, hits)
  values (p_user, 'ai_chat', v_window, 1)
  on conflict (user_id, bucket, window_start) do update set hits = r.hits + 1
  returning hits into v_hits;
  if v_hits > p_per_minute then return jsonb_build_object('ok', false, 'code', 'rate_limited'); end if;

  -- Una petición a la vez por usuario.
  if exists (select 1 from public.ai_inflight where user_id = p_user) then
    return jsonb_build_object('ok', false, 'code', 'busy');
  end if;

  select count(distinct coalesce(request_id, id)) into v_requests
    from public.ai_usage where user_id = p_user and created_at >= v_day;
  if v_requests >= p_daily_requests then return jsonb_build_object('ok', false, 'code', 'daily_limit'); end if;

  select coalesce(sum(cost_usd), 0) into v_user_spent from public.ai_usage where user_id = p_user and created_at >= v_month;
  select coalesce(sum(cost_usd), 0) into v_g_month from public.ai_usage where created_at >= v_month;
  select coalesce(sum(cost_usd), 0) into v_g_day from public.ai_usage where created_at >= v_day;
  select coalesce(sum(reserved_usd), 0) into v_reserved from public.ai_inflight;

  if p_user_limit_usd - v_user_spent < p_min_usd then return jsonb_build_object('ok', false, 'code', 'budget_exceeded'); end if;
  if p_global_month_usd - v_g_month - v_reserved < p_min_usd then return jsonb_build_object('ok', false, 'code', 'global_budget'); end if;
  if p_global_day_usd - v_g_day - v_reserved < p_min_usd then return jsonb_build_object('ok', false, 'code', 'global_daily'); end if;

  v_allow := least(
    p_request_cap_usd,
    p_user_limit_usd - v_user_spent,
    p_global_month_usd - v_g_month - v_reserved,
    p_global_day_usd - v_g_day - v_reserved
  );
  insert into public.ai_inflight (user_id, request_id, started_at, reserved_usd)
  values (p_user, p_request_id, now(), round(v_allow, 6));
  return jsonb_build_object('ok', true, 'allowanceUsd', round(v_allow, 6));
end $$;

-- ---------- 3. Registro de consumo y liberación (solo servidor) ----------
create or replace function public.ai_record_usage_svc(
  p_user uuid, p_model text, p_tier text, p_operation text,
  p_input integer, p_output integer, p_cache_read integer, p_cache_write integer,
  p_cost numeric, p_request_id uuid
) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then raise exception 'Parámetros no válidos' using errcode = '22023'; end if;
  insert into public.ai_usage (user_id, model, tier, operation, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, request_id)
  values (p_user, left(p_model, 80), p_tier, left(coalesce(p_operation, 'chat'), 40),
          greatest(coalesce(p_input, 0), 0), greatest(coalesce(p_output, 0), 0),
          greatest(coalesce(p_cache_read, 0), 0), greatest(coalesce(p_cache_write, 0), 0),
          greatest(coalesce(p_cost, 0), 0), p_request_id);
end $$;

create or replace function public.ai_end_svc(p_user uuid, p_request_id uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.ai_inflight where user_id = p_user and request_id = p_request_id;
$$;

-- Supabase concede EXECUTE por defecto a anon/authenticated en funciones nuevas: se retira de forma explícita.
revoke all on function public.ai_gate(uuid, uuid, integer, integer, numeric, numeric, numeric, numeric, numeric, integer) from public, anon, authenticated;
revoke all on function public.ai_record_usage_svc(uuid, text, text, text, integer, integer, integer, integer, numeric, uuid) from public, anon, authenticated;
revoke all on function public.ai_end_svc(uuid, uuid) from public, anon, authenticated;
grant execute on function public.ai_gate(uuid, uuid, integer, integer, numeric, numeric, numeric, numeric, numeric, integer) to service_role;
grant execute on function public.ai_record_usage_svc(uuid, text, text, text, integer, integer, integer, integer, numeric, uuid) to service_role;
grant execute on function public.ai_end_svc(uuid, uuid) to service_role;

-- ---------- 4. Acciones del asistente: historial íntegro ----------
-- Lo propuesto no se puede reescribir después y los estados solo avanzan:
-- proposed → applied | rejected | failed ; applied → undone | failed.
create or replace function public.assistant_actions_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.user_id is distinct from old.user_id
     or new.tool_name is distinct from old.tool_name
     or new.input is distinct from old.input
     or new.preview is distinct from old.preview
     or new.conflict_signature is distinct from old.conflict_signature
     or new.idempotency_key is distinct from old.idempotency_key
     or new.conversation_id is distinct from old.conversation_id
     or new.expires_at is distinct from old.expires_at
     or new.created_at is distinct from old.created_at then
    raise exception 'Una acción del asistente no se puede modificar' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (
       (old.status = 'proposed' and new.status in ('applied', 'rejected', 'failed'))
    or (old.status = 'applied' and new.status in ('undone', 'failed'))) then
    raise exception 'Transición de estado no válida (% → %)', old.status, new.status using errcode = '42501';
  end if;
  if (new.undo_payload is distinct from old.undo_payload or new.result is distinct from old.result)
     and not (old.status = 'proposed' and new.status in ('applied', 'failed')) then
    raise exception 'El estado previo para deshacer no se puede modificar' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists assistant_actions_guard on public.assistant_actions;
create trigger assistant_actions_guard before update on public.assistant_actions
  for each row execute function public.assistant_actions_guard();

-- ---------- 5. Límite individual: razonable y acotado ----------
alter table public.profiles drop constraint if exists profiles_ai_monthly_limit_max;
alter table public.profiles add constraint profiles_ai_monthly_limit_max
  check (ai_monthly_limit_usd is null or ai_monthly_limit_usd <= 1000);
