create extension if not exists pg_net;
create schema if not exists private;
revoke all on schema private from anon, authenticated;

create table public.submissions (
  id text primary key,
  business_name text,
  received_on date not null,
  status text not null default 'received' check (status in ('received','reading','read','needs_check','failed')),
  created_at timestamptz not null default now()
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  submission_id text not null references public.submissions(id),
  file_name text not null,
  mime_type text not null,
  storage_path text not null,
  sha256 text not null,
  created_at timestamptz not null default now(),
  unique (submission_id, file_name)
);
create table public.agent_runs (
  id uuid primary key default gen_random_uuid(),
  submission_id text not null references public.submissions(id),
  agent text not null,
  model text not null,
  prompt_version text not null,
  status text not null default 'running' check (status in ('running','done','failed')),
  steps int not null default 0,
  input_tokens int not null default 0,
  output_tokens int not null default 0,
  summary text,
  error text,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index on public.agent_runs (submission_id, started_at desc);
create table public.facts (
  id uuid primary key default gen_random_uuid(),
  submission_id text not null references public.submissions(id),
  run_id uuid not null references public.agent_runs(id),
  grp text not null check (grp in ('general','location','claim')),
  item_no int not null default 0,
  field text not null,
  value text,
  document_id uuid references public.documents(id),
  page int,
  quote text,
  confidence numeric check (confidence between 0 and 1),
  source_verified boolean not null default false,
  needs_check boolean not null default false,
  created_at timestamptz not null default now(),
  unique nulls not distinct (run_id, grp, item_no, field, document_id)
);
create index on public.facts (submission_id);
create index on public.facts (document_id);
create table public.rule_sets (
  version int primary key,
  rules jsonb not null,
  active boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index one_active_rule_set on public.rule_sets (active) where active;

create table public.logbook (
  id bigint generated always as identity primary key,
  at timestamptz not null default clock_timestamp(),
  submission_id text references public.submissions(id),
  actor_type text not null check (actor_type in ('agent','rule','person','system')),
  actor text not null,
  action text not null,
  detail jsonb not null default '{}',
  prev_hash text,
  hash text
);
create index on public.logbook (submission_id, id);
create function private.logbook_seal() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(7421);
  select l.hash into new.prev_hash from public.logbook l order by l.id desc limit 1;
  new.hash := encode(sha256(convert_to(concat_ws('|', coalesce(new.prev_hash,'start'), new.id, extract(epoch from new.at), new.submission_id, new.actor_type, new.actor, new.action, new.detail::text),'UTF8')),'hex');
  return new;
end $$;
create trigger logbook_seal before insert on public.logbook for each row execute function private.logbook_seal();
create function private.logbook_block() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'The logbook cannot be changed or deleted'; end $$;
create trigger logbook_no_change before update or delete on public.logbook for each row execute function private.logbook_block();
create trigger logbook_no_truncate before truncate on public.logbook for each statement execute function private.logbook_block();

alter table public.submissions enable row level security;
alter table public.documents enable row level security;
alter table public.agent_runs enable row level security;
alter table public.facts enable row level security;
alter table public.rule_sets enable row level security;
alter table public.logbook enable row level security;

insert into storage.buckets (id, name, public) values ('submissions','submissions',false) on conflict do nothing;

create table private.run_tokens (name text primary key, token text not null);
insert into private.run_tokens values ('internal', encode(extensions.gen_random_bytes(32),'hex'));
create function public.check_run_token(t text) returns boolean language sql security definer set search_path = '' stable as $$
  select exists (select 1 from private.run_tokens r where r.token = t) $$;
revoke all on function public.check_run_token(text) from public, anon, authenticated;
grant execute on function public.check_run_token(text) to service_role;

insert into public.rule_sets(version, active, rules) values (1, true, '{"states":["TX","FL","GA","NC","SC","TN","VA","OH","PA","IL"],"business_types":{"fits":["office","shop","bakery","restaurant","light manufacturing","non-hazardous storage"],"review":["woodworking and furniture","bar","hotel","food processing","building contractor"],"outside":["fireworks and explosives","chemical plant","nightclub","mining","waste and recycling"]},"limits":{"total_value":{"fits_max":25000000,"review_max":50000000},"largest_building":{"fits_max":10000000,"review_max":20000000},"claims_count_5y":{"fits_max":2,"review_max":4},"claims_cost_5y":{"fits_max":100000,"review_max":500000},"coast_miles":{"review_at_or_below":10},"alcohol_share":{"fits_max":0.25,"review_max":0.5}},"queue_points":{"start_within_7_days":30,"start_8_to_14_days":15,"start_later":0,"fits":30,"review":15,"no_result_yet":15,"value_over_10m":20,"value_10m_or_less_or_unknown":10,"complete":20,"incomplete":0}}');

alter table public.documents alter column sha256 drop not null;
