-- =====================================================================
-- Kairos · Fase 2: presupuesto global, reserva atómica y consumo a prueba de manipulación
-- Supabase → SQL Editor → pega todo → Run. Requiere las 4 migraciones.
-- Deshace todo al final (ROLLBACK). Esperado: «PRESUPUESTO OK · 22 comprobaciones superadas».
-- =====================================================================
begin;

insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at) values
  ('c1000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pr-a@kairos.test', '{}', now(), now()),
  ('c1000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pr-b@kairos.test', '{}', now(), now()),
  ('c1000000-0000-4000-8000-00000000000c', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pr-c@kairos.test', '{}', now(), now()),
  ('c1000000-0000-4000-8000-00000000000d', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pr-d@kairos.test', '{}', now(), now()),
  ('c1000000-0000-4000-8000-00000000000e', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'pr-e@kairos.test', '{}', now(), now());

-- ---------- A. Un usuario autenticado NO puede tocar el consumo ni los límites ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

do $$
declare ok boolean;
begin
  -- 1. No puede ejecutar la puerta, el registro ni la liberación.
  begin perform public.ai_gate('c1000000-0000-4000-8000-00000000000a', gen_random_uuid(), 10, 100, 5, 10, 5, 0.05);
    raise exception 'FALLO 1a: ai_gate ejecutable por un usuario';
  exception when insufficient_privilege then null; end;
  begin perform public.ai_record_usage_svc('c1000000-0000-4000-8000-00000000000a', 'm', 'fast', 'chat', 1, 1, 0, 0, 0, null);
    raise exception 'FALLO 1b: ai_record_usage_svc ejecutable por un usuario';
  exception when insufficient_privilege then null; end;
  begin perform public.ai_end_svc('c1000000-0000-4000-8000-00000000000a', gen_random_uuid());
    raise exception 'FALLO 1c: ai_end_svc ejecutable por un usuario';
  exception when insufficient_privilege then null; end;
  -- 2. Las funciones antiguas (abiertas) ya no existen.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
             where n.nspname = 'public' and p.proname in ('ai_record_usage', 'ai_begin', 'ai_end')) then
    raise exception 'FALLO 2: siguen existiendo ai_record_usage / ai_begin / ai_end';
  end if;
  -- 3. No puede escribir en ai_usage por la API (ni insertar, ni editar, ni borrar).
  begin insert into public.ai_usage (user_id, model, tier, cost_usd) values ('c1000000-0000-4000-8000-00000000000a', 'x', 'fast', 100);
    raise exception 'FALLO 3a: insert directo en ai_usage';
  exception when insufficient_privilege then null; end;
  begin update public.ai_usage set cost_usd = 0;
    raise exception 'FALLO 3b: update directo en ai_usage';
  exception when insufficient_privilege then null; end;
  begin delete from public.ai_usage;
    raise exception 'FALLO 3c: delete directo en ai_usage';
  exception when insufficient_privilege then null; end;
  -- 4. No puede ver ni tocar reservas ni contadores.
  begin perform 1 from public.ai_inflight;
    raise exception 'FALLO 4a: lee ai_inflight';
  exception when insufficient_privilege then null; end;
  begin insert into public.rate_limits (user_id, bucket, window_start, hits) values ('c1000000-0000-4000-8000-00000000000a', 'x', now(), 0);
    raise exception 'FALLO 4b: escribe rate_limits';
  exception when insufficient_privilege then null; end;
  -- 5. El tope individual no puede ser absurdo.
  begin update public.profiles set ai_monthly_limit_usd = 99999 where id = auth.uid();
    raise exception 'FALLO 5: límite individual sin tope';
  exception when check_violation then null; end;
end $$;

-- anon tampoco
reset role;
set local role anon;
do $$
begin
  begin perform public.ai_gate('c1000000-0000-4000-8000-00000000000a', gen_random_uuid(), 10, 100, 5, 10, 5, 0.05);
    raise exception 'FALLO 6: anon ejecuta ai_gate';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ---------- B. El servidor (service_role): reserva atómica, límites y presupuesto global ----------
set local role service_role;
do $$
declare
  a constant uuid := 'c1000000-0000-4000-8000-00000000000a';
  b constant uuid := 'c1000000-0000-4000-8000-00000000000b';
  c constant uuid := 'c1000000-0000-4000-8000-00000000000c';
  d constant uuid := 'c1000000-0000-4000-8000-00000000000d';
  e constant uuid := 'c1000000-0000-4000-8000-00000000000e';
  r jsonb;
begin
  -- 7. Reserva: el cupo de la petición es el menor de los topes y queda reservado.
  r := public.ai_gate(a, gen_random_uuid(), 100, 100, 5, 0.05, 5, 0.04);
  if r ->> 'ok' <> 'true' or (r ->> 'allowanceUsd')::numeric <> 0.04 then raise exception 'FALLO 7: %', r; end if;

  -- 8. Misma persona, segunda petición a la vez → ocupada.
  r := public.ai_gate(a, gen_random_uuid(), 100, 100, 5, 0.05, 5, 0.04);
  if r ->> 'code' <> 'busy' then raise exception 'FALLO 8: %', r; end if;

  -- 9. Otra persona al mismo tiempo: la reserva de A ya cuenta en el presupuesto GLOBAL (0,05 − 0,04 = 0,01).
  r := public.ai_gate(b, gen_random_uuid(), 100, 100, 5, 0.05, 5, 0.04);
  if r ->> 'ok' <> 'true' or (r ->> 'allowanceUsd')::numeric <> 0.01 then raise exception 'FALLO 9: %', r; end if;

  -- 10. Una tercera ya no cabe: no se puede superar el presupuesto global con peticiones simultáneas.
  r := public.ai_gate(c, gen_random_uuid(), 100, 100, 5, 0.05, 5, 0.04);
  if r ->> 'code' <> 'global_budget' then raise exception 'FALLO 10: %', r; end if;

  -- 11. Registrar consumo y liberar: A gasta 0,03 de verdad; al liberar, la reserva desaparece.
  perform public.ai_record_usage_svc(a, 'claude-haiku-5-5', 'fast', 'chat', 100, 50, 0, 0, 0.03, gen_random_uuid());
  perform public.ai_end_svc(a, (select request_id from public.ai_inflight where user_id = a));
  perform public.ai_end_svc(b, (select request_id from public.ai_inflight where user_id = b));
  if exists (select 1 from public.ai_inflight) then raise exception 'FALLO 11: reservas sin liberar'; end if;

  -- 12. Con 0,03 ya gastados quedan 0,02 de presupuesto global: el cupo se recorta a lo que queda.
  r := public.ai_gate(c, gen_random_uuid(), 100, 100, 5, 0.05, 5, 0.04);
  if r ->> 'ok' <> 'true' or (r ->> 'allowanceUsd')::numeric <> 0.02 then raise exception 'FALLO 12: %', r; end if;
  perform public.ai_end_svc(c, (select request_id from public.ai_inflight where user_id = c));

  -- 13. Presupuesto global agotado → rechazo sin llamar al modelo.
  perform public.ai_record_usage_svc(c, 'claude-haiku-5-5', 'fast', 'chat', 100, 50, 0, 0, 0.0199, gen_random_uuid());
  r := public.ai_gate(d, gen_random_uuid(), 100, 100, 5, 0.05, 5, 0.04);
  if r ->> 'code' <> 'global_budget' then raise exception 'FALLO 13: %', r; end if;

  -- 14. Tope diario global independiente del mensual.
  r := public.ai_gate(d, gen_random_uuid(), 100, 100, 5, 500, 0.05, 0.04);
  if r ->> 'code' <> 'global_daily' then raise exception 'FALLO 14: %', r; end if;

  -- 15. Presupuesto individual: A ya gastó 0,03 → con límite individual de 0,031 quedan 0,001 (< mínimo útil).
  r := public.ai_gate(a, gen_random_uuid(), 100, 100, 0.031, 500, 500, 0.04);
  if r ->> 'code' <> 'budget_exceeded' then raise exception 'FALLO 15: %', r; end if;
  -- …y con 0,035 quedan 0,005: se permite, pero recortado.
  r := public.ai_gate(a, gen_random_uuid(), 100, 100, 0.035, 500, 500, 0.04);
  if r ->> 'ok' <> 'true' or (r ->> 'allowanceUsd')::numeric <> 0.005 then raise exception 'FALLO 15b: %', r; end if;
  perform public.ai_end_svc(a, (select request_id from public.ai_inflight where user_id = a));

  -- 16. Límite diario de peticiones por usuario (peticiones distintas, no llamadas).
  perform public.ai_record_usage_svc(d, 'claude-haiku-5-5', 'fast', 'chat', 1, 1, 0, 0, 0, '11111111-0000-4000-8000-000000000001');
  perform public.ai_record_usage_svc(d, 'claude-haiku-5-5', 'fast', 'chat', 1, 1, 0, 0, 0, '11111111-0000-4000-8000-000000000001');
  perform public.ai_record_usage_svc(d, 'claude-haiku-5-5', 'fast', 'chat', 1, 1, 0, 0, 0, '11111111-0000-4000-8000-000000000002');
  r := public.ai_gate(d, gen_random_uuid(), 100, 2, 5, 500, 500, 0.04);
  if r ->> 'code' <> 'daily_limit' then raise exception 'FALLO 16: %', r; end if;
  r := public.ai_gate(d, gen_random_uuid(), 100, 3, 5, 500, 500, 0.04);
  if r ->> 'ok' <> 'true' then raise exception 'FALLO 16b (2 peticiones, límite 3): %', r; end if;
  perform public.ai_end_svc(d, (select request_id from public.ai_inflight where user_id = d));

  -- 17. Ritmo por minuto: el 3.º intento en la misma ventana se rechaza (aunque la 2.ª diera «ocupado»).
  perform public.ai_gate(e, gen_random_uuid(), 2, 100, 5, 500, 500, 0.04);
  r := public.ai_gate(e, gen_random_uuid(), 2, 100, 5, 500, 500, 0.04);
  if r ->> 'code' <> 'busy' then raise exception 'FALLO 17a: %', r; end if;
  r := public.ai_gate(e, gen_random_uuid(), 2, 100, 5, 500, 500, 0.04);
  if r ->> 'code' <> 'rate_limited' then raise exception 'FALLO 17: %', r; end if;
  perform public.ai_end_svc(e, (select request_id from public.ai_inflight where user_id = e));

  -- 18. Una reserva de una petición muerta caduca sola y no bloquea para siempre.
  perform public.ai_gate(b, gen_random_uuid(), 100, 100, 5, 500, 500, 0.04);
  update public.ai_inflight set started_at = now() - interval '10 minutes' where user_id = b;
  r := public.ai_gate(b, gen_random_uuid(), 100, 100, 5, 500, 500, 0.04);
  if r ->> 'ok' <> 'true' then raise exception 'FALLO 18: %', r; end if;
  perform public.ai_end_svc(b, (select request_id from public.ai_inflight where user_id = b));

  -- 19. Valores negativos se recortan a 0 (el servidor es de fiar, pero no se confía a ciegas).
  perform public.ai_record_usage_svc(b, 'claude-haiku-5-5', 'fast', 'chat', -5, -5, -5, -5, -1, gen_random_uuid());
  if exists (select 1 from public.ai_usage where cost_usd < 0 or input_tokens < 0) then raise exception 'FALLO 19: negativos'; end if;
end $$;
reset role;

-- ---------- C. Historial de acciones íntegro ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c1000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);
insert into public.assistant_actions (id, user_id, tool_name, input, status, idempotency_key)
values ('c2000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-00000000000a', 'delete_event', '[{"op":"delete"}]', 'proposed', 'k-1');
do $$
declare v_id constant uuid := 'c2000000-0000-4000-8000-0000000000a1';
begin
  -- 20. Lo propuesto no se puede reescribir después de mostrarlo al usuario.
  begin update public.assistant_actions set input = '[{"op":"delete_all"}]' where assistant_actions.id = v_id;
    raise exception 'FALLO 20a: se reescribió input';
  exception when insufficient_privilege then null; end;
  begin update public.assistant_actions set tool_name = 'otra' where assistant_actions.id = v_id;
    raise exception 'FALLO 20b: se cambió tool_name';
  exception when insufficient_privilege then null; end;
  -- 21. Estados: no se salta de «propuesta» a «deshecha», ni se retrocede.
  begin update public.assistant_actions set status = 'undone' where assistant_actions.id = v_id;
    raise exception 'FALLO 21a: proposed → undone';
  exception when insufficient_privilege then null; end;
  update public.assistant_actions set status = 'applied', undo_payload = '[{"op":"restore"}]' where assistant_actions.id = v_id;
  begin update public.assistant_actions set status = 'proposed' where assistant_actions.id = v_id;
    raise exception 'FALLO 21b: applied → proposed (se podría reaplicar)';
  exception when insufficient_privilege then null; end;
  begin update public.assistant_actions set undo_payload = '[{"op":"evil"}]' where assistant_actions.id = v_id;
    raise exception 'FALLO 21c: se cambió el estado previo de deshacer';
  exception when insufficient_privilege then null; end;
  update public.assistant_actions set status = 'undone' where assistant_actions.id = v_id;
  -- 22. El resumen de uso del usuario sigue funcionando (solo lectura, solo lo suyo).
  if (public.ai_usage_summary() ->> 'monthRequests')::int <> 1 then
    raise exception 'FALLO 22: resumen % ', public.ai_usage_summary();
  end if;
end $$;
reset role;

do $$ begin raise notice 'PRESUPUESTO OK · 22 comprobaciones superadas'; end $$;
rollback;
