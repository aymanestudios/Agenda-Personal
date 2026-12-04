-- =====================================================================
-- Kairos · Verificación de aislamiento entre usuarios (RLS) e integridad
--
-- Cómo usarlo: Supabase → SQL Editor → pega todo este archivo → Run.
-- Crea dos usuarios de prueba (A y B), comprueba que ninguno puede ver ni
-- tocar los datos del otro y DESHACE TODO al final (ROLLBACK): no deja rastro.
--
-- Resultado esperado: una fila «RLS OK · 20 comprobaciones superadas».
-- Si algo falla, se detiene con un error que empieza por «FALLO».
-- Requiere haber aplicado las dos migraciones de supabase/migrations.
-- =====================================================================
begin;

-- Usuarios de prueba (el trigger les crea perfil y categorías)
insert into auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
values
  ('a0000000-0000-4000-8000-00000000000a', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'rls-a@kairos.test', '{"timezone":"Europe/Madrid"}', now(), now()),
  ('b0000000-0000-4000-8000-00000000000b', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
   'rls-b@kairos.test', '{"timezone":"Zona/Inventada"}', now(), now());

do $$ begin
  -- 1-3. Alta de usuario
  if (select timezone from public.profiles where id = 'a0000000-0000-4000-8000-00000000000a') <> 'Europe/Madrid' then
    raise exception 'FALLO 1: el perfil de A no tiene su zona horaria';
  end if;
  if (select timezone from public.profiles where id = 'b0000000-0000-4000-8000-00000000000b') <> 'UTC' then
    raise exception 'FALLO 2: una zona no válida debería quedar en UTC (nunca Europe/Madrid fija)';
  end if;
  if (select count(*) from public.categories where user_id = 'b0000000-0000-4000-8000-00000000000b') <> 5 then
    raise exception 'FALLO 3: B no tiene sus 5 categorías iniciales';
  end if;
end $$;

-- Guardamos una categoría de A para intentar usarla desde B.
select set_config('kairos.test_cat_a',
  (select id::text from public.categories where user_id = 'a0000000-0000-4000-8000-00000000000a' limit 1), true);

-- ---------- Actuar como A ----------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-00000000000a","role":"authenticated"}', true);

insert into public.events (id, title, starts_at, ends_at, timezone)
values ('aaaaaaaa-0000-4000-8000-000000000001', 'Privado de A', now(), now() + interval '1 hour', 'Europe/Madrid');

select public.save_task(
  'aaaaaaaa-0000-4000-8000-000000000002',
  '{"title":"Tarea de A","due_date":"2026-12-04","recurrence_rule":"FREQ=DAILY","series_id":"aaaaaaaa-0000-4000-8000-0000000000ff"}'::jsonb,
  '[{"id":"aaaaaaaa-0000-4000-8000-000000000003","title":"Sub A","done":false}]'::jsonb,
  true
);

do $$
declare r jsonb;
begin
  -- 4. Idempotencia: la misma repetición de la serie dos veces → una sola fila.
  r := public.save_task(null, '{"title":"Rep","due_date":"2026-12-05","recurrence_rule":"FREQ=DAILY","series_id":"aaaaaaaa-0000-4000-8000-0000000000ff"}'::jsonb, null, true);
  r := public.save_task(null, '{"title":"Rep","due_date":"2026-12-05","recurrence_rule":"FREQ=DAILY","series_id":"aaaaaaaa-0000-4000-8000-0000000000ff"}'::jsonb, null, true);
  if (r ->> 'created')::boolean
     or (select count(*) from public.tasks where series_id = 'aaaaaaaa-0000-4000-8000-0000000000ff' and due_date = '2026-12-05') <> 1 then
    raise exception 'FALLO 4: la repetición se duplicó';
  end if;

  -- 5. Reenviar la misma creación (mismo id) no duplica.
  r := public.save_task('aaaaaaaa-0000-4000-8000-000000000002', '{"title":"Tarea de A"}'::jsonb, null, true);
  if (r ->> 'created')::boolean then raise exception 'FALLO 5: reenviar la creación duplicó la tarea'; end if;

  -- 6. Atomicidad: un fallo a mitad (subtarea sin título) no cambia nada.
  begin
    perform public.save_task('aaaaaaaa-0000-4000-8000-000000000002', '{"title":"Cambiado"}'::jsonb,
      '[{"title":"ok"},{"title":null}]'::jsonb, false);
    raise exception 'FALLO 6a: se aceptó una subtarea sin título';
  exception when not_null_violation or check_violation then null;
  end;
  if (select title from public.tasks where id = 'aaaaaaaa-0000-4000-8000-000000000002') <> 'Tarea de A'
     or (select count(*) from public.subtasks where task_id = 'aaaaaaaa-0000-4000-8000-000000000002') <> 1 then
    raise exception 'FALLO 6b: el guardado fallido dejó la tarea modificada a medias';
  end if;

  -- 7. Día completo debe ser fecha flotante (00:00 UTC).
  begin
    insert into public.events (title, starts_at, ends_at, all_day, timezone)
    values ('mal', '2026-12-24 23:00+00', '2026-12-25 23:00+00', true, 'Europe/Madrid');
    raise exception 'FALLO 7: se aceptó un día completo desplazado';
  exception when check_violation then null;
  end;

  -- 8. Zona horaria del evento validada.
  begin
    insert into public.events (title, starts_at, ends_at, timezone) values ('mal', now(), now() + interval '1 h', 'Marte/Base');
    raise exception 'FALLO 8: se aceptó una zona horaria inventada';
  exception when check_violation then null;
  end;
end $$;

-- ---------- Actuar como B ----------
select set_config('request.jwt.claims', '{"sub":"b0000000-0000-4000-8000-00000000000b","role":"authenticated"}', true);

do $$
declare v_count integer;
begin
  -- 9-13. Lectura
  select count(*) into v_count from public.events where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  if v_count <> 0 then raise exception 'FALLO 9: B puede ver eventos de A'; end if;
  select count(*) into v_count from public.tasks;
  if v_count <> 0 then raise exception 'FALLO 10: B puede ver tareas de A'; end if;
  select count(*) into v_count from public.subtasks;
  if v_count <> 0 then raise exception 'FALLO 11: B puede ver subtareas de A'; end if;
  select count(*) into v_count from public.profiles;
  if v_count <> 1 then raise exception 'FALLO 12: B ve % perfiles (debería ver solo el suyo)', v_count; end if;
  select count(*) into v_count from public.categories;
  if v_count <> 5 then raise exception 'FALLO 13: B ve categorías ajenas'; end if;

  -- 14-15. Escritura sobre datos ajenos
  update public.events set title = 'hackeado' where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics v_count = row_count;
  if v_count <> 0 then raise exception 'FALLO 14: B puede modificar eventos de A'; end if;
  delete from public.tasks where id = 'aaaaaaaa-0000-4000-8000-000000000002';
  get diagnostics v_count = row_count;
  if v_count <> 0 then raise exception 'FALLO 15: B puede borrar tareas de A'; end if;

  -- 16. Suplantación
  begin
    insert into public.events (user_id, title, starts_at, ends_at, timezone)
    values ('a0000000-0000-4000-8000-00000000000a', 'suplantación', now(), now() + interval '1 hour', 'UTC');
    raise exception 'FALLO 16: B puede crear eventos a nombre de A';
  exception when insufficient_privilege then null;
  end;

  -- 17. RPC sobre tarea ajena
  begin
    perform public.save_task('aaaaaaaa-0000-4000-8000-000000000002', '{"title":"x"}'::jsonb, null, false);
    raise exception 'FALLO 17: B puede editar la tarea de A con save_task';
  exception when no_data_found then null;
  end;

  -- 18. Referenciar una categoría de A
  begin
    insert into public.tasks (title, category_id) values ('categoría ajena', current_setting('kairos.test_cat_a')::uuid);
    raise exception 'FALLO 18: B puede usar categorías de A';
  exception when raise_exception then
    if sqlerrm like 'FALLO%' then raise; end if;
  end;

  -- 19. Rate limit persistente: el 3.º intento con límite 2 se rechaza.
  if not public.check_rate_limit('test', 2, 60) or not public.check_rate_limit('test', 2, 60) then
    raise exception 'FALLO 19a: el rate limit rechaza demasiado pronto';
  end if;
  if public.check_rate_limit('test', 2, 60) then raise exception 'FALLO 19b: el rate limit no limita'; end if;

  -- 20. Eliminar cuenta: exige confirmación y solo borra la propia.
  begin
    perform public.delete_my_account('si');
    raise exception 'FALLO 20a: se borró la cuenta sin la confirmación correcta';
  exception when invalid_parameter_value then null;
  end;
  perform public.delete_my_account('ELIMINAR');
end $$;

-- ---------- Comprobación final como administrador ----------
reset role;
do $$ begin
  if exists (select 1 from auth.users where id = 'b0000000-0000-4000-8000-00000000000b')
     or exists (select 1 from public.categories where user_id = 'b0000000-0000-4000-8000-00000000000b') then
    raise exception 'FALLO 20b: la cuenta o los datos de B no se eliminaron';
  end if;
  if not exists (select 1 from auth.users where id = 'a0000000-0000-4000-8000-00000000000a')
     or (select title from public.events where id = 'aaaaaaaa-0000-4000-8000-000000000001') is distinct from 'Privado de A'
     or (select count(*) from public.tasks where user_id = 'a0000000-0000-4000-8000-00000000000a') <> 2 then
    raise exception 'FALLO 20c: los datos de A se vieron afectados';
  end if;
end $$;

select 'RLS OK · 20 comprobaciones superadas' as resultado;
rollback;
