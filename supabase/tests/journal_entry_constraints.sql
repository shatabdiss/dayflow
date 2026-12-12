-- Run after applying the initial migration to a disposable database.
begin;

insert into auth.users (id, email)
values ('00000000-0000-4000-8000-000000000003', 'dayflow-journal@example.test');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000003', true);

do $$
declare
  document constant jsonb := '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"A journal entry"}]}]}';
  missing_category text;
begin
  insert into public.journal_entries
    (id, kind, entry_date, content, category, author, reflection, created_at, updated_at)
  values
    ('diary', 'diary', '2026-12-12', document, null, null, null, now(), now()),
    ('notebook', 'notebook', '2026-12-12', document, null, null, null, now(), now()),
    ('no-optional-fields', 'inspiration', '2026-12-12', document, 'Motivation', null, null, now(), now()),
    ('author-only', 'inspiration', '2026-12-12', document, 'Motivation', 'Source', null, now(), now()),
    ('reflection-only', 'inspiration', '2026-12-12', document, 'Motivation', null, document, now(), now()),
    ('both-fields', 'inspiration', '2026-12-12', document, 'Motivation', 'Source', document, now(), now());

  if (select count(*) from public.journal_entries) <> 6 then
    raise exception 'Expected all six valid journal entries';
  end if;

  foreach missing_category in array array[null, '', '   ', E'\t\n'] loop
    begin
      insert into public.journal_entries (id, kind, entry_date, content, category, created_at, updated_at)
      values ('missing-category', 'inspiration', '2026-12-12', document, missing_category, now(), now());
      raise exception 'Inspiration accepted a missing or blank category';
    exception when check_violation then null;
    end;
  end loop;

  begin
    update public.journal_entries set reflection = '{}'::jsonb where id = 'author-only';
    raise exception 'Inspiration accepted an invalid reflection document';
  exception when check_violation then null;
  end;
end
$$;

rollback;
