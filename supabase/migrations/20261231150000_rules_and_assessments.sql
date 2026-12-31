create table public.app_settings (name text primary key, value text not null, note text);
create table public.sanctions_list (id int generated always as identity primary key, name text not null unique, kind text not null);
create table public.coast_distance (address text not null, zip text not null, miles numeric not null, primary key (address, zip));
create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  submission_id text not null references public.submissions(id),
  run_id uuid not null references public.agent_runs(id),
  rule_version int not null references public.rule_sets(version),
  engine_version text not null,
  assessed_as_of date not null,
  status text not null check (status in ('complete','incomplete','stopped')),
  result text not null check (result in ('fits','review','outside','no_result','stopped')),
  who_can_quote text not null,
  queue text not null check (queue in ('ranked','quick_decision','compliance')),
  start_date date,
  checks jsonb not null, gaps jsonb not null, sanctions_hits jsonb not null, points jsonb, total_points int,
  facts_to_confirm int not null default 0,
  figures jsonb not null,
  created_at timestamptz not null default clock_timestamp()
);
create index on public.assessments (submission_id, created_at desc);
create index on public.assessments (run_id);
create index on public.assessments (rule_version);
-- Old answers are part of the record, so they cannot be changed.
create function private.no_change() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'Saved results cannot be changed. Run the rules again instead'; end $$;
create trigger assessments_no_change before update or delete on public.assessments for each row execute function private.no_change();
create view public.current_queue with (security_invoker = true) as
  with latest as (select distinct on (submission_id) * from public.assessments order by submission_id, created_at desc)
  select l.*, s.business_name, s.received_on,
    case when l.queue = 'ranked' then rank() over (partition by l.queue order by l.total_points desc, l.start_date asc nulls last, l.submission_id) end as position
  from latest l join public.submissions s on s.id = l.submission_id;
alter table public.app_settings enable row level security;
alter table public.sanctions_list enable row level security;
alter table public.coast_distance enable row level security;
alter table public.assessments enable row level security;
insert into public.app_settings values ('demo_date', '2027-01-04', 'The day the demo pretends it is, so start dates and queue points stay the same. Delete this row to use the real date.');
-- Invented stand-ins for a demo. Not the real sanctions list and not measured distances.
insert into public.sanctions_list (name, kind) values ('VELMARSH, Dorian', 'Individual'), ('Quillstone Maritime Holdings', 'Entity');
insert into public.coast_distance (address, zip, miles) values ('118 Orchard St', '17602', 85), ('42 Mill Rd', '17401', 80), ('905 Grant Ave', '44311', 380), ('210 Ponce Pl', '30308', 220), ('77 Station Sq', '30030', 215), ('1450 Lake Dr', '30060', 235), ('33 River Walk', '31201', 150), ('600 Commerce Way', '37210', 380), ('18 Gallatin Pike', '37206', 380), ('241 Market St', '37902', 290), ('909 Tryon Plaza', '28202', 165), ('15 Patton Ave', '28801', 230), ('3300 Causeway Rd', '29464', 4), ('81 Depot Ln', '29201', 100), ('512 Freight St', '28206', 165), ('4400 Lumber Rd', '76705', 185), ('120 Industrial Loop', '76504', 165), ('9 Showroom Ct', '78745', 150), ('64 Main St', '60540', 680), ('702 Oak Ave', '60505', 690), ('2100 Smallman Yard', '15222', 290), ('48 Canal St', '16507', 350), ('400 Campbell Ct', '24011', 200), ('26 Court Sq', '24504', 155), ('310 Preston Ave', '22903', 115);
