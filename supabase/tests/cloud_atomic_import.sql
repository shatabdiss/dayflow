-- Run only against disposable PostgreSQL. All fixture writes are rolled back.
begin;
insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000081', 'dayflow-atomic-owner@example.test'),
  ('00000000-0000-4000-8000-000000000082', 'dayflow-atomic-other@example.test');

create temp table atomic_payload (body text not null);
grant select on atomic_payload to authenticated;
insert into atomic_payload values ($payload$
{"deferred":1,"rows":{"activity_sessions":[{"activity":"Other","category":null,"description":"","duration_seconds":60,"ended_at":null,"id":7,"session_key":"fd3172d5-4240-8757-a4d9-74abb0811774","started_at":"0000-02-29T09:00:00+06:00"},{"activity":"Other","category":null,"description":"","duration_seconds":60,"ended_at":null,"id":"7","session_key":"55f4efe5-7c22-88a2-8dbc-3e680cb4224c","started_at":"0000-02-29T09:00:00+06:00"},{"activity":"Other","category":null,"description":"","duration_seconds":61,"ended_at":null,"id":7,"session_key":"3e7a3cc3-48d0-8185-a06a-4c9bd65dd02d","started_at":"0000-02-29T09:00:00+06:00"}],"custom_activities":[{"id":"ad629f00-4436-83ba-9001-5ffae3e69f90","name":"Study","position":0},{"id":"14fe31fa-eeb4-8d9c-8cbc-47c0dfa7cda3","name":" study ","position":1},{"id":"ea43c40a-90f3-8748-9b72-9d1855b01cc5","name":"Study","position":2}],"goal_categories":[{"name":"Personal reading","position":0}],"goal_manual_entries":[{"entry_date":"0000-02-29","goal_id":"goal","quantity":0.2,"unit":" "}],"goal_periods":[{"automatic":1,"completed":true,"end_date":"0000-02-29","goal_id":"goal","manual":0,"period_key":"daily:legacy:0000-02-29","session_credits":{"days":[{"automatic":1,"date":"0000-02-29","ids":["deleted-source"],"manual":0}],"rule":{"activity":"Study","deadline":"","method":"automatic","startDate":"0000-02-29","unit":"books"}},"start_date":"0000-02-29","target":1,"unit":"books"}],"goals":[{"activity":"","category":"Education","custom_unit":"","deadline":null,"description":"","id":"goal","kind":"recurring","legacy_goal":null,"method":"manual","model_version":2,"pauses":[],"recurrence":"daily","start_date":"0000-02-29","state":"active","target_value":1,"title":"Read","unit":"books"}],"journal_drafts":[{"base_revision":"2026-12-11T23:15:00-05:00:dce7bc8c","entry_id":"diary","fields":{"content":{"content":[{"content":[{"marks":[{"type":"bold"}],"text":"personal entry","type":"text"}],"type":"paragraph"}],"type":"doc"},"date":"0000-02-29","mood":"","type":"diary"},"id":"draft","updated_at":"2026-12-11T23:15:00-05:00"}],"journal_entries":[{"author":null,"category":null,"content":{"content":[{"content":[{"marks":[{"type":"bold"}],"text":"personal entry","type":"text"}],"type":"paragraph"}],"type":"doc"},"created_at":"2026-12-11T23:15:00-05:00","entry_date":"0000-02-29","favourite":true,"id":"diary","kind":"diary","legacy_inspiration":null,"mood":"","reflection":null,"tags":["older"],"title":"old title","updated_at":"2026-12-11T23:15:00-05:00"},{"author":null,"category":"Notes","content":{"content":[{"content":[{"text":"Notebook","type":"text"}],"type":"paragraph"}],"type":"doc"},"created_at":"2026-12-11T23:15:00-05:00","entry_date":"2026-12-12","favourite":false,"id":"notebook","kind":"notebook","legacy_inspiration":null,"mood":null,"reflection":null,"tags":null,"title":null,"updated_at":"2026-12-11T23:15:00-05:00"},{"author":"Source","category":"Other","content":{"content":[{"content":[{"text":"Quote","type":"text"}],"type":"paragraph"}],"type":"doc"},"created_at":"2026-12-11T23:15:00-05:00","entry_date":"2026-12-12","favourite":false,"id":"inspiration","kind":"inspiration","legacy_inspiration":null,"mood":null,"reflection":{"content":[{"content":[{"text":"Reflection","type":"text"}],"type":"paragraph"}],"type":"doc"},"tags":null,"title":null,"updated_at":"2026-12-11T23:15:00-05:00"}],"notebook_categories":[{"name":"Notes","position":0}],"planner_days":[{"accomplished":"Read","grateful":"","improve":"","intention":"Study","learned":"Notes","plan_date":"2026-12-12","unexpected":""}],"planner_habit_checks":[{"check_date":"2026-12-12","completed":false,"habit_id":"habit"}],"planner_habits":[{"end_date":null,"id":"habit","start_date":"2026-12-12","title":"Read"}],"planner_tasks":[{"description":"","end_time":null,"id":"b","plan_date":"2026-12-12","position":0,"priority":"Medium","start_time":"09:30:00","status":"pending","title":"Read","top_priority_rank":2},{"description":"","end_time":null,"id":"a","plan_date":"2026-12-12","position":1,"priority":"Medium","start_time":"09:30:00","status":"pending","title":"Read","top_priority_rank":1}]},"source":{"journal":"{\"entries\":[{\"id\":\"diary\",\"type\":\"diary\",\"date\":\"0000-02-29\",\"mood\":\"\",\"content\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"marks\":[{\"type\":\"bold\"}],\"text\":\"personal entry\"}]}]},\"title\":\"old title\",\"tags\":[\"older\"],\"favourite\":true,\"updatedAt\":\"2026-12-11T23:15:00-05:00\",\"createdAt\":\"2026-12-11T23:15:00-05:00\"},{\"id\":\"notebook\",\"type\":\"notebook\",\"date\":\"2026-12-12\",\"category\":\"Notes\",\"content\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Notebook\"}]}]},\"favourite\":false,\"createdAt\":\"2026-12-11T23:15:00-05:00\",\"updatedAt\":\"2026-12-11T23:15:00-05:00\"},{\"id\":\"inspiration\",\"type\":\"inspiration\",\"date\":\"2026-12-12\",\"author\":\"Source\",\"category\":\"Other\",\"content\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Quote\"}]}]},\"reflection\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"text\":\"Reflection\"}]}]},\"favourite\":false,\"createdAt\":\"2026-12-11T23:15:00-05:00\",\"updatedAt\":\"2026-12-11T23:15:00-05:00\"}],\"drafts\":[{\"id\":\"draft\",\"entryId\":\"diary\",\"baseRevision\":\"2026-12-11T23:15:00-05:00:dce7bc8c\",\"updatedAt\":\"2026-12-11T23:15:00-05:00\",\"fields\":{\"type\":\"diary\",\"date\":\"0000-02-29\",\"mood\":\"\",\"content\":{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\",\"content\":[{\"type\":\"text\",\"marks\":[{\"type\":\"bold\"}],\"text\":\"personal entry\"}]}]}}}],\"notebookCategories\":[\"Notes\"]}","tracker":"{\"history\":[{\"id\":7,\"activity\":\"Other\",\"description\":\"\",\"date\":\"0000-02-29T09:00:00+06:00\",\"duration\":60},{\"id\":\"7\",\"activity\":\"Other\",\"description\":\"\",\"date\":\"0000-02-29T09:00:00+06:00\",\"duration\":60},{\"id\":7,\"activity\":\"Other\",\"description\":\"\",\"date\":\"0000-02-29T09:00:00+06:00\",\"duration\":61}],\"customActivities\":[\"Study\",\" study \",\"Study\"],\"customGoalCategories\":[\"Personal reading\"],\"goals\":[{\"title\":\"Read\",\"description\":\"\",\"category\":\"Education\",\"type\":\"recurring\",\"recurrence\":\"daily\",\"targetValue\":1,\"unit\":\"books\",\"customUnit\":\"\",\"method\":\"manual\",\"activity\":\"\",\"startDate\":\"0000-02-29\",\"deadline\":\"\",\"version\":2,\"id\":\"goal\",\"state\":\"active\",\"entries\":[{\"date\":\"0000-02-29\",\"quantity\":0.2,\"unit\":\" \"}],\"history\":[{\"key\":\"daily:legacy:0000-02-29\",\"start\":\"0000-02-29\",\"end\":\"0000-02-29\",\"automatic\":1,\"manual\":0,\"target\":1,\"unit\":\"books\",\"completed\":true,\"sessionCredits\":{\"rule\":{\"method\":\"automatic\",\"unit\":\"books\",\"activity\":\"Study\",\"startDate\":\"0000-02-29\",\"deadline\":\"\"},\"days\":[{\"date\":\"0000-02-29\",\"automatic\":1,\"manual\":0,\"ids\":[\"deleted-source\"]}]}}],\"pauses\":[]}],\"planner\":{\"plans\":[{\"date\":\"2026-12-12\",\"intention\":\"Study\",\"tasks\":[{\"id\":\"b\",\"title\":\"Read\",\"description\":\"\",\"priority\":\"Medium\",\"startTime\":\"09:30\",\"endTime\":\"\",\"status\":\"pending\"},{\"id\":\"a\",\"title\":\"Read\",\"description\":\"\",\"priority\":\"Medium\",\"startTime\":\"09:30\",\"endTime\":\"\",\"status\":\"pending\"}],\"topPriorities\":[\"a\",\"b\"],\"reflection\":{\"accomplished\":\"Read\",\"unexpected\":\"\",\"learned\":\"Notes\",\"grateful\":\"\",\"improve\":\"\"}}],\"habits\":[{\"id\":\"habit\",\"title\":\"Read\",\"startDate\":\"2026-12-12\",\"endDate\":\"\"}],\"checks\":[{\"habitId\":\"habit\",\"date\":\"2026-12-12\",\"completed\":false}]}}"},"version":1}
$payload$);

create function pg_temp.fail_test_habit_check() returns trigger language plpgsql as $$
begin
  if current_setting('dayflow_test.fail_habit_check', true) = 'yes' then
    raise foreign_key_violation using message = 'Simulated final-table failure';
  end if;
  return new;
end
$$;
create trigger test_late_import_failure before insert on public.planner_habit_checks
  for each row execute function pg_temp.fail_test_habit_check();

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000081', true);

do $$
declare
  payload text := (select btrim(body, E'\n') from atomic_payload);
  expected_count integer;
  receipt record;
  retry record;
  verification record;
  changed_payload jsonb;
begin
  select sum(jsonb_array_length(value)) into expected_count from jsonb_each(payload::jsonb->'rows');

  begin
    perform public.dayflow_import_cloud(payload, '00000000-0000-4000-8000-000000000082');
    raise exception 'Spoofed destination account was accepted';
  exception when insufficient_privilege then null;
  end;

  begin
    changed_payload := jsonb_set(payload::jsonb, '{rows,activity_sessions,0,user_id}', to_jsonb('00000000-0000-4000-8000-000000000082'::text));
    perform public.dayflow_import_cloud(changed_payload::text, auth.uid());
    raise exception 'A row-level owner was accepted';
  exception when invalid_parameter_value then null;
  end;

  begin
    changed_payload := jsonb_set(payload::jsonb, '{rows,planner_habit_checks,0,habit_id}', '"missing-habit"');
    perform public.dayflow_import_cloud(changed_payload::text, auth.uid());
    raise exception 'An incomplete parent relationship was accepted';
  exception when invalid_parameter_value then null;
  end;

  perform set_config('dayflow_test.fail_habit_check', 'yes', true);
  begin
    perform public.dayflow_import_cloud(payload, auth.uid());
    raise exception 'Expected a simulated final-table failure';
  exception when foreign_key_violation then null;
  end;
  perform set_config('dayflow_test.fail_habit_check', 'no', true);

  if exists (select from public.activity_sessions) or exists (select from public.goals)
    or exists (select from public.planner_days) or exists (select from public.dayflow_cloud_import_receipts()) then
    raise exception 'The late failure left domain data or a receipt visible';
  end if;

  select * into receipt from public.dayflow_import_cloud(payload, auth.uid());
  perform set_config('dayflow_test.atomic_fingerprint', receipt.fingerprint, true);

  if receipt.summary is distinct from jsonb_build_object('inserted', expected_count, 'already_present', 0, 'deferred', 1)
     or (select count(*) from public.active_timers) <> 0 then
    raise exception 'Unexpected complete import counts';
  end if;

  select * into retry from public.dayflow_import_cloud(payload, auth.uid());
  if retry is distinct from receipt or (select count(*) from public.dayflow_cloud_import_receipts()) <> 1 then
    raise exception 'Retry did not recover the original receipt';
  end if;

  select * into verification from public.dayflow_verify_cloud_import(1, receipt.fingerprint);
  if not verification.verified or verification.checked <> expected_count then
    raise exception 'Committed data did not match its expected verification manifest';
  end if;

  -- Force a conflict after an earlier table is eligible for insertion.
  changed_payload := jsonb_set(payload::jsonb, '{rows,goals,0,title}', '"Conflicting goal"');
  changed_payload := jsonb_set(changed_payload, '{rows,custom_activities}',
    changed_payload->'rows'->'custom_activities' ||
    '[{"id":"00000000-0000-4000-8000-000000000088","name":"Should roll back","position":99}]'::jsonb);
  begin
    perform public.dayflow_import_cloud(changed_payload::text, auth.uid());
    raise exception 'Expected cloud conflict';
  exception when unique_violation then null;
  end;
  if exists (select from public.custom_activities where name = 'Should roll back')
    or (select title from public.goals where id = 'goal') <> 'Read'
    or (select count(*) from public.dayflow_cloud_import_receipts()) <> 1 then
    raise exception 'Conflict overwrote cloud data or left partial records';
  end if;

  update public.planner_tasks set top_priority_rank = null where id = 'a';
  select * into verification from public.dayflow_verify_cloud_import(1, receipt.fingerprint);
  if verification.verified or verification.changed <> 1 or verification.missing <> 0 then
    raise exception 'Verification missed a changed planning relationship';
  end if;

  update public.planner_tasks set top_priority_rank = 1 where id = 'a';
  delete from public.journal_drafts where id = 'draft';
  select * into verification from public.dayflow_verify_cloud_import(1, receipt.fingerprint);
  if verification.verified or verification.missing <> 1 then raise exception 'Verification missed a deleted draft'; end if;

  -- Verification can be retried without replaying inserts or changing a receipt.
  insert into public.journal_drafts (id, entry_id, base_revision, fields, updated_at)
    select id, entry_id, base_revision, fields, updated_at from jsonb_populate_record(
      null::public.journal_drafts, payload::jsonb->'rows'->'journal_drafts'->0);
  select * into verification from public.dayflow_verify_cloud_import(1, receipt.fingerprint);
  if not verification.verified then raise exception 'Verification retry did not recover'; end if;
end
$$;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000082', true);

do $$
declare
  fingerprint text := current_setting('dayflow_test.atomic_fingerprint');
  payload text := (select btrim(body, E'\n') from atomic_payload);
  receipt record;
begin
  if exists (select from public.dayflow_cloud_import_receipts())
    or exists (select from public.activity_sessions) then
    raise exception 'The other account could see cloud data or receipts';
  end if;
  begin
    perform public.dayflow_verify_cloud_import(1, fingerprint);
    raise exception 'The other account could verify the first account’s receipt';
  exception when insufficient_privilege then null;
  end;

  -- One matching legacy row under a different cloud UUID may be reused.
  insert into public.activity_sessions (session_key, id, activity, category, description, started_at, ended_at, duration_seconds)
    select '00000000-0000-4000-8000-000000000083', id, activity, category, description, started_at, ended_at, duration_seconds
    from jsonb_populate_record(null::public.activity_sessions, payload::jsonb->'rows'->'activity_sessions'->1);
  select * into receipt from public.dayflow_import_cloud(payload, auth.uid());
  if receipt.fingerprint <> fingerprint or receipt.summary->>'already_present' <> '1'
    or (select count(*) from public.activity_sessions) <> 3
    or not (select verified from public.dayflow_verify_cloud_import(1, receipt.fingerprint)) then
    raise exception 'The legacy row was not reused or verified in the correct account';
  end if;
end
$$;

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
begin
  begin
    perform public.dayflow_import_cloud('{}', null);
    raise exception 'Anonymous import was permitted';
  exception when insufficient_privilege then null;
  end;
end
$$;

rollback;
