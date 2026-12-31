-- One file is read at a time. A failed file is tried three times, then a person is alerted.
create extension if not exists pg_cron;
create table public.jobs (
  id bigint generated always as identity primary key,
  submission_id text not null references public.submissions(id),
  status text not null default 'waiting' check (status in ('waiting','running','done','needs_person')),
  attempts int not null default 0,
  next_try_at timestamptz not null default now(),
  started_at timestamptz, finished_at timestamptz, last_error text,
  created_at timestamptz not null default now()
);
-- The same file cannot be in the line twice.
create unique index one_open_job on public.jobs (submission_id) where status in ('waiting','running');
create index on public.jobs (status, next_try_at);
alter table public.jobs enable row level security;

create function private.run_waiting_line() returns void language plpgsql security definer set search_path = '' as $$
declare j public.jobs; r public.agent_runs; tok text;
begin
  if not pg_try_advisory_xact_lock(7422) then return; end if;
  -- 1. Check on the file being read now.
  for j in select * from public.jobs where status = 'running' loop
    select * into r from public.agent_runs a where a.submission_id = j.submission_id and a.started_at >= j.started_at order by a.started_at desc limit 1;
    if r.status = 'done' then
      update public.jobs set status = 'done', finished_at = now(), last_error = null where id = j.id;
    elsif r.status = 'failed' or j.started_at < now() - interval '4 minutes' then
      if j.attempts >= 3 then
        update public.jobs set status = 'needs_person', finished_at = now(), last_error = coalesce(r.error, 'No answer in 4 minutes') where id = j.id;
        insert into public.logbook (submission_id, actor_type, actor, action, detail) values (j.submission_id, 'system', 'waiting_line', 'needs_person', jsonb_build_object('attempts', j.attempts, 'error', left(coalesce(r.error, 'No answer in 4 minutes'), 300)));
      else
        update public.jobs set status = 'waiting', next_try_at = now() + make_interval(mins => j.attempts), last_error = coalesce(r.error, 'No answer in 4 minutes') where id = j.id;
      end if;
    end if;
  end loop;
  -- 2. If nothing is running, call the next number.
  if exists (select 1 from public.jobs where status = 'running') then return; end if;
  select * into j from public.jobs where status = 'waiting' and next_try_at <= now() order by created_at, id limit 1;
  if j.id is null then return; end if;
  update public.jobs set status = 'running', attempts = attempts + 1, started_at = clock_timestamp() where id = j.id;
  select token into tok from private.run_tokens where name = 'internal';
  perform net.http_post('https://mdqvswpdfjjnisgbrsam.supabase.co/functions/v1/reader', jsonb_build_object('submission_id', j.submission_id), '{}'::jsonb, jsonb_build_object('content-type', 'application/json', 'x-run-token', tok), 30000);
end $$;
revoke all on function private.run_waiting_line() from public, anon, authenticated;
select cron.schedule('waiting-line', '20 seconds', 'select private.run_waiting_line()');
