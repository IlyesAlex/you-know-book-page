begin;

alter table public.polls add column if not exists session_id uuid;

-- Extend the status type and any status-only check while preserving existing values.
do $$
declare
  status_column record;
  status_check record;
begin
  select a.attnum, a.atttypid, t.typtype into strict status_column
  from pg_attribute a join pg_type t on t.oid = a.atttypid
  where a.attrelid = 'public.polls'::regclass and a.attname = 'status';

  if status_column.typtype = 'e' then
    execute format('alter type %s add value if not exists %L', status_column.atttypid::regtype, 'interrupted');
  end if;

  for status_check in
    select conname, pg_get_expr(conbin, conrelid) as expression
    from pg_constraint
    where conrelid = 'public.polls'::regclass and contype = 'c'
      and conkey = array[status_column.attnum]::smallint[]
  loop
    execute format('alter table public.polls drop constraint %I, add constraint %I check ((%s) or status::text = %L)',
      status_check.conname, status_check.conname, status_check.expression, 'interrupted');
  end loop;
end;
$$;

-- Serialize starting a vote and reopening its meeting across admin sessions.
create function public.guard_meeting_vote_workflow()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(803951, 1);
  if tg_table_name = 'meetings' then
    if exists (select 1 from public.polls where past_meeting_id = new.id and status = 'open') then
      raise exception 'Állítsd le a nyitott szavazást az esemény újranyitása előtt.';
    end if;
  else
    if exists (select 1 from public.polls where status = 'open') then
      raise exception 'Már van nyitott szavazás.';
    end if;
    if not exists (
      select 1 from public.meetings where id = new.past_meeting_id and is_active = false
    ) then
      raise exception 'Szavazás csak lezárt eseményhez indítható.';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_meeting_vote_workflow() from public, anon, authenticated;

create trigger guard_poll_start before insert on public.polls
for each row when (new.status = 'open') execute function public.guard_meeting_vote_workflow();

create trigger guard_meeting_reopen before update of is_active on public.meetings
for each row when (old.is_active = false and new.is_active = true)
execute function public.guard_meeting_vote_workflow();

-- A stale client cannot submit a ballot after interruption or for another voter list.
create function public.guard_vote_insert()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.polls p join public.meetings m on m.id = p.past_meeting_id
    where p.id = new.poll_id and p.status = 'open' and p.round = new.round
      and m.is_active = false and to_jsonb(m.attendees) @> jsonb_build_array(new.user_id::text)
    for share of p
  ) then
    raise exception 'Ehhez a szavazáshoz nem adható le szavazat.';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_vote_insert() from public, anon, authenticated;
create trigger guard_vote_insert before insert on public.votes
for each row execute function public.guard_vote_insert();

commit;
