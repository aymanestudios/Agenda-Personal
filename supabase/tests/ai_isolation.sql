-- =====================================================================
-- Kairos · Fase 2: aislamiento del asistente IA (consumo, acciones, concurrencia)
-- Supabase → SQL Editor → pega todo → Run. Requiere las 3 migraciones.
-- Deshace todo al final (ROLLBACK). Esperado: «IA OK · 12 comprobaciones superadas».
-- =====================================================================
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('a1000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ia-a@kairos.test', '{}', now(), now()),
  ('b1000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ia-b@kairos.test', '{}', now(), now());

set local role authenticated;

-- ---------- Usuario A ----------
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
select public.ai_record_usage('claude-haiku-5-5', 'fast', 'chat', 1000, 200, 3000, 0, 0.00024, 'aaaa0000-0000-4000-8000-000000000001');
select public.ai_record_usage('claude-haiku-5-5', 'fast', 'chat', 800, 100, 3000, 0, 0.0002, 'aaaa0000-0000-4000-8000-000000000001');
select public.ai_record_usage('claude-haiku-5-5', 'fast', 'chat', -5, -5, -5, -5, -1, 'aaaa0000-0000-4000-8000-000000000002');
insert into public.assistant_actions (id, user_id, tool_name, input, status, idempotency_key)
values ('aaaa0000-0000-4000-8000-0000000000a1', 'a1000000-0000-4000-8000-00000000000a', 'create_event', '[]', 'applied', 'k-a');

do $$
declare s jsonb;
begin
  s := public.ai_usage_summary();
  -- 1. Peticiones = request_id distintos (2 llamadas de la misma petición cuentan 1).
  if (s ->> 'monthRequests')::int <> 2 then raise exception 'FALLO 1: % peticiones', s ->> 'monthRequests'; end if;
  -- 2. Valores negativos se recortan a 0.
  if exists (select 1 from public.ai_usage where cost_usd < 0 or input_tokens < 0) then raise exception 'FALLO 2: valores negativos'; end if;
  -- 3. Una sola petición a la vez.
  if not public.ai_begin('aaaa0000-0000-4000-8000-0000000000f1') then raise exception 'FALLO 3a'; end if;
  if public.ai_begin('aaaa0000-0000-4000-8000-0000000000f2') then raise exception 'FALLO 3b: dos peticiones simultáneas'; end if;
  -- 4. Reintentar la misma petición sí se permite.
  if not public.ai_begin('aaaa0000-0000-4000-8000-0000000000f1') then raise exception 'FALLO 4'; end if;
  perform public.ai_end('aaaa0000-0000-4000-8000-0000000000f1');
  -- 5. Tras terminar, se puede empezar otra.
  if not public.ai_begin('aaaa0000-0000-4000-8000-0000000000f2') then raise exception 'FALLO 5'; end if;
end $$;

-- ---------- Usuario B ----------
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
do $$
declare n integer;
begin
  -- 6. B no ve el consumo de A.
  if (public.ai_usage_summary() ->> 'monthRequests')::int <> 0 then raise exception 'FALLO 6'; end if;
  select count(*) into n from public.ai_usage;
  if n <> 0 then raise exception 'FALLO 7: B ve filas de ai_usage de A'; end if;
  -- 8. B no ve ni modifica acciones de A.
  select count(*) into n from public.assistant_actions;
  if n <> 0 then raise exception 'FALLO 8: B ve acciones de A'; end if;
  update public.assistant_actions set status = 'undone' where id = 'aaaa0000-0000-4000-8000-0000000000a1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 9: B modifica acciones de A'; end if;
  -- 10. B no puede crear acciones a nombre de A.
  begin
    insert into public.assistant_actions (user_id, tool_name, input, status) values ('a1000000-0000-4000-8000-00000000000a', 'x', '[]', 'applied');
    raise exception 'FALLO 10: suplantación en assistant_actions';
  exception when insufficient_privilege then null;
  end;
  -- 11. El bloqueo de concurrencia de A no afecta a B, y B no lee la tabla.
  if not public.ai_begin('bbbb0000-0000-4000-8000-0000000000f1') then raise exception 'FALLO 11a'; end if;
  select count(*) into n from public.ai_inflight;
  if n <> 0 then raise exception 'FALLO 11b: ai_inflight es legible'; end if;
end $$;

-- 12. Sin sesión no se puede registrar consumo.
select set_config('request.jwt.claims', '', true);
do $$ begin
  begin
    perform public.ai_record_usage('m', 'fast', 'chat', 1, 1, 0, 0, 0, null);
    raise exception 'FALLO 12: consumo sin sesión';
  exception when sqlstate '28000' then null;
  end;
end $$;

select 'IA OK · 12 comprobaciones superadas' as resultado;
rollback;
