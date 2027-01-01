-- Questions, not emails, are what we track. Each stays open until it is answered or a person closes it.
create table public.broker_replies (
  id uuid primary key default gen_random_uuid(), submission_id text not null references public.submissions(id),
  number int not null, body text not null, added_by text not null, new_points jsonb not null default '[]', created_at timestamptz not null default now(), unique (submission_id, number)
);
create table public.questions (
  id uuid primary key default gen_random_uuid(), submission_id text not null references public.submissions(id), run_id uuid references public.agent_runs(id),
  parent_id uuid references public.questions(id), topic text not null, who text not null check (who in ('broker','assistant')), raised_by text not null,
  question text not null, finding text, document text, quote text,
  status text not null default 'draft' check (status in ('draft','sent','answered','replaced','closed')),
  answer text, answer_quote text, reply_id uuid references public.broker_replies(id), closed_by text, closed_at timestamptz, created_at timestamptz not null default now()
);
create table public.emails (
  id uuid primary key default gen_random_uuid(), submission_id text not null references public.submissions(id), run_id uuid references public.agent_runs(id),
  kind text not null check (kind in ('first','follow_up','underwriter','reminder')), subject text not null, body text not null, question_ids uuid[] not null,
  status text not null default 'draft' check (status in ('draft','sent','discarded')), sent_body text, sent_by text, sent_at timestamptz, created_at timestamptz not null default now(),
  -- An email counts as sent only when a named person sent it.
  check (status <> 'sent' or (sent_by is not null and sent_at is not null and sent_body is not null))
);
create table public.fact_updates (
  id uuid primary key default gen_random_uuid(), submission_id text not null references public.submissions(id), reply_id uuid references public.broker_replies(id), question_id uuid references public.questions(id),
  grp text not null check (grp in ('general','location','claim')), item_no int not null default 0, field text not null, value text, quote text, source text not null,
  status text not null default 'proposed' check (status in ('proposed','confirmed','rejected')), decided_by text, decided_at timestamptz, created_at timestamptz not null default now(),
  check (status = 'proposed' or (decided_by is not null and decided_at is not null))
);
create index on public.questions (submission_id, status); create index on public.questions (run_id); create index on public.questions (parent_id); create index on public.questions (reply_id);
create index on public.emails (submission_id, status); create index on public.emails (run_id);
create index on public.fact_updates (submission_id, status); create index on public.fact_updates (reply_id); create index on public.fact_updates (question_id);
alter table public.broker_replies enable row level security; alter table public.questions enable row level security; alter table public.emails enable row level security; alter table public.fact_updates enable row level security;

create function private.working_days(a timestamptz, b timestamptz) returns int language sql immutable set search_path = '' as $$
  select count(*)::int from generate_series((a at time zone 'America/New_York')::date + 1, (b at time zone 'America/New_York')::date, interval '1 day') d where extract(isodow from d) < 6 $$;
-- Reminders use fixed rules, not AI: after 2 working days of silence, draft one. After 2 reminders, hand it to a person.
create function private.make_reminders(p_now timestamptz default now()) returns int language plpgsql security definer set search_path = '' as $$
declare s record; made int := 0; qs text; ids uuid[]; hello text; n int;
begin
  for s in
    select q.submission_id, (select max(e.sent_at) from public.emails e where e.submission_id = q.submission_id and e.status = 'sent') as last_sent
    from public.questions q where q.status = 'sent' and q.who = 'broker' group by q.submission_id
  loop
    continue when s.last_sent is null or private.working_days(s.last_sent, p_now) < 2;
    continue when exists (select 1 from public.emails e where e.submission_id = s.submission_id and e.status = 'draft');
    -- Silence is counted from our last email that was not a reminder, or the broker's last reply.
    select count(*) into n from public.emails e where e.submission_id = s.submission_id and e.kind = 'reminder' and e.status = 'sent'
      and e.sent_at > coalesce((select max(x.sent_at) from public.emails x where x.submission_id = s.submission_id and x.kind <> 'reminder' and x.status = 'sent'), '-infinity');
    if n >= 2 then
      if not exists (select 1 from public.logbook l where l.submission_id = s.submission_id and l.action = 'broker_silent' and l.at > s.last_sent) then
        insert into public.logbook (submission_id, actor_type, actor, action, detail) values (s.submission_id, 'rule', 'reminders', 'broker_silent', '{"note":"Two reminders sent with no answer. A person should call the broker or close the file"}');
      end if;
      continue;
    end if;
    select string_agg(case when c > 1 then i || '. ' || question else question end, E'\n' order by i), array_agg(id order by i) into qs, ids
      from (select id, question, row_number() over (order by created_at, id) i, count(*) over () c from public.questions where submission_id = s.submission_id and status = 'sent' and who = 'broker') x;
    select ' ' || split_part(f.value, ' ', 1) into hello from public.facts f join public.current_queue c on c.run_id = f.run_id where c.submission_id = s.submission_id and f.field = 'broker_name' and f.value is not null limit 1;
    insert into public.emails (submission_id, kind, subject, body, question_ids)
      select s.submission_id, 'reminder', 'Reminder: ' || coalesce(b.business_name, s.submission_id), 'Hi' || coalesce(hello, '') || E',\n\nJust checking in on this one. When you have a moment, could you help with the following?\n\n' || qs || E'\n\nThanks,\n[Your name]\nTarnfield Commercial Insurance', ids
      from public.submissions b where b.id = s.submission_id;
    insert into public.logbook (submission_id, actor_type, actor, action, detail) values (s.submission_id, 'rule', 'reminders', 'reminder_drafted', jsonb_build_object('reminder', n + 1));
    made := made + 1;
  end loop;
  return made;
end $$;
revoke all on function private.make_reminders(timestamptz) from public, anon, authenticated;
select cron.schedule('reminders', '7 * * * *', 'select private.make_reminders()');
