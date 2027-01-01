-- When the free AI calls for the day run out, a job waits an hour and keeps its three tries.
do $do$
declare d text := pg_get_functiondef('private.run_waiting_line()'::regprocedure); a text := 'if j.attempts >= 3 then';
begin
  if position(a in d) = 0 then raise exception 'run_waiting_line has changed'; end if;
  execute replace(d, a, 'if why ilike ''%per-day%'' then
        update public.jobs set status = ''waiting'', attempts = greatest(j.attempts - 1, 0), next_try_at = now() + interval ''1 hour'', last_error = ''Daily AI limit reached. Trying again in an hour'' where id = j.id;
      elsif j.attempts >= 3 then');
end $do$;
