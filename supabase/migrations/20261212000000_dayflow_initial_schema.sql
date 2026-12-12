begin;

-- Match the whitespace that JavaScript trim() and /\s+/ remove or collapse.
create function public.dayflow_normalize_whitespace(value text) returns text
language sql immutable strict set search_path = pg_catalog
as $$
  select btrim(regexp_replace(value collate "C",
    U&'[\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]+', ' ', 'g'))
$$;

-- JavaScript counts supplementary characters as two UTF-16 code units.
create function public.dayflow_text_length(value text) returns integer
language sql immutable strict set search_path = pg_catalog
as $$
  select char_length(regexp_replace(value collate "C", U&'[\+010000-\+10FFFF]', 'xx', 'g'))
$$;

-- DayFlow uses four-digit proleptic Gregorian years, including ISO year 0000.
create function public.dayflow_is_calendar_date(value text) returns boolean
language plpgsql immutable strict set search_path = pg_catalog
as $$
declare
  iso_year integer;
begin
  if char_length(value) <> 10 or value collate "C" !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    return false;
  end if;
  iso_year := left(value, 4)::integer;
  -- Year 2000 has the same Gregorian leap-day rule as year 0000.
  perform make_date(case when iso_year = 0 then 2000 else iso_year end,
    substring(value from 6 for 2)::integer, right(value, 2)::integer);
  return true;
exception when datetime_field_overflow then
  return false;
end
$$;

create table public.activity_sessions (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  session_key uuid not null default gen_random_uuid(),
  -- A backup may contain blank or repeated IDs. Store the original JSON scalar and type.
  id json not null check (json_typeof(id) in ('number', 'string')),
  activity text not null,
  category text,
  description text,
  -- Preserve the original Date.parse-compatible strings, including year 0000.
  started_at text not null check (started_at <> ''),
  ended_at text check (ended_at <> ''),
  duration_seconds double precision not null check (duration_seconds >= 0 and duration_seconds < 'Infinity'),
  primary key (user_id, session_key)
);

create table public.custom_activities (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  -- Preserve spelling and repeats from existing activity lists.
  name text not null check (public.dayflow_normalize_whitespace(name) <> ''),
  position integer not null default 0 check (position >= 0),
  primary key (user_id, id)
);
create index custom_activities_by_position on public.custom_activities (user_id, position);

create table public.active_timers (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (btrim(id) <> ''),
  activity text not null,
  description text,
  started_at text not null check (started_at <> ''),
  running_since timestamptz,
  elapsed_milliseconds double precision not null default 0
    check (elapsed_milliseconds >= 0 and elapsed_milliseconds < 'Infinity'),
  running boolean not null default true,
  check (not running or running_since is not null)
);

create table public.journal_entries (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (btrim(id) <> ''),
  kind text not null check (kind in ('diary', 'notebook', 'inspiration')),
  entry_date text collate "C" not null check (public.dayflow_is_calendar_date(entry_date)),
  content jsonb not null check (jsonb_typeof(content) = 'object' and (content->>'type' = 'doc') is true),
  mood text,
  category text,
  author text,
  reflection jsonb check (reflection is null or (jsonb_typeof(reflection) = 'object' and (reflection->>'type' = 'doc') is true)),
  title text,
  tags text[],
  favourite boolean not null default false,
  created_at text not null check (created_at <> ''),
  updated_at text not null check (updated_at <> ''),
  legacy_inspiration jsonb check (legacy_inspiration is null or (kind = 'inspiration' and jsonb_typeof(legacy_inspiration) = 'object')),
  primary key (user_id, id),
  check (kind <> 'inspiration' or (category ~ '[^[:space:]]') is true)
);
create index journal_entries_by_day on public.journal_entries (user_id, kind, entry_date desc);

create table public.journal_drafts (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (btrim(id) <> ''),
  -- This is a soft reference. The app lets users save a draft as a new entry after its original is deleted.
  entry_id text check (btrim(entry_id) <> ''),
  base_revision text,
  fields jsonb not null check (jsonb_typeof(fields) = 'object' and
    (fields->>'type' in ('diary', 'notebook', 'inspiration')) is true),
  updated_at text not null check (updated_at <> ''),
  primary key (user_id, id),
  check ((entry_id is null) = (base_revision is null))
);

create table public.notebook_categories (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g'))) between 1 and 80),
  name_key text generated always as (lower(btrim(regexp_replace(name, '[[:space:]]+', ' ', 'g')))) stored,
  position integer not null default 0 check (position >= 0),
  primary key (user_id, name_key)
);

create table public.goal_categories (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (public.dayflow_text_length(public.dayflow_normalize_whitespace(name)) between 1 and 80),
  name_key text generated always as (lower(public.dayflow_normalize_whitespace(name))) stored,
  position integer not null default 0 check (position >= 0),
  primary key (user_id, name_key),
  check (name_key not in ('education', 'career', 'health & fitness', 'personal development', 'finance', 'other'))
);

create table public.goals (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (public.dayflow_normalize_whitespace(id) <> ''),
  model_version integer not null default 2 check (model_version = 2),
  title text not null check (public.dayflow_normalize_whitespace(title) <> ''),
  description text not null default '',
  -- Built-in and custom names share this field. Category changes also reassign affected goals.
  category text not null check (public.dayflow_text_length(public.dayflow_normalize_whitespace(category)) between 1 and 80),
  kind text not null check (kind in ('short', 'long', 'recurring')),
  recurrence text check (recurrence in ('daily', 'weekly', 'monthly')),
  unit text not null check (unit in ('hours', 'minutes', 'sessions', 'days', 'tasks', 'books', 'custom')),
  custom_unit text not null default '',
  target_value numeric not null check (target_value > 0 and target_value <= 9007199254740991),
  method text not null check (method in ('manual', 'automatic', 'hybrid')),
  -- A goal can track a built-in name or a name found only in activity history.
  activity text not null default '',
  start_date text collate "C" not null check (public.dayflow_is_calendar_date(start_date)),
  deadline text collate "C" check (public.dayflow_is_calendar_date(deadline)),
  state text not null default 'active' check (state in ('active', 'paused', 'archived')),
  pauses jsonb not null default '[]'::jsonb check (jsonb_typeof(pauses) = 'array'),
  legacy_goal jsonb check (jsonb_typeof(legacy_goal) = 'object'),
  primary key (user_id, id),
  check ((kind = 'recurring') = (recurrence is not null)),
  check (unit <> 'custom' or public.dayflow_normalize_whitespace(custom_unit) <> ''),
  check (deadline is null or deadline >= start_date)
);

create table public.goal_manual_entries (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id text not null,
  entry_date text collate "C" not null check (public.dayflow_is_calendar_date(entry_date)),
  -- The local validator requires a nonempty key and preserves its whitespace.
  unit text not null check (char_length(unit) > 0),
  quantity numeric not null check (quantity > 0 and quantity <= 9007199254740991 and (unit <> 'days' or quantity = 1)),
  primary key (user_id, goal_id, entry_date, unit),
  foreign key (user_id, goal_id) references public.goals(user_id, id) on delete cascade
);

create table public.goal_periods (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  goal_id text not null,
  period_key text not null,
  start_date text collate "C" not null check (public.dayflow_is_calendar_date(start_date)),
  end_date text collate "C" check (public.dayflow_is_calendar_date(end_date)),
  automatic numeric not null check (automatic between 0 and 9007199254740991),
  manual numeric not null check (manual between 0 and 9007199254740991),
  target numeric not null check (target > 0 and target <= 9007199254740991),
  unit text not null check (public.dayflow_normalize_whitespace(unit) <> ''),
  completed boolean not null default false,
  -- Saved rule and credited session IDs survive changes to or deletion of source sessions.
  session_credits jsonb check (session_credits is null or (end_date is not null and jsonb_typeof(session_credits) = 'object')),
  primary key (user_id, goal_id, period_key),
  foreign key (user_id, goal_id) references public.goals(user_id, id) on delete cascade,
  -- Match the local reader, which preserves older keys with extra segments.
  check ((end_date is null and period_key = 'once') or
    (end_date is not null and end_date >= start_date and period_key ~ '^(daily|weekly|monthly):'
      and right(period_key, 11) = ':' || start_date))
);

create table public.planner_days (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_date date not null,
  intention text not null default '' check (char_length(intention) <= 280),
  accomplished text not null default '' check (char_length(accomplished) <= 2000),
  unexpected text not null default '' check (char_length(unexpected) <= 2000),
  learned text not null default '' check (char_length(learned) <= 2000),
  grateful text not null default '' check (char_length(grateful) <= 2000),
  improve text not null default '' check (char_length(improve) <= 2000),
  primary key (user_id, plan_date)
);

create table public.planner_tasks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (btrim(id) <> ''),
  plan_date date not null,
  title text not null check (btrim(title) <> '' and char_length(title) <= 160),
  description text not null default '' check (char_length(description) <= 1000),
  priority text not null default 'Medium' check (priority in ('High', 'Medium', 'Low')),
  start_time time,
  end_time time,
  status text not null default 'pending' check (status in ('pending', 'completed', 'postponed', 'cancelled')),
  position integer not null check (position >= 0),
  top_priority_rank smallint check (top_priority_rank between 1 and 3),
  primary key (user_id, id),
  foreign key (user_id, plan_date) references public.planner_days(user_id, plan_date) on delete cascade,
  unique (user_id, plan_date, position) deferrable initially immediate,
  unique (user_id, plan_date, top_priority_rank) deferrable initially immediate,
  check (start_time is null or end_time is null or end_time >= start_time)
);

create table public.planner_habits (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  id text not null check (btrim(id) <> ''),
  title text not null check (btrim(title) <> '' and char_length(title) <= 160),
  start_date date not null,
  end_date date,
  primary key (user_id, id),
  check (end_date is null or end_date >= start_date)
);

create table public.planner_habit_checks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  habit_id text not null,
  check_date date not null,
  completed boolean not null,
  primary key (user_id, habit_id, check_date),
  foreign key (user_id, habit_id) references public.planner_habits(user_id, id) on delete cascade
);
create index planner_habit_checks_by_day on public.planner_habit_checks (user_id, check_date);

-- These tables reserve storage for later phases. This migration does not generate or upload any changes.
create table public.sync_changes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  revision bigint not null check (revision > 0),
  entity_type text not null check (btrim(entity_type) <> ''),
  entity_key text not null check (btrim(entity_key) <> ''),
  operation text not null check (operation in ('upsert', 'delete')),
  changed_at timestamptz not null default now(),
  primary key (user_id, revision)
);

create table public.sync_operations (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  operation_id uuid not null,
  device_id uuid not null,
  applied_at timestamptz not null default now(),
  receipt jsonb not null default '{}'::jsonb check (jsonb_typeof(receipt) = 'object'),
  primary key (user_id, operation_id)
);

create table public.device_imports (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  device_id uuid not null,
  source_fingerprint text not null check (btrim(source_fingerprint) <> ''),
  status text not null default 'pending' check (status in ('pending', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  progress jsonb not null default '{}'::jsonb check (jsonb_typeof(progress) = 'object'),
  primary key (user_id, device_id, source_fingerprint),
  check ((status = 'completed') = (completed_at is not null))
);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'activity_sessions', 'custom_activities', 'active_timers', 'journal_entries', 'journal_drafts',
    'notebook_categories', 'goals', 'goal_manual_entries', 'goal_periods', 'goal_categories',
    'planner_days', 'planner_tasks', 'planner_habits', 'planner_habit_checks',
    'sync_changes', 'sync_operations', 'device_imports'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format('create policy owner_access on public.%I for all to authenticated
      using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))', table_name);
  end loop;
end
$$;

commit;
