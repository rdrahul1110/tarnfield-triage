-- People, decisions, Compliance, the policy system stand-in, and who may see what.
-- The screens can only read tables. Every change goes through one of the functions below, which check the person first.

-- 1. People. In this demo you pick who you are. A real version would use Tarnfield's own login.
create table public.staff (
  id text primary key, name text not null unique, title text not null,
  role text not null check (role in ('assistant','underwriter','senior_underwriter','chief','compliance'))
);
insert into public.staff (id, name, title, role) values
  ('amy', 'Amy Ross', 'Underwriting assistant', 'assistant'),
  ('tom', 'Tom Becker', 'Underwriting assistant', 'assistant'),
  ('laura', 'Laura Kim', 'Underwriter', 'underwriter'),
  ('david', 'David Osei', 'Underwriter', 'underwriter'),
  ('helen', 'Helen Marsh', 'Senior underwriter', 'senior_underwriter'),
  ('robert', 'Robert Hale', 'Chief Underwriting Officer', 'chief'),
  ('grace', 'Grace Lin', 'Compliance lead', 'compliance');
create table public.sign_ins (user_id uuid primary key references auth.users(id) on delete cascade, staff_id text not null references public.staff(id), at timestamptz not null default now());
create index on public.sign_ins (staff_id);

create function private.me() returns public.staff language sql stable security definer set search_path = '' as $$
  select s.* from public.staff s join public.sign_ins i on i.staff_id = s.id where i.user_id = (select auth.uid()) $$;
create function private.my_role() returns text language sql stable security definer set search_path = '' as $$ select (private.me()).role $$;
-- Underwriters can only go as high as their own level.
create function private.level(p_role text) returns int language sql immutable set search_path = '' as $$
  select case p_role when 'underwriter' then 1 when 'senior_underwriter' then 2 when 'chief' then 3 else 0 end $$;
create function private.must_be_signed_in() returns public.staff language plpgsql stable security definer set search_path = '' as $$
declare p public.staff := private.me();
begin if p.id is null then raise exception 'Choose who you are first'; end if; return p; end $$;
create function private.note(p_sub text, p_type text, p_actor text, p_action text, p_detail jsonb) returns void language sql security definer set search_path = '' as $$
  insert into public.logbook (submission_id, actor_type, actor, action, detail) values (p_sub, p_type, p_actor, p_action, p_detail) $$;

create function public.sign_in_as(p_staff text) returns public.staff language plpgsql security definer set search_path = '' as $$
declare s public.staff;
begin
  if (select auth.uid()) is null then raise exception 'Not signed in'; end if;
  select * into s from public.staff where id = p_staff;
  if s.id is null then raise exception 'No such person'; end if;
  insert into public.sign_ins (user_id, staff_id) values ((select auth.uid()), s.id) on conflict (user_id) do update set staff_id = excluded.staff_id, at = now();
  return s;
end $$;

-- 2. Decisions. Each row keeps a copy of everything the person had in front of them.
create table public.decisions (
  id uuid primary key default gen_random_uuid(),
  submission_id text not null references public.submissions(id),
  action text not null check (action in ('quote','decline','refer','reopen')),
  staff_id text not null references public.staff(id), person text not null, role text not null,
  reason text not null check (length(trim(reason)) >= 10),
  recommendation text check (recommendation in ('quote','decline','refer')),
  differs boolean not null default false, why_different text,
  exception boolean not null default false,
  refer_to text check (refer_to in ('senior_underwriter','chief')),
  assessment_id uuid not null references public.assessments(id),
  summary_id uuid references public.risk_summaries(id),
  used jsonb not null,
  created_at timestamptz not null default clock_timestamp(),
  check (not differs or length(trim(why_different)) >= 10), check ((action = 'refer') = (refer_to is not null))
);
create index on public.decisions (submission_id, created_at desc); create index on public.decisions (staff_id);
create index on public.decisions (assessment_id); create index on public.decisions (summary_id);
create trigger decisions_no_change before update or delete on public.decisions for each row execute function private.no_change();

-- A person has compared the facts that code could not check, such as those on a scan, with the documents.
create table public.fact_checks (
  run_id uuid primary key references public.agent_runs(id), submission_id text not null references public.submissions(id),
  staff_id text not null references public.staff(id), person text not null, facts int not null, created_at timestamptz not null default clock_timestamp()
);
create index on public.fact_checks (submission_id); create index on public.fact_checks (staff_id);
create trigger fact_checks_no_change before update or delete on public.fact_checks for each row execute function private.no_change();

-- 3. Compliance settles a possible sanctions match.
create table public.compliance_reviews (
  id uuid primary key default gen_random_uuid(), submission_id text not null references public.submissions(id), assessment_id uuid not null references public.assessments(id),
  outcome text not null check (outcome in ('cleared','blocked')), matches jsonb not null, reason text not null check (length(trim(reason)) >= 10),
  staff_id text not null references public.staff(id), person text not null, created_at timestamptz not null default clock_timestamp()
);
create index on public.compliance_reviews (submission_id, created_at desc); create index on public.compliance_reviews (assessment_id); create index on public.compliance_reviews (staff_id);
create trigger compliance_reviews_no_change before update or delete on public.compliance_reviews for each row execute function private.no_change();

-- 4. Stand-in for Tarnfield's policy system. It receives the checked details, so nobody types them again.
create sequence public.policy_reference start 1001;
create table public.policy_system (
  reference text primary key default 'TCI-' || nextval('public.policy_reference'), submission_id text not null references public.submissions(id),
  decision_id uuid not null unique references public.decisions(id), status text not null check (status in ('quote','declined','withdrawn')),
  data jsonb not null, received_at timestamptz not null default clock_timestamp()
);
create index on public.policy_system (submission_id, received_at desc);
create trigger policy_system_no_change before update or delete on public.policy_system for each row execute function private.no_change();

-- Facts as they stand after confirmed corrections. Same logic as applyUpdates in rules/engine.ts.
create function private.final_facts(p_sub text, p_run uuid) returns table (grp text, item_no int, field text, value text, source text) language sql stable security definer set search_path = '' as $$
  with u as (select distinct on (x.grp, x.item_no, x.field) x.grp, x.item_no, x.field, x.value, x.source from public.fact_updates x where x.submission_id = p_sub and x.status = 'confirmed' order by x.grp, x.item_no, x.field, x.decided_at desc, x.id desc),
  gone as (select u.grp, u.item_no from u where u.field = 'removed' and u.value = 'yes'),
  every as (
    select f.grp, f.item_no, f.field, f.value, d.file_name as source from public.facts f left join public.documents d on d.id = f.document_id
      where f.run_id = p_run and not exists (select 1 from u where u.grp = f.grp and u.item_no = f.item_no and u.field = f.field)
    union all select u.grp, u.item_no, u.field, u.value, u.source from u where u.field <> 'removed')
  select e.* from every e where not exists (select 1 from gone g where g.grp = e.grp and g.item_no = e.item_no) $$;

create function private.policy_data(p_sub text, a public.assessments) returns jsonb language sql stable security definer set search_path = '' as $$
  with f as (select * from private.final_facts(p_sub, a.run_id) where value is not null),
  -- When documents disagree, the application is used first, as in the rules.
  g as (select distinct on (field) field, value from f where grp = 'general' order by field, (source = 'application.pdf') desc nulls last, source),
  items as (select grp, item_no, jsonb_object_agg(field, value) as o from f where grp <> 'general' group by grp, item_no)
  select jsonb_build_object('business', (select jsonb_object_agg(field, value) from g),
    'locations', coalesce((select jsonb_agg(o order by item_no) from items where grp = 'location'), '[]'), 'claims', coalesce((select jsonb_agg(o order by item_no) from items where grp = 'claim'), '[]'),
    'figures', a.figures, 'differences_between_documents', (select coalesce(jsonb_agg(x), '[]') from jsonb_array_elements(a.gaps) x where x->>'kind' = 'conflict')) $$;

-- True while a file is stopped for a possible sanctions match, or blocked. Others may know it is with Compliance, but not why.
create function private.with_compliance(p_sub text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select a.result = 'stopped' from public.assessments a where a.submission_id = p_sub order by a.created_at desc limit 1), false) $$;
create function private.sees_compliance() returns boolean language sql stable security definer set search_path = '' as $$ select coalesce(private.my_role() in ('compliance','chief'), false) $$;

-- 5. Where each file stands. Worked out from the record, so it can never disagree with it.
create view public.work_list with (security_invoker = true) as
  select s.id as submission_id, s.business_name, s.received_on, q.id as assessment_id, q.result, q.status as file_status, q.total_points, q.start_date, q.facts_to_confirm, q.who_can_quote,
    case when c.outcome = 'blocked' then 'blocked' when private.with_compliance(s.id) then 'with_compliance' when q.id is null then 'being_read'
      when d.action = 'quote' then 'quoted' when d.action = 'decline' then 'declined' when d.action = 'refer' then 'referred'
      when q.status = 'incomplete' and q.result <> 'outside' then 'needs_information' else 'ready' end as stage,
    d.refer_to, d.person as last_person, d.reason as last_reason, d.created_at as last_decision_at,
    w.waiting_for_broker, private.working_days(s.received_on::timestamp at time zone 'America/New_York', coalesce((select value::date::timestamp at time zone 'America/New_York' from public.app_settings where name = 'demo_date'), now())) as days_waiting
  from public.submissions s
  left join public.current_queue q on q.submission_id = s.id
  left join lateral (select * from public.decisions x where x.submission_id = s.id order by x.created_at desc limit 1) d on true
  left join lateral (select outcome from public.compliance_reviews x where x.submission_id = s.id order by x.created_at desc limit 1) c on true
  left join lateral (select count(*)::int as waiting_for_broker from public.questions x where x.submission_id = s.id and x.status = 'sent' and x.who = 'broker') w on true;

-- 6. Making a decision.
create function private.what_was_used(p_sub text, a public.assessments, r public.risk_summaries) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('file', file_name, 'path', storage_path) order by file_name), '[]') from public.documents where submission_id = p_sub),
    'facts', (select coalesce(jsonb_agg(jsonb_build_object('group', f.grp, 'item', f.item_no, 'field', f.field, 'value', f.value, 'document', d.file_name, 'page', f.page, 'quote', f.quote, 'checked_by_code', f.source_verified) order by f.grp, f.item_no, f.field), '[]') from public.facts f left join public.documents d on d.id = f.document_id where f.run_id = a.run_id),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('group', grp, 'item', item_no, 'field', field, 'value', value, 'quote', quote, 'source', source, 'confirmed_by', decided_by, 'at', decided_at) order by decided_at, id), '[]') from public.fact_updates where submission_id = p_sub and status = 'confirmed'),
    'scan_check', (select jsonb_build_object('by', person, 'facts', facts, 'at', created_at) from public.fact_checks where run_id = a.run_id),
    'rules', jsonb_build_object('limits_version', a.rule_version, 'engine', a.engine_version, 'result', a.result, 'status', a.status, 'checks', a.checks, 'gaps', a.gaps, 'figures', a.figures),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('question', question, 'status', status, 'answer', answer) order by created_at, id), '[]') from public.questions where submission_id = p_sub and status <> 'replaced'),
    'summary', case when r.id is null then null else jsonb_build_object('business', r.business, 'strengths', r.strengths, 'worries', r.worries, 'unknowns', r.unknowns, 'recommendation', r.recommendation, 'reason', r.reason, 'guidance', r.guidance_used,
      'model', (select model from public.agent_runs where id = r.run_id), 'prompt', (select prompt_version from public.agent_runs where id = r.run_id)) end) $$;

create function public.decide(p_submission text, p_assessment uuid, p_action text, p_reason text, p_why_different text default null, p_refer_to text default null)
returns public.decisions language plpgsql security definer set search_path = '' as $$
declare p public.staff := private.must_be_signed_in(); mine int := private.level(p.role); q public.assessments; r public.risk_summaries; d public.decisions; last public.decisions; needs int; sent int; diff boolean;
begin
  perform pg_advisory_xact_lock(hashtext('decide:' || p_submission));
  if mine = 0 then raise exception 'Only an underwriter can make this decision'; end if;
  if p_action is null or p_action not in ('quote','decline','refer') then raise exception 'Choose quote, decline or refer'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Write a reason for your decision'; end if;
  select * into q from public.assessments where submission_id = p_submission order by created_at desc limit 1;
  if q.id is null then raise exception 'This file has not been checked against the limits yet'; end if;
  if q.result = 'stopped' then raise exception 'This file is with Compliance'; end if;
  if q.id is distinct from p_assessment then raise exception 'This file has changed since you opened it. Read it again before you decide'; end if;
  select * into last from public.decisions where submission_id = p_submission order by created_at desc limit 1;
  if last.action in ('quote','decline') then raise exception 'This file was already decided by %. Reopen it first', last.person; end if;
  if last.action = 'refer' and mine < private.level(last.refer_to) then raise exception 'This file was referred to the %', case last.refer_to when 'chief' then 'Chief Underwriting Officer' else 'senior underwriter' end; end if;

  needs := case q.result when 'fits' then 1 when 'review' then 2 else 3 end;
  if p_action = 'quote' then
    if q.status <> 'complete' then raise exception 'Something is still missing, so this file cannot be quoted yet'; end if;
    if mine < needs then raise exception 'This file is over a limit. Only the % can quote it', case needs when 3 then 'Chief Underwriting Officer' else 'senior underwriter or Chief Underwriting Officer' end; end if;
    if exists (select 1 from public.fact_updates where submission_id = p_submission and status = 'proposed') then raise exception 'The broker''s answers have changes that nobody has confirmed yet'; end if;
    select count(*) into sent from public.questions where submission_id = p_submission and status = 'sent' and who = 'broker';
    if sent > 0 then raise exception 'The broker has not answered % yet. Wait, or close the question with a reason', case sent when 1 then 'a question' else sent || ' questions' end; end if;
    if q.facts_to_confirm > 0 and not exists (select 1 from public.fact_checks where run_id = q.run_id) then raise exception 'Some facts could not be checked by code. Compare them with the documents first'; end if;
  elsif p_action = 'refer' then
    if p_refer_to is null or p_refer_to not in ('senior_underwriter','chief') then raise exception 'Choose who to refer this to'; end if;
    if private.level(p_refer_to) <= mine then raise exception 'Refer this to someone more senior than you'; end if;
  end if;

  -- Only a summary written from the latest check counts. If the AI is down, a person can still decide.
  select * into r from public.risk_summaries where assessment_id = q.id order by created_at desc limit 1;
  -- "Refer" is followed once someone senior enough makes the decision.
  diff := r.id is not null and p_action <> r.recommendation and not (r.recommendation = 'refer' and mine >= greatest(needs, 2));
  if diff and length(trim(coalesce(p_why_different, ''))) < 10 then raise exception 'The recommendation is to %. Say why you chose differently', r.recommendation; end if;

  insert into public.decisions (submission_id, action, staff_id, person, role, reason, recommendation, differs, why_different, exception, refer_to, assessment_id, summary_id, used)
    values (p_submission, p_action, p.id, p.name, p.role, trim(p_reason), r.recommendation, diff, case when diff then trim(p_why_different) end, p_action = 'quote' and q.result = 'outside', case when p_action = 'refer' then p_refer_to end, q.id, r.id, private.what_was_used(p_submission, q, r)) returning * into d;
  perform private.note(p_submission, 'person', p.name, case p_action when 'quote' then 'quoted' when 'decline' then 'declined' else 'referred' end,
    jsonb_build_object('decision_id', d.id, 'role', p.role, 'reason', d.reason, 'recommendation', d.recommendation, 'differs', d.differs, 'why_different', d.why_different, 'exception', d.exception, 'refer_to', d.refer_to));
  if p_action <> 'refer' then
    insert into public.policy_system (submission_id, decision_id, status, data) values (p_submission, d.id, case p_action when 'quote' then 'quote' else 'declined' end, private.policy_data(p_submission, q));
    perform private.note(p_submission, 'system', 'policy_system', 'details_passed_on', jsonb_build_object('decision_id', d.id, 'reference', (select reference from public.policy_system where decision_id = d.id)));
  end if;
  return d;
end $$;

-- Undo a quote or decline. The first decision stays in the record.
create function public.reopen(p_submission text, p_reason text) returns public.decisions language plpgsql security definer set search_path = '' as $$
declare p public.staff := private.must_be_signed_in(); last public.decisions; d public.decisions; q public.assessments;
begin
  perform pg_advisory_xact_lock(hashtext('decide:' || p_submission));
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Write a reason for reopening this file'; end if;
  select * into last from public.decisions where submission_id = p_submission order by created_at desc limit 1;
  if last.action is null or last.action not in ('quote','decline') then raise exception 'This file has not been decided'; end if;
  if private.level(p.role) < private.level(last.role) then raise exception 'Only someone as senior as % can reopen this file', last.person; end if;
  select * into q from public.assessments where submission_id = p_submission order by created_at desc limit 1;
  insert into public.decisions (submission_id, action, staff_id, person, role, reason, assessment_id, used) values (p_submission, 'reopen', p.id, p.name, p.role, trim(p_reason), q.id, jsonb_build_object('reopened_decision', last.id)) returning * into d;
  insert into public.policy_system (submission_id, decision_id, status, data) values (p_submission, d.id, 'withdrawn', jsonb_build_object('withdrawn_decision', last.id));
  perform private.note(p_submission, 'person', p.name, 'reopened', jsonb_build_object('decision_id', d.id, 'reason', d.reason, 'reopened_decision', last.id));
  return d;
end $$;

create function public.confirm_facts(p_submission text, p_assessment uuid) returns public.fact_checks language plpgsql security definer set search_path = '' as $$
declare p public.staff := private.must_be_signed_in(); q public.assessments; f public.fact_checks;
begin
  if p.role = 'compliance' then raise exception 'An assistant or underwriter checks the facts'; end if;
  select * into q from public.assessments where submission_id = p_submission order by created_at desc limit 1;
  if q.result = 'stopped' then raise exception 'This file is with Compliance'; end if;
  if q.id is null or q.id is distinct from p_assessment then raise exception 'This file has changed since you opened it. Read it again first'; end if;
  if q.facts_to_confirm = 0 then raise exception 'There is nothing to confirm on this file'; end if;
  if exists (select 1 from public.fact_checks where run_id = q.run_id) then raise exception 'These facts were already confirmed'; end if;
  insert into public.fact_checks (run_id, submission_id, staff_id, person, facts) values (q.run_id, p_submission, p.id, p.name, q.facts_to_confirm) returning * into f;
  perform private.note(p_submission, 'person', p.name, 'facts_confirmed', jsonb_build_object('facts', f.facts, 'run_id', q.run_id));
  return f;
end $$;

-- 7. Compliance. Clearing a match makes the rules check the file again, without that match.
create function public.settle_match(p_submission text, p_assessment uuid, p_outcome text, p_reason text) returns public.compliance_reviews language plpgsql security definer set search_path = '' as $$
declare p public.staff := private.must_be_signed_in(); q public.assessments; c public.compliance_reviews;
begin
  perform pg_advisory_xact_lock(hashtext('decide:' || p_submission));
  if p.role <> 'compliance' then raise exception 'Only Compliance can settle a possible sanctions match'; end if;
  if p_outcome is null or p_outcome not in ('cleared','blocked') then raise exception 'Choose cleared or blocked'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Write down what you checked'; end if;
  select * into q from public.assessments where submission_id = p_submission order by created_at desc limit 1;
  if q.result is distinct from 'stopped' then raise exception 'This file has no open match'; end if;
  if q.id is distinct from p_assessment then raise exception 'This file has changed since you opened it. Read it again first'; end if;
  insert into public.compliance_reviews (submission_id, assessment_id, outcome, matches, reason, staff_id, person) values (p_submission, q.id, p_outcome, q.sanctions_hits, trim(p_reason), p.id, p.name) returning * into c;
  perform private.note(p_submission, 'person', p.name, 'compliance_' || p_outcome, jsonb_build_object('review_id', c.id, 'matches', c.matches, 'reason', c.reason));
  if p_outcome = 'cleared' then perform private.call_function('rules', jsonb_build_object('submission_id', p_submission)); end if;
  return c;
end $$;

-- The whole story of one file, for an auditor.
create function public.file_record(p_submission text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.sees_compliance() then raise exception 'Only Compliance and the Chief Underwriting Officer can open the full record'; end if;
  return (select jsonb_build_object('submission', to_jsonb(s),
    'decisions', (select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]') from public.decisions d where d.submission_id = s.id),
    'compliance', (select coalesce(jsonb_agg(to_jsonb(c) order by c.created_at), '[]') from public.compliance_reviews c where c.submission_id = s.id),
    'policy_system', (select coalesce(jsonb_agg(to_jsonb(x) order by x.received_at), '[]') from public.policy_system x where x.submission_id = s.id),
    'logbook', (select coalesce(jsonb_agg(to_jsonb(l) order by l.id), '[]') from public.logbook l where l.submission_id = s.id)) from public.submissions s where s.id = p_submission);
end $$;

-- Recalculates every seal in the logbook. Any changed or removed line in the middle breaks the chain.
create function public.check_logbook() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare bad bigint; n bigint;
begin
  if not private.sees_compliance() then raise exception 'Only Compliance and the Chief Underwriting Officer can check the logbook'; end if;
  select count(*), min(id) filter (where hash is distinct from want or prev_hash is distinct from before) into n, bad from (
    select l.*, lag(l.hash) over (order by l.id) as before, encode(sha256(convert_to(concat_ws('|', coalesce(l.prev_hash, 'start'), l.id, extract(epoch from l.at), l.submission_id, l.actor_type, l.actor, l.action, l.detail::text), 'UTF8')), 'hex') as want from public.logbook l) x;
  return jsonb_build_object('entries', n, 'intact', bad is null, 'first_problem', bad);
end $$;

-- 8. Who may see what. Nobody can write to a table directly.
revoke insert, update, delete, truncate, references, trigger on all tables in schema public from anon, authenticated;
revoke select on all tables in schema public from anon;
revoke all on all sequences in schema public from anon, authenticated;
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
grant select on public.staff, public.sign_ins, public.decisions, public.fact_checks, public.compliance_reviews, public.policy_system, public.work_list, public.current_summaries to authenticated;
do $do$ declare t text; begin
  foreach t in array array['staff','sign_ins','decisions','fact_checks','compliance_reviews','policy_system'] loop execute format('alter table public.%I enable row level security', t); end loop;
  foreach t in array array['submissions','documents','agent_runs','facts','fact_updates','questions','emails','broker_replies','risk_summaries','rule_sets','app_settings','guidance_notes','jobs','decisions','fact_checks','policy_system'] loop
    execute format('create policy "signed in staff can read" on public.%I for select to authenticated using ((select private.my_role()) is not null)', t);
  end loop;
end $do$;
create policy "anyone choosing who they are" on public.staff for select to authenticated using (true);
create policy "your own sign in" on public.sign_ins for select to authenticated using (user_id = (select auth.uid()));
create policy "hidden while with compliance" on public.assessments for select to authenticated using ((select private.sees_compliance()) or ((select private.my_role()) is not null and result <> 'stopped' and not private.with_compliance(submission_id)));
create policy "compliance and chief" on public.compliance_reviews for select to authenticated using ((select private.sees_compliance()));
create policy "compliance and chief" on public.sanctions_list for select to authenticated using ((select private.sees_compliance()));
create policy "no sanctions details for others" on public.logbook for select to authenticated using ((select private.sees_compliance()) or ((select private.my_role()) is not null and not private.with_compliance(submission_id) and action not like 'compliance\_%' and detail->>'status' is distinct from 'stopped' and not (actor = 'checker' and action = 'refused')));
create policy "staff can open submission documents" on storage.objects for select to authenticated using (bucket_id = 'submissions' and (select private.my_role()) is not null and exists (select 1 from public.documents d where d.storage_path = name));

revoke execute on all functions in schema private from public, anon, authenticated;
grant execute on function private.my_role(), private.sees_compliance(), private.with_compliance(text), private.working_days(timestamptz, timestamptz) to authenticated;
revoke execute on function public.sign_in_as(text), public.decide(text, uuid, text, text, text, text), public.reopen(text, text), public.confirm_facts(text, uuid), public.settle_match(text, uuid, text, text), public.file_record(text), public.check_logbook() from public, anon;
grant execute on function public.sign_in_as(text), public.decide(text, uuid, text, text, text, text), public.reopen(text, text), public.confirm_facts(text, uuid), public.settle_match(text, uuid, text, text), public.file_record(text), public.check_logbook() to authenticated;
