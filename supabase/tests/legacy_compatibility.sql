-- Run after applying the initial migration to a disposable database.
begin;

insert into auth.users (id, email)
values ('00000000-0000-4000-8000-000000000004', 'dayflow-legacy@example.test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000004', true);

do $$
declare
  legacy_timestamp constant text := '0000-02-29T12:00:00+06:00';
  goal_category constant text := 'Professional' || repeat(E'\t', 100) || U&'\00A0Writing';
begin
  insert into public.activity_sessions (id, activity, started_at, ended_at, duration_seconds) values
    ('123', 'Study', legacy_timestamp, legacy_timestamp, 0),
    ('"123"', 'Study', legacy_timestamp, null, 60),
    ('""', 'Study', legacy_timestamp, null, 120),
    ('"123"', 'Study', legacy_timestamp, null, 180);
  if (select count(distinct session_key) from public.activity_sessions) <> 4
    or (select count(*) from public.activity_sessions where id::text = '"123"' and json_typeof(id) = 'string') <> 2
    or (select count(*) from public.activity_sessions where id::text = '123' and json_typeof(id) = 'number') <> 1
    or not exists (select 1 from public.activity_sessions where id::text = '""')
    or not exists (select 1 from public.activity_sessions where started_at = legacy_timestamp and ended_at = legacy_timestamp)
  then
    raise exception 'Legacy activity IDs or timestamps did not round-trip';
  end if;

  insert into public.active_timers (id, activity, started_at, running)
  values ('legacy-timer', 'Study', legacy_timestamp, false);
  if (select started_at from public.active_timers) is distinct from legacy_timestamp then
    raise exception 'Legacy timer timestamp did not round-trip';
  end if;

  insert into public.custom_activities (name, position) values
    ('Study', 0), ('study', 1), (' study ', 2), ('Study', 3);
  if (select array_agg(name order by position) from public.custom_activities) <>
    array['Study', 'study', ' study ', 'Study'] then
    raise exception 'Existing custom activity spellings were not preserved';
  end if;

  insert into public.planner_habits (id, title, start_date) values
    ('habit-1', 'Read', '2026-12-12'), ('habit-2', 'Read', '2026-12-12');
  insert into public.planner_habit_checks (habit_id, check_date, completed) values
    ('habit-1', '2026-12-12', true), ('habit-2', '2026-12-12', false);
  if (select count(*) from public.planner_habit_checks) <> 2 then
    raise exception 'Same-name habits lost their separate checks';
  end if;

  insert into public.goals (id, title, category, kind, recurrence, unit, target_value, method, start_date, deadline)
  values ('old-goal', 'Read', goal_category, 'recurring', 'daily', 'books', 1, 'manual', '0000-02-29', '0000-03-01');
  insert into public.goal_categories (name) values (goal_category);
  insert into public.goal_manual_entries (goal_id, entry_date, unit, quantity)
  values ('old-goal', '0000-02-29', ' ', 1);
  insert into public.goal_periods (goal_id, period_key, start_date, end_date, automatic, manual, target, unit)
  values ('old-goal', 'daily:legacy:0000-02-29', '0000-02-29', '0000-02-29', 0, 1, 1, 'books');
  if not exists (select 1 from public.goals where category = goal_category and deadline = '0000-03-01')
    or not exists (select 1 from public.goal_categories where name_key = 'professional writing')
    or not exists (select 1 from public.goal_manual_entries where entry_date = '0000-02-29' and unit = ' ')
    or not exists (select 1 from public.goal_periods where period_key = 'daily:legacy:0000-02-29' and start_date = '0000-02-29')
  then
    raise exception 'Goal dates, whitespace or legacy progress keys did not round-trip';
  end if;

  insert into public.journal_entries (id, kind, entry_date, content, created_at, updated_at)
  values ('legacy-diary', 'diary', '0000-02-29', '{"type":"doc"}', legacy_timestamp, legacy_timestamp);
  insert into public.journal_drafts (id, fields, updated_at)
  values ('legacy-draft', '{"type":"diary","date":"0000-02-29"}', legacy_timestamp);
  if not exists (select 1 from public.journal_entries
    where entry_date = '0000-02-29' and created_at = legacy_timestamp and updated_at = legacy_timestamp)
    or not exists (select 1 from public.journal_drafts where fields->>'date' = '0000-02-29' and updated_at = legacy_timestamp)
  then
    raise exception 'Journal calendar dates or original timestamps did not round-trip';
  end if;

  begin
    update public.journal_entries set entry_date = '0001-02-29' where id = 'legacy-diary';
    raise exception 'An invalid leap day was accepted';
  exception when check_violation then null;
  end;

  begin
    update public.goals set category = repeat(U&'\+01F600', 41) where id = 'old-goal';
    raise exception 'A category over 80 JavaScript code units was accepted';
  exception when check_violation then null;
  end;

  begin
    update public.goal_manual_entries set unit = '' where goal_id = 'old-goal';
    raise exception 'An empty manual progress unit was accepted';
  exception when check_violation then null;
  end;

  begin
    update public.goal_periods set period_key = 'daily:legacy:0000-03-01' where goal_id = 'old-goal';
    raise exception 'A legacy key with the wrong start date was accepted';
  exception when check_violation then null;
  end;
end
$$;

rollback;
