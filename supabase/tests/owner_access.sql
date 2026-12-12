-- Run on a disposable database with the initial schema installed.
-- The fixtures and all test writes are rolled back.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'dayflow-owner@example.test'),
  ('00000000-0000-4000-8000-000000000002', 'dayflow-other@example.test');

create temp table rls_fixtures (table_name text primary key, fields jsonb not null);
insert into rls_fixtures values
  ('activity_sessions', '{"id":"session","activity":"Other","description":"Outing","started_at":"2026-12-11T17:55:00Z","duration_seconds":900}'),
  ('custom_activities', '{"name":"Reading"}'),
  ('active_timers', '{"id":"timer","activity":"Reading","started_at":"2026-12-12T01:00:00Z","running":false}'),
  ('journal_entries', '{"id":"entry","kind":"diary","entry_date":"2026-12-12","content":{"type":"doc"},"mood":"Calm","created_at":"2026-12-12T01:00:00Z","updated_at":"2026-12-12T01:00:00Z"}'),
  ('journal_drafts', '{"id":"draft","entry_id":"entry","base_revision":"original","fields":{"type":"diary","date":""},"updated_at":"2026-12-12T02:00:00Z"}'),
  ('notebook_categories', '{"name":"Field Notes"}'),
  ('goal_categories', '{"name":"Languages"}'),
  ('goals', '{"id":"goal","title":"Read","category":"Other","kind":"long","unit":"books","target_value":3,"method":"manual","start_date":"2026-12-12"}'),
  ('goal_manual_entries', '{"goal_id":"goal","entry_date":"2026-12-12","unit":"books","quantity":1}'),
  ('goal_periods', '{"goal_id":"goal","period_key":"once","start_date":"2026-12-12","automatic":0,"manual":1,"target":3,"unit":"books"}'),
  ('planner_days', '{"plan_date":"2026-12-12"}'),
  ('planner_tasks', '{"id":"task","plan_date":"2026-12-12","title":"Read","position":0,"top_priority_rank":1}'),
  ('planner_habits', '{"id":"habit","title":"Read","start_date":"2026-12-12"}'),
  ('planner_habit_checks', '{"habit_id":"habit","check_date":"2026-12-12","completed":false}'),
  ('sync_changes', '{"revision":1,"entity_type":"journal_entries","entity_key":"entry","operation":"upsert"}'),
  ('sync_operations', '{"operation_id":"00000000-0000-4000-8000-000000000003","device_id":"00000000-0000-4000-8000-000000000004"}'),
  ('device_imports', '{"device_id":"00000000-0000-4000-8000-000000000004","source_fingerprint":"fixture"}');
grant select on rls_fixtures to authenticated, anon;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);

-- Parents are inserted first. Omit user_id to test the authentication default.
do $$
declare
  fixture record;
  columns text;
  affected integer;
begin
  for fixture in select * from rls_fixtures order by
    (table_name in ('goal_manual_entries', 'goal_periods', 'planner_tasks', 'planner_habit_checks')), table_name
  loop
    select string_agg(format('%I', key), ', ') into columns from jsonb_object_keys(fixture.fields) as key;
    execute format('insert into public.%1$I (%2$s) select %2$s from jsonb_populate_record(null::public.%1$I, $1)',
      fixture.table_name, columns) using fixture.fields;
    execute format('select count(*) from public.%I where user_id = auth.uid()', fixture.table_name) into affected;
    if affected <> 1 then raise exception 'Owner could not read %', fixture.table_name; end if;
    execute format('update public.%I set user_id = auth.uid()', fixture.table_name);
    get diagnostics affected = row_count;
    if affected <> 1 then raise exception 'Owner could not update %', fixture.table_name; end if;
    begin
      execute format('update public.%I set user_id = %L', fixture.table_name, '00000000-0000-4000-8000-000000000002');
      raise exception 'Owner could transfer ownership of %', fixture.table_name;
    exception when insufficient_privilege then null;
    end;
  end loop;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000002', true);
do $$
declare
  fixture record;
  columns text;
  affected integer;
begin
  for fixture in select * from rls_fixtures loop
    execute format('select count(*) from public.%I', fixture.table_name) into affected;
    if affected <> 0 then raise exception 'Other account read %', fixture.table_name; end if;
    execute format('update public.%I set user_id = auth.uid()', fixture.table_name);
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Other account updated %', fixture.table_name; end if;
    execute format('delete from public.%I', fixture.table_name);
    get diagnostics affected = row_count;
    if affected <> 0 then raise exception 'Other account deleted %', fixture.table_name; end if;
    select string_agg(format('%I', key), ', ') into columns from jsonb_object_keys(fixture.fields) as key;
    begin
      execute format('insert into public.%1$I (user_id, %2$s) select %3$L::uuid, %2$s
        from jsonb_populate_record(null::public.%1$I, $1)', fixture.table_name, columns,
        '00000000-0000-4000-8000-000000000001') using fixture.fields;
      raise exception 'Other account inserted into % for owner', fixture.table_name;
    exception when insufficient_privilege then null;
    end;
  end loop;

  begin
    insert into public.planner_tasks (id, plan_date, title, position) values ('foreign-task', '2026-12-12', 'Test', 0);
    raise exception 'Other account could reference the owner’s plan';
  exception when foreign_key_violation then null;
  end;

  insert into public.custom_activities (name) values ('Reading');
  if (select count(*) from public.custom_activities) <> 1 then raise exception 'Activity names are not owner scoped'; end if;
end
$$;

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
declare
  fixture record;
begin
  for fixture in select * from rls_fixtures loop
    if has_table_privilege(format('public.%I', fixture.table_name), 'SELECT, INSERT, UPDATE, DELETE') then
      raise exception 'Anonymous role has access to %', fixture.table_name;
    end if;
  end loop;
end
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true);
do $$
declare
  fixture record;
  affected integer;
begin
  -- Delete dependents first so each policy is exercised explicitly.
  for fixture in select * from rls_fixtures order by
    (table_name in ('goal_manual_entries', 'goal_periods', 'planner_tasks', 'planner_habit_checks')) desc, (table_name = 'journal_entries') desc, table_name
  loop
    execute format('delete from public.%I', fixture.table_name);
    get diagnostics affected = row_count;
    if affected <> 1 then raise exception 'Owner could not delete %', fixture.table_name; end if;
    if fixture.table_name = 'journal_entries' and not exists (select 1 from public.journal_drafts) then
      raise exception 'Removing a published entry removed its draft';
    end if;
  end loop;
end
$$;

rollback;
