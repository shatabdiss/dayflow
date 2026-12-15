begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000091', 'sync-owner@example.test'),
  ('00000000-0000-4000-8000-000000000092', 'sync-other@example.test');
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000091', true);

do $$
declare
  uid uuid := auth.uid();
  other uuid := '00000000-0000-4000-8000-000000000092';
  id1 uuid := '11111111-1111-4111-8111-111111111111';
  id2 uuid := '22222222-2222-4222-8222-222222222222';
  id3 uuid := '33333333-3333-4333-8333-333333333333';
  id4 uuid := '44444444-4444-4444-8444-444444444444';
  initial text := public.dayflow_sync_read(uid)->>'revision';
  live text;
  timer jsonb := '{"active_timers":{"id":"2026-12-12T01:00:00.000Z","activity":"Study","description":"Notes","started_at":"2026-12-12T01:00:00.000Z","running_since":"2026-12-12T01:00:00.000Z","elapsed_milliseconds":0,"running":true}}';
  stopped jsonb := '{"active_timers":null,"activity_sessions":[{"key":{"session_key":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"},"row":{"session_key":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","id":7,"activity":"Study","description":"Notes","category":null,"started_at":"2026-12-12T01:00:00.000Z","ended_at":"2026-12-12T02:00:00.000Z","duration_seconds":3600}}]}';
begin
  -- Seed synthetic owner rows under RLS, including both kinds of goal progress.
  insert into public.goals (id, model_version, title, description, category, kind, recurrence, unit, custom_unit,
    target_value, method, activity, start_date, deadline, state, pauses, legacy_goal) values
    ('goal-delete-one', 2, 'Delete this goal', '', 'Health & Fitness', 'recurring', 'daily', 'sessions', '',
      2, 'manual', 'Exercise', '2026-12-01', null, 'active', '[]', null),
    ('goal-keep-one', 2, 'Keep this goal', '', 'Education', 'recurring', 'daily', 'books', '',
      1, 'manual', 'Reading', '2026-12-01', null, 'active', '[]', null);
  insert into public.goal_manual_entries (goal_id, entry_date, unit, quantity) values
    ('goal-delete-one', '2026-12-14', 'sessions', 1),
    ('goal-keep-one', '2026-12-14', 'books', 1);
  insert into public.goal_periods (goal_id, period_key, start_date, end_date, automatic, manual, target, unit, completed, session_credits) values
    ('goal-delete-one', 'daily:2026-12-14', '2026-12-14', '2026-12-14', 0, 1, 2, 'sessions', false, null),
    ('goal-keep-one', 'daily:2026-12-14', '2026-12-14', '2026-12-14', 0, 1, 1, 'books', true, null);

  live := public.dayflow_sync_read(uid)->>'revision';
  if not (public.dayflow_sync_apply(uid, id4, live, '{
    "goals":[{"key":{"id":"goal-delete-one"},"row":null}],
    "goal_manual_entries":[{"key":{"goal_id":"goal-delete-one","entry_date":"2026-12-14","unit":"sessions"},"row":null}],
    "goal_periods":[{"key":{"goal_id":"goal-delete-one","period_key":"daily:2026-12-14"},"row":null}]
  }'::jsonb)->>'applied')::boolean then
    raise exception 'goal deletion was not applied';
  end if;
  if exists (select 1 from public.goals where id = 'goal-delete-one') or
     exists (select 1 from public.goal_manual_entries where goal_id = 'goal-delete-one') or
     exists (select 1 from public.goal_periods where goal_id = 'goal-delete-one') then
    raise exception 'deleted goal or its progress remains in Supabase';
  end if;
  if not exists (select 1 from public.goals where id = 'goal-keep-one') or
     not exists (select 1 from public.goal_manual_entries where goal_id = 'goal-keep-one' and quantity = 1) or
     not exists (select 1 from public.goal_periods where goal_id = 'goal-keep-one' and completed) then
    raise exception 'deleting one goal removed another goal or its progress';
  end if;
  -- A new device reads the same post-delete state from the authoritative RPC.
  live := public.dayflow_sync_read(uid)->>'revision';
  if jsonb_array_length((public.dayflow_sync_read(uid)->'rows')->'goals') <> 1 or
     (public.dayflow_sync_read(uid)->'rows'->'goals'->0->>'id') <> 'goal-keep-one' or
     (select count(*) from public.goal_periods where goal_id = 'goal-keep-one') <> 1 then
    raise exception 'fresh cloud read did not preserve the remaining goal and progress';
  end if;
  initial := public.dayflow_sync_read(uid)->>'revision';

  if not (public.dayflow_sync_apply(uid, id1, initial, timer)->>'applied')::boolean then
    raise exception 'timer start failed';
  end if;
  if not (public.dayflow_sync_apply(uid, id1, initial, timer)->>'applied')::boolean then
    raise exception 'timer retry failed';
  end if;
  if (public.dayflow_sync_apply(uid, id2, initial, stopped)->>'applied')::boolean then
    raise exception 'stale device stopped a timer';
  end if;
  live := public.dayflow_sync_read(uid)->>'revision';
  begin
    perform public.dayflow_sync_apply(uid, id2, live,
      jsonb_set(stopped, '{activity_sessions,0,row,duration_seconds}', '-1'));
    raise exception 'invalid edit succeeded';
  exception when check_violation then null;
  end;
  if public.dayflow_sync_read(uid)->>'revision' <> live then
    raise exception 'partial update on failed transaction';
  end if;
  begin
    perform public.dayflow_sync_apply(uid, id2, live,
      jsonb_set(stopped, '{activity_sessions,0,row,user_id}', to_jsonb(other)));
    raise exception 'spoofed row owner accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.dayflow_sync_apply(uid, id2, live, stopped ||
      '{"planner_habit_checks":[{"key":{"habit_id":"missing","check_date":"2026-12-12"},"row":{"habit_id":"missing","check_date":"2026-12-12","completed":true}}]}');
    raise exception 'unrelated records landed after a late failure';
  exception when foreign_key_violation then null;
  end;
  if public.dayflow_sync_read(uid)->>'revision' <> live then
    raise exception 'earlier activity insert was not rolled back';
  end if;
  if not (public.dayflow_sync_apply(uid, id2, live, stopped)->>'applied')::boolean then
    raise exception 'stop failed';
  end if;
  if (select count(*) from public.activity_sessions) <> 1 or exists (select 1 from public.active_timers) then
    raise exception 'stop transaction produced an invalid state';
  end if;
  begin
    perform public.dayflow_sync_apply(uid, id2, live, timer);
    raise exception 'operation ID reused for unrelated changes';
  exception when invalid_parameter_value then null;
  end;
  if not (public.dayflow_sync_apply(uid, id3, public.dayflow_sync_read(uid)->>'revision',
    '{"activity_sessions":[{"key":{"session_key":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"},"row":null}]}')->>'applied')::boolean
    then
    raise exception 'deletion failed';
  end if;

  if exists (select 1 from public.activity_sessions) then
    raise exception 'deleted row remains';
  end if;

  perform set_config('request.jwt.claim.sub', other::text, true);
  begin
    perform public.dayflow_sync_read(uid);
    raise exception 'cross-account read succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.dayflow_sync_apply(uid, id1, initial, timer);
    raise exception 'cross-account write succeeded';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.dayflow_sync_apply(uid, id4, live,
      '{"goals":[{"key":{"id":"goal-keep-one"},"row":null}]}'::jsonb);
    raise exception 'cross-account goal deletion succeeded';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claim.sub', uid::text, true);
  if not exists (select 1 from public.goals where id = 'goal-keep-one') then
    raise exception 'cross-account deletion removed the owner goal';
  end if;
  perform set_config('request.jwt.claim.sub', other::text, true);
  if (public.dayflow_sync_read(other)->'rows'->'active_timers') <> '[]'::jsonb then
    raise exception 'other account sees the timer';
  end if;
  begin
    perform count(*) from dayflow_import_private.sync_receipts;
    raise exception 'direct receipt access succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$$;
rollback;
