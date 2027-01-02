-- Tests for decisions, Compliance and access. Run with tests/database/run.sh. Nothing is kept.
\set ON_ERROR_STOP on
\pset pager off
create table public.t_done (name text);
-- Act as one of the staff, run something, and check the answer or the refusal.
create function public.t_as(p text) returns void language plpgsql as $$
declare u uuid := md5(p)::uuid;
begin
  insert into auth.users values (u) on conflict do nothing;
  insert into public.sign_ins (user_id, staff_id) select u, p where exists (select 1 from public.staff where id = p) on conflict do nothing;
  perform set_config('request.jwt.claim.sub', u::text, false);
end $$;
create function public.t_refused(p_who text, p_sql text, p_says text) returns void language plpgsql as $$
declare msg text;
begin
  perform public.t_as(p_who); set local role authenticated;
  begin execute p_sql; exception when others then msg := sqlerrm; end;
  reset role;
  if msg is null then raise exception 'NOT REFUSED: % ran %', p_who, p_sql; end if;
  if position(p_says in msg) = 0 then raise exception 'WRONG REFUSAL: % said "%", expected "%"', p_sql, msg, p_says; end if;
  insert into public.t_done values (p_who || ' refused: ' || msg);
end $$;
create function public.t_ok(p_who text, p_sql text) returns void language plpgsql as $$
begin perform public.t_as(p_who); set local role authenticated; execute p_sql; reset role; insert into public.t_done values (p_who || ' ok: ' || left(p_sql, 90)); end $$;
create function public.t_sees(p_who text, p_sql text, p_want text) returns void language plpgsql as $$
declare got text;
begin perform public.t_as(p_who); set local role authenticated; execute p_sql into got; reset role;
  if got is distinct from p_want then raise exception '% saw %, expected %: %', p_who, got, p_want, p_sql; end if; insert into public.t_done values (p_who || ' sees: ' || p_want); end $$;

-- A file with a few facts, judged by the rules.
create function public.t_file(p_id text, p_result text, p_status text default 'complete', p_scan int default 0, p_recommends text default null) returns uuid language plpgsql as $$
declare run uuid; a uuid; doc uuid;
begin
  insert into public.submissions (id, business_name, received_on) values (p_id, 'Business ' || p_id, '2027-01-04') on conflict do nothing;
  insert into public.documents (submission_id, file_name, mime_type, storage_path) values (p_id, 'application.pdf', 'application/pdf', p_id || '/application.pdf') on conflict (submission_id, file_name) do update set mime_type = excluded.mime_type returning id into doc;
  insert into public.agent_runs (submission_id, agent, model, prompt_version, status) values (p_id, 'reader', 'test', 't', 'done') returning id into run;
  insert into public.facts (submission_id, run_id, grp, item_no, field, value, document_id) values (p_id, run, 'general', 0, 'business_name', 'Business ' || p_id, doc), (p_id, run, 'location', 1, 'insured_value', '100000', doc), (p_id, run, 'location', 2, 'insured_value', '200000', doc);
  insert into public.assessments (submission_id, run_id, rule_version, engine_version, assessed_as_of, status, result, who_can_quote, queue, checks, gaps, sanctions_hits, facts_to_confirm, figures)
    values (p_id, run, 1, 'test', '2027-01-04', p_status, p_result, '-', case p_result when 'stopped' then 'compliance' when 'outside' then 'quick_decision' else 'ranked' end, '[]', '[]', case p_result when 'stopped' then '[{"given":"A","listed":"B"}]'::jsonb else '[]' end, p_scan, '{"total_value":300000}') returning id into a;
  if p_recommends is not null then insert into public.risk_summaries (submission_id, run_id, assessment_id, business, strengths, worries, unknowns, recommendation, reason, questions, guidance_used) values (p_id, run, a, 'b', '[]', '[]', '[]', p_recommends, 'r', '[]', '[]'); end if;
  return a;
end $$;
create function public.t_decide(p_id text, p_action text, p_why text default null, p_to text default null, p_reason text default 'A clear written reason') returns text language sql as $$
  select format('select public.decide(%L, %L, %L, %L, %L, %L)', p_id, (select id from public.assessments where submission_id = p_id order by created_at desc limit 1), p_action, p_reason, p_why, p_to) $$;

-- Who may decide what
select t_file('F1', 'fits', p_recommends => 'quote'); select t_file('F2', 'review', p_recommends => 'refer'); select t_file('F3', 'outside', p_recommends => 'decline'); select t_file('F4', 'fits', 'incomplete'); select t_file('F5', 'stopped', 'stopped'); select t_file('F6', 'fits', p_scan => 3); select t_file('F7', 'review', p_recommends => 'decline'); select t_file('F8', 'fits', p_recommends => 'refer');
select t_refused('nobody', t_decide('F1', 'quote'), 'Choose who you are');
select t_refused('amy', t_decide('F1', 'quote'), 'Only an underwriter');
select t_refused('grace', t_decide('F1', 'quote'), 'Only an underwriter');
select t_refused('laura', t_decide('F1', 'quote', p_reason => 'ok'), 'Write a reason');
select t_refused('laura', t_decide('F1', 'decline'), 'Say why you chose differently');
select t_ok('laura', t_decide('F1', 'quote'));
select t_refused('david', t_decide('F1', 'decline', 'I do not agree with it'), 'already decided by Laura Kim');
select t_refused('laura', t_decide('F2', 'quote'), 'over a limit');
select t_refused('laura', t_decide('F2', 'refer'), 'Choose who to refer');
select t_ok('laura', t_decide('F2', 'refer', p_to => 'senior_underwriter'));
select t_refused('david', t_decide('F2', 'decline', 'I do not agree with it'), 'referred to the senior underwriter');
select t_sees('helen', $$select stage || '/' || refer_to from public.work_list where submission_id = 'F2'$$, 'referred/senior_underwriter');
select t_refused('helen', t_decide('F2', 'refer', p_to => 'senior_underwriter'), 'more senior than you');
select t_ok('helen', t_decide('F2', 'quote'));
select t_sees('helen', $$select differs::text from public.decisions where submission_id = 'F2' and action = 'quote'$$, 'false');
select t_refused('helen', t_decide('F3', 'quote', 'A strong case for it'), 'Only the Chief Underwriting Officer');
select t_refused('robert', t_decide('F3', 'quote'), 'Say why you chose differently');
select t_ok('robert', t_decide('F3', 'quote', 'A strong case for it'));
select t_sees('robert', $$select exception::text || differs::text from public.decisions where submission_id = 'F3'$$, 'truetrue');
select t_refused('helen', t_decide('F7', 'quote'), 'Say why you chose differently');
select t_refused('laura', t_decide('F8', 'quote'), 'Say why you chose differently');
select t_refused('laura', t_decide('F4', 'quote'), 'still missing');
select t_ok('laura', t_decide('F4', 'decline'));
select t_refused('robert', t_decide('F5', 'decline'), 'with Compliance');

-- Facts from a scan, and answers from the broker
select t_refused('laura', t_decide('F6', 'quote'), 'Compare them with the documents');
select t_refused('grace', $$select public.confirm_facts('F6', (select id from public.assessments where submission_id = 'F6'))$$, 'assistant or underwriter');
select t_ok('amy', $$select public.confirm_facts('F6', (select id from public.assessments where submission_id = 'F6'))$$);
insert into public.questions (submission_id, topic, who, raised_by, question, status) values ('F6', 't', 'broker', 'x', 'q?', 'sent');
select t_refused('laura', t_decide('F6', 'quote'), 'has not answered a question');
update public.questions set status = 'answered' where submission_id = 'F6';
insert into public.fact_updates (submission_id, grp, item_no, field, value, source, status) values ('F6', 'location', 1, 'insured_value', '150000', 'broker_reply_1.txt', 'proposed');
select t_refused('laura', t_decide('F6', 'quote'), 'nobody has confirmed');
update public.fact_updates set status = 'confirmed', decided_by = 'Amy Ross', decided_at = now() where submission_id = 'F6';
insert into public.fact_updates (submission_id, grp, item_no, field, value, source, status, decided_by, decided_at) values ('F6', 'location', 2, 'removed', 'yes', 'broker_reply_1.txt', 'confirmed', 'Amy Ross', now());
-- The file changes while someone has it open
create temp table old as select t_decide('F6', 'quote') q; select pg_sleep(0.01); insert into public.assessments select (jsonb_populate_record(a, jsonb_build_object('id', gen_random_uuid(), 'created_at', clock_timestamp()))).* from public.assessments a where submission_id = 'F6';
select t_refused('laura', (select q from old), 'changed since you opened it');
select t_ok('laura', t_decide('F6', 'quote'));
select t_sees('laura', $$select (data->'locations')::text from public.policy_system where submission_id = 'F6'$$, '[{"insured_value": "150000"}]');
select t_sees('laura', $$select jsonb_array_length(used->'facts') || '/' || jsonb_array_length(used->'changes') || '/' || (used->'scan_check'->>'by') from public.decisions where submission_id = 'F6'$$, '3/2/Amy Ross');

-- Undoing a decision
select t_refused('amy', $$select public.reopen('F6', 'Clicked the wrong button')$$, 'as senior as');
select t_refused('helen', $$select public.reopen('F3', 'I think this is wrong')$$, 'as senior as Robert Hale');
select t_ok('david', $$select public.reopen('F6', 'Clicked the wrong button')$$);
select t_sees('laura', $$select stage from public.work_list where submission_id = 'F6'$$, 'ready');
select t_sees('laura', $$select string_agg(status, ',' order by received_at) from public.policy_system where submission_id = 'F6'$$, 'quote,withdrawn');

-- Compliance
select t_sees('laura', $$select stage || coalesce(result, '/nothing else') from public.work_list where submission_id = 'F5'$$, 'with_compliance/nothing else');
select t_sees('laura', $$select count(*)::text from public.assessments where submission_id = 'F5'$$, '0');
select t_sees('laura', $$select count(*)::text from public.sanctions_list$$, '0');
select t_sees('grace', $$select count(*)::text from public.assessments where submission_id = 'F5'$$, '1');
select t_refused('robert', $$select public.settle_match('F5', (select id from public.assessments where submission_id = 'F5'), 'cleared', 'Different birth date')$$, 'Only Compliance');
select t_refused('grace', $$select public.settle_match('F1', (select id from public.assessments where submission_id = 'F1'), 'cleared', 'Different birth date')$$, 'no open match');
select t_ok('grace', $$select public.settle_match('F5', (select id from public.assessments where submission_id = 'F5'), 'cleared', 'Different birth date')$$);
do $$ begin if (select count(*) from net.calls where url like '%/rules') <> 1 then raise exception 'rules were not asked to run again'; end if; end $$;
select pg_sleep(0.01); select t_file('F5', 'fits');
select t_sees('laura', $$select stage from public.work_list where submission_id = 'F5'$$, 'ready');
select t_sees('laura', $$select count(*)::text || (select count(*) from public.compliance_reviews) || (select count(*) from public.logbook where action like 'compliance%') from public.assessments where submission_id = 'F5'$$, '100');

-- Two papers disagree: nobody quotes until a named person settles it
create function public.t_conflict(p_id text, p_detail text) returns void language sql as $$
  insert into public.assessments (submission_id, run_id, rule_version, engine_version, assessed_as_of, status, result, who_can_quote, queue, checks, gaps, sanctions_hits, facts_to_confirm, figures)
    select submission_id, run_id, rule_version, engine_version, assessed_as_of, status, result, who_can_quote, queue, checks, jsonb_build_array(jsonb_build_object('kind', 'conflict', 'item', 'Closing time', 'detail', p_detail)), sanctions_hits, facts_to_confirm, figures from public.assessments where submission_id = p_id order by created_at desc limit 1 $$;
create function public.t_settle(p_id text, p_item text, p_reason text) returns text language sql as $$ select format('select public.settle_conflict(%L, %L, %L, %L)', p_id, (select id from public.assessments where submission_id = p_id order by created_at desc limit 1), p_item, p_reason) $$;
select t_file('C1', 'fits'); select pg_sleep(0.01); select t_conflict('C1', '6 pm or 2 am');
select t_refused('laura', t_decide('C1', 'quote'), 'Two papers disagree, or something needs confirming: Closing time');
select t_refused('nobody', t_settle('C1', 'Closing time', 'The broker confirmed 6 pm'), 'Choose who you are');
select t_refused('grace', t_settle('C1', 'Closing time', 'The broker confirmed 6 pm'), 'An assistant or underwriter');
select t_refused('amy', t_settle('C1', 'Closing time', 'ok'), 'Write down what you found out');
select t_refused('amy', t_settle('C1', 'Something else', 'The broker confirmed 6 pm'), 'nothing to settle');
select t_ok('amy', t_settle('C1', 'Closing time', 'The broker confirmed 6 pm'));
select t_refused('amy', t_settle('C1', 'Closing time', 'The broker confirmed 6 pm'), 'nothing to settle');
select t_sees('laura', $$select count(*)::text from public.logbook where submission_id = 'C1' and action = 'conflict_settled' and actor = 'Amy Ross'$$, '1');
select pg_sleep(0.01); select t_conflict('C1', '6 pm or 3 am');
select t_refused('laura', t_decide('C1', 'quote'), 'Two papers disagree');
select t_ok('laura', t_settle('C1', 'Closing time', 'The broker confirmed it again'));
select t_ok('laura', t_decide('C1', 'quote'));
select t_sees('laura', $$select jsonb_array_length(used->'settled')::text || (used->'settled'->0->>'by') from public.decisions where submission_id = 'C1'$$, '2Amy Ross');
select t_file('C2', 'fits'); select pg_sleep(0.01); select t_conflict('C2', '6 pm or 2 am');
select t_ok('laura', t_decide('C2', 'decline'));

-- The record
select t_refused('laura', $$select public.file_record('F1')$$, 'Only Compliance');
select t_sees('grace', $$select (public.file_record('F3')->'decisions'->0->>'person')$$, 'Robert Hale');
select t_sees('grace', $$select public.check_logbook()->>'intact'$$, 'true');
select t_refused('robert', $$insert into public.decisions (submission_id) values ('F1')$$, 'permission denied');
select t_refused('grace', $$delete from public.logbook$$, 'permission denied');
do $$ declare t text; begin foreach t in array array['decisions','policy_system','compliance_reviews','fact_checks','settled_conflicts'] loop
  begin execute format('delete from public.%I', t); raise exception 'NOT REFUSED %', t; exception when others then if sqlerrm like 'NOT REFUSED%' then raise; end if; end; end loop; end $$;
-- Someone with full database access changes an old line. The check must notice.
alter table public.logbook disable trigger logbook_no_change; update public.logbook set actor = 'Someone Else' where id = (select min(id) + 1 from public.logbook); alter table public.logbook enable trigger logbook_no_change;
select t_sees('grace', $$select public.check_logbook()->>'intact'$$, 'false');
-- A signed-in visitor who has not chosen a person sees only the list of people.
select t_sees('nobody', $$select (select count(*) from public.staff) || '/' || (select count(*) from public.submissions) || '/' || (select count(*) from public.facts) || '/' || (select count(*) from public.logbook)$$, '7/0/0/0');
do $$ begin set local role anon; begin perform 1 from public.submissions; raise exception 'NOT REFUSED'; exception when insufficient_privilege then null; end; end $$;
select t_refused('robert', 'select public.internal_token()', 'permission denied');
select count(*) || ' checks passed' as result from public.t_done;
