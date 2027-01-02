-- Two entries in the same instant could take their numbers before queueing, so a few links pointed the wrong way.
-- Now an entry gets its number and time only when it has its turn, so the numbers have no gaps.
alter table public.logbook alter column id drop identity;
create or replace function private.logbook_seal() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7421);
  select l.id + 1, l.hash into new.id, new.prev_hash from public.logbook l order by l.id desc limit 1;
  new.id := coalesce(new.id, 1); new.at := clock_timestamp();
  new.hash := encode(sha256(convert_to(concat_ws('|', coalesce(new.prev_hash,'start'), new.id, extract(epoch from new.at), new.submission_id, new.actor_type, new.actor, new.action, new.detail::text),'UTF8')),'hex');
  return new;
end $$;

-- Seal every older line together, inside the chain itself. A changed or missing old line no longer matches.
insert into public.logbook (actor_type, actor, action, detail)
  select 'system', 'logbook', 'checkpoint', jsonb_build_object('up_to', max(id), 'entries', count(*), 'seal', encode(sha256(convert_to(string_agg(hash, '' order by id), 'UTF8')), 'hex')) from public.logbook having count(*) > 0;

create or replace function public.check_logbook() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.logbook; upto bigint; bad bigint; n bigint; old_ok boolean := true;
begin
  if not private.sees_compliance() then raise exception 'Only Compliance and the Chief Underwriting Officer can check the logbook'; end if;
  select * into c from public.logbook where actor = 'logbook' and action = 'checkpoint' order by id limit 1;
  upto := coalesce((c.detail->>'up_to')::bigint, 0);
  if c.id is not null then
    select count(*) = (c.detail->>'entries')::bigint and encode(sha256(convert_to(string_agg(hash, '' order by id), 'UTF8')), 'hex') = c.detail->>'seal' into old_ok from public.logbook where id <= upto;
  end if;
  -- Every line must match its own seal. After the checkpoint, every line must also follow the one before it.
  select count(*), min(id) filter (where hash is distinct from want or (id > upto and prev_hash is distinct from before)) into n, bad from (
    select l.*, lag(l.hash) over (order by l.id) as before, encode(sha256(convert_to(concat_ws('|', coalesce(l.prev_hash, 'start'), l.id, extract(epoch from l.at), l.submission_id, l.actor_type, l.actor, l.action, l.detail::text), 'UTF8')), 'hex') as want from public.logbook l) x;
  return jsonb_build_object('entries', n, 'intact', bad is null and old_ok, 'first_problem', bad, 'older_lines_intact', old_ok);
end $$;
