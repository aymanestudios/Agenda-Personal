-- =====================================================================
-- Kairos · Fase 2: aislamiento del asistente IA entre usuarios (consumo y acciones)
-- Supabase → SQL Editor → pega todo → Run. Requiere las 4 migraciones.
-- Deshace todo al final (ROLLBACK). Esperado: «IA OK · 9 comprobaciones superadas».
-- (Los límites, la reserva y el presupuesto global se prueban en ai_budget.sql.)
-- =====================================================================
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('a1000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ia-a@kairos.test', '{}', now(), now()),
  ('b1000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ia-b@kairos.test', '{}', now(), now());

-- El consumo lo registra el servidor (service_role), nunca el cliente.
set local role service_role;
select public.ai_record_usage_svc('a1000000-0000-4000-8000-00000000000a', 'claude-haiku-5-5', 'fast', 'chat', 1000, 200, 3000, 0, 0.00024, 'aaaa0000-0000-4000-8000-000000000001');
select public.ai_record_usage_svc('a1000000-0000-4000-8000-00000000000a', 'claude-haiku-5-5', 'fast', 'chat', 800, 100, 3000, 0, 0.0002, 'aaaa0000-0000-4000-8000-000000000001');
select public.ai_record_usage_svc('a1000000-0000-4000-8000-00000000000a', 'claude-haiku-5-5', 'fast', 'chat', -5, -5, -5, -5, -1, 'aaaa0000-0000-4000-8000-000000000002');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a1000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
insert into public.assistant_actions (id, user_id, tool_name, input, status, idempotency_key)
values ('aaaa0000-0000-4000-8000-0000000000a1', 'a1000000-0000-4000-8000-00000000000a', 'create_event', '[]', 'applied', 'k-a');

-- ---------- Usuario A ----------
do $$
declare s jsonb;
begin
  s := public.ai_usage_summary();
  -- 1. Peticiones = request_id distintos (2 llamadas de la misma petición cuentan 1).
  if (s ->> 'monthRequests')::int <> 2 then raise exception 'FALLO 1: % peticiones', s ->> 'monthRequests'; end if;
  -- 2. Valores negativos se recortan a 0.
  if exists (select 1 from public.ai_usage where cost_usd < 0 or input_tokens < 0) then raise exception 'FALLO 2: valores negativos'; end if;
  -- 3. El resumen suma solo lo suyo y bien.
  if (s ->> 'inputTokens')::int <> 1800 then raise exception 'FALLO 3: tokens %', s ->> 'inputTokens'; end if;
end $$;

-- ---------- Usuario B ----------
select set_config('request.jwt.claims', '{"sub":"b1000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);
do $$
declare n integer;
begin
  -- 4. B no ve el consumo de A.
  if (public.ai_usage_summary() ->> 'monthRequests')::int <> 0 then raise exception 'FALLO 4'; end if;
  select count(*) into n from public.ai_usage;
  if n <> 0 then raise exception 'FALLO 5: B ve filas de ai_usage de A'; end if;
  -- 6. B no ve ni modifica acciones de A.
  select count(*) into n from public.assistant_actions;
  if n <> 0 then raise exception 'FALLO 6: B ve acciones de A'; end if;
  update public.assistant_actions set status = 'undone' where id = 'aaaa0000-0000-4000-8000-0000000000a1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FALLO 7: B modifica acciones de A'; end if;
  -- 8. B no puede crear acciones a nombre de A.
  begin
    insert into public.assistant_actions (user_id, tool_name, input, status) values ('a1000000-0000-4000-8000-00000000000a', 'x', '[]', 'applied');
    raise exception 'FALLO 8: suplantación en assistant_actions';
  exception when insufficient_privilege then null;
  end;
  -- 9. Sin sesión, ni el resumen ni el consumo devuelven nada de nadie.
  perform set_config('request.jwt.claims', '', true);
  select count(*) into n from public.ai_usage;
  if n <> 0 then raise exception 'FALLO 9: sin sesión se ve consumo'; end if;
end $$;

select 'IA OK · 9 comprobaciones superadas' as resultado;
rollback;
