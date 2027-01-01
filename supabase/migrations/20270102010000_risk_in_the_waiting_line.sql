-- The Risk agent now uses the same waiting line as the Reader, so only one of them runs at a time.
alter table public.jobs add column agent text not null default 'reader' check (agent in ('reader','risk'));
drop index public.one_open_job;
create unique index one_open_job on public.jobs (submission_id, agent) where status in ('waiting','running');

-- When the rules judge a file, and it is ready for an underwriter, a summary is asked for.
create function private.ask_for_summary() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.result in ('fits','review','outside') and (new.status = 'complete' or new.result = 'outside') then
    insert into public.jobs (submission_id, agent) values (new.submission_id, 'risk') on conflict do nothing;
  end if;
  return new;
end $$;
create trigger ask_for_summary after insert on public.assessments for each row execute function private.ask_for_summary();

create or replace function private.run_waiting_line() returns void language plpgsql security definer set search_path = '' as $$
declare j public.jobs; r public.agent_runs; why text;
begin
  if not pg_try_advisory_xact_lock(7422) then return; end if;
  -- 1. Check on the job running now.
  for j in select * from public.jobs where status = 'running' loop
    select * into r from public.agent_runs a where a.submission_id = j.submission_id and a.agent = j.agent and a.started_at >= j.started_at order by a.started_at desc limit 1;
    why := coalesce(r.error, 'No answer in 4 minutes');
    if r.status = 'done' then
      -- If the rules ran again while the summary was being written, write it once more.
      if j.agent = 'risk' and exists (select 1 from public.current_summaries s where s.submission_id = j.submission_id and s.out_of_date) then
        update public.jobs set status = 'waiting', attempts = 0, next_try_at = now() where id = j.id;
      else
        update public.jobs set status = 'done', finished_at = now(), last_error = null where id = j.id;
      end if;
    elsif r.status = 'failed' or j.started_at < now() - interval '4 minutes' then
      update public.agent_runs set status = 'failed', error = why, finished_at = now() where id = r.id and status = 'running';
      if j.attempts >= 3 then
        update public.jobs set status = 'needs_person', finished_at = now(), last_error = why where id = j.id;
        insert into public.logbook (submission_id, actor_type, actor, action, detail) values (j.submission_id, 'system', 'waiting_line', 'needs_person', jsonb_build_object('agent', j.agent, 'attempts', j.attempts, 'error', left(why, 300)));
      else
        update public.jobs set status = 'waiting', next_try_at = now() + make_interval(mins => j.attempts), last_error = why where id = j.id;
      end if;
    end if;
  end loop;
  -- 2. If nothing is running, call the next number. New files are read before summaries are written.
  if exists (select 1 from public.jobs where status = 'running') then return; end if;
  select * into j from public.jobs where status = 'waiting' and next_try_at <= now() order by (agent = 'risk'), created_at, id limit 1;
  if j.id is null then return; end if;
  update public.jobs set status = 'running', attempts = attempts + 1, started_at = clock_timestamp() where id = j.id;
  perform private.call_function(j.agent, jsonb_build_object('submission_id', j.submission_id));
end $$;
revoke all on function private.run_waiting_line(), private.ask_for_summary() from public, anon, authenticated;
