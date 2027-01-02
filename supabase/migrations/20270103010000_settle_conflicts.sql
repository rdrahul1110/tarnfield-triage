-- When two papers disagree, a named person settles it, with a reason, before anyone can quote.
create table public.settled_conflicts (
  id uuid primary key default gen_random_uuid(), submission_id text not null references public.submissions(id), item text not null, detail text not null,
  reason text not null check (length(trim(reason)) >= 10), staff_id text not null references public.staff(id), person text not null, created_at timestamptz not null default clock_timestamp(),
  unique (submission_id, item, detail)
);
create index on public.settled_conflicts (staff_id);
create trigger settled_conflicts_no_change before update or delete on public.settled_conflicts for each row execute function private.no_change();

-- The disagreements nobody has settled. The wording is compared too, so if the figures change, it opens again.
create function private.open_conflicts(p_sub text, p_gaps jsonb) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(g), '[]') from jsonb_array_elements(p_gaps) g where g->>'kind' = 'conflict'
    and not exists (select 1 from public.settled_conflicts s where s.submission_id = p_sub and s.item = g->>'item' and s.detail = g->>'detail') $$;

create function public.settle_conflict(p_submission text, p_assessment uuid, p_item text, p_reason text) returns setof public.settled_conflicts language plpgsql security definer set search_path = '' as $$
declare p public.staff := private.must_be_signed_in(); q public.assessments; g jsonb; c public.settled_conflicts;
begin
  perform pg_advisory_xact_lock(hashtext('decide:' || p_submission));
  if p.role = 'compliance' then raise exception 'An assistant or underwriter settles this'; end if;
  if length(trim(coalesce(p_reason, ''))) < 10 then raise exception 'Write down what you found out'; end if;
  select * into q from public.assessments where submission_id = p_submission order by created_at desc limit 1;
  if q.result = 'stopped' then raise exception 'This file is with Compliance'; end if;
  if q.id is null or q.id is distinct from p_assessment then raise exception 'This file has changed since you opened it. Read it again first'; end if;
  if not exists (select 1 from jsonb_array_elements(private.open_conflicts(p_submission, q.gaps)) x where x->>'item' = p_item) then raise exception 'There is nothing to settle under that name'; end if;
  for g in select x from jsonb_array_elements(private.open_conflicts(p_submission, q.gaps)) x where x->>'item' = p_item loop
    insert into public.settled_conflicts (submission_id, item, detail, reason, staff_id, person) values (p_submission, p_item, g->>'detail', trim(p_reason), p.id, p.name) returning * into c;
    perform private.note(p_submission, 'person', p.name, 'conflict_settled', jsonb_build_object('item', c.item, 'detail', c.detail, 'reason', c.reason));
    return next c;
  end loop;
end $$;

create or replace function private.what_was_used(p_sub text, a public.assessments, r public.risk_summaries) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'documents', (select coalesce(jsonb_agg(jsonb_build_object('file', file_name, 'path', storage_path) order by file_name), '[]') from public.documents where submission_id = p_sub),
    'facts', (select coalesce(jsonb_agg(jsonb_build_object('group', f.grp, 'item', f.item_no, 'field', f.field, 'value', f.value, 'document', d.file_name, 'page', f.page, 'quote', f.quote, 'checked_by_code', f.source_verified) order by f.grp, f.item_no, f.field), '[]') from public.facts f left join public.documents d on d.id = f.document_id where f.run_id = a.run_id),
    'changes', (select coalesce(jsonb_agg(jsonb_build_object('group', grp, 'item', item_no, 'field', field, 'value', value, 'quote', quote, 'source', source, 'confirmed_by', decided_by, 'at', decided_at) order by decided_at, id), '[]') from public.fact_updates where submission_id = p_sub and status = 'confirmed'),
    'scan_check', (select jsonb_build_object('by', person, 'facts', facts, 'at', created_at) from public.fact_checks where run_id = a.run_id),
    'settled', (select coalesce(jsonb_agg(jsonb_build_object('item', item, 'detail', detail, 'by', person, 'reason', reason, 'at', created_at) order by created_at), '[]') from public.settled_conflicts where submission_id = p_sub),
    'rules', jsonb_build_object('limits_version', a.rule_version, 'engine', a.engine_version, 'result', a.result, 'status', a.status, 'checks', a.checks, 'gaps', a.gaps, 'figures', a.figures),
    'questions', (select coalesce(jsonb_agg(jsonb_build_object('question', question, 'status', status, 'answer', answer) order by created_at, id), '[]') from public.questions where submission_id = p_sub and status <> 'replaced'),
    'summary', case when r.id is null then null else jsonb_build_object('business', r.business, 'strengths', r.strengths, 'worries', r.worries, 'unknowns', r.unknowns, 'recommendation', r.recommendation, 'reason', r.reason, 'guidance', r.guidance_used,
      'model', (select model from public.agent_runs where id = r.run_id), 'prompt', (select prompt_version from public.agent_runs where id = r.run_id)) end) $$;

create or replace function public.decide(p_submission text, p_assessment uuid, p_action text, p_reason text, p_why_different text default null, p_refer_to text default null)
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
    if jsonb_array_length(private.open_conflicts(p_submission, q.gaps)) > 0 then raise exception 'Two papers disagree, or something needs confirming: %. Settle it first', private.open_conflicts(p_submission, q.gaps)->0->>'item'; end if;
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

grant select on public.settled_conflicts to authenticated;
alter table public.settled_conflicts enable row level security;
create policy "signed in staff can read" on public.settled_conflicts for select to authenticated using ((select private.my_role()) is not null);
revoke execute on function private.open_conflicts(text, jsonb) from public, anon, authenticated;
revoke execute on function public.settle_conflict(text, uuid, text, text) from public, anon;
grant execute on function public.settle_conflict(text, uuid, text, text) to authenticated;
