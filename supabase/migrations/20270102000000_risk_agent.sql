-- Short, invented guidance for each type of business. Tarnfield would replace these with its own.
create table public.guidance_notes (business_type text primary key, points text[] not null, version int not null default 1);
alter table public.guidance_notes enable row level security;
insert into public.guidance_notes (business_type, points) values
('any', array['Repeated claims with the same cause or at the same place matter more than the total number.','A repair or improvement lowers the risk only when there is proof, such as an invoice, photos or an inspection report.','Wood frame buildings without sprinklers burn faster and do more damage.','If the current insurer is not renewing, find out why.','A large open claim can still grow.']),
('office', array['Offices are usually low risk. Look at the age of wiring, heating and roofs in buildings over 30 years old.','Check whether the owner or the tenants are responsible for repairs.']),
('shop', array['Slips and falling stock cause most liability claims. Look at flooring, shelving and cleaning routines.','Look at how much stock is kept in back rooms and whether it could block exits.']),
('bakery', array['Ovens, ducts and flour dust are the main fire risks. Look at cleaning and servicing.','Seating adds slip and burn claims.']),
('restaurant', array['Cooking fires are the main risk. Look for a fire suppression system over the cooking line and duct cleaning.','Alcohol and late closing raise the chance of injury claims.','Look at wet floors, stairs and entrances when there are slip claims.']),
('light manufacturing', array['Look at machine guarding, electrical maintenance and dust or oil build-up.','Products that fail can lead to liability claims, so find out who buys them.']),
('non-hazardous storage', array['Look at what is stored, how high it is stacked and whether the sprinklers suit it. Paper and packaging burn well.','Water damage to stock is common. Look at the roof and drains.']),
('woodworking and furniture', array['Dust and spray finishing cause most fires. Look for dust collection, a separate spray booth and safe storage of finishes.','Two or more fires suggest a control problem, not bad luck.','No sprinklers in a workshop is a serious weakness.']),
('bar', array['Look at security, closing time and staff training on refusing service.','Live music and dancing raise the chance of injury claims.']),
('hotel', array['Look at kitchens, laundry, pools and guest safety at night.','Burst pipes in unused rooms are a common cause of large water claims.']),
('food processing', array['Look at refrigeration, insulated panels and cleaning chemicals.','Contaminated food can cause many claims at once.']),
('building contractor', array['Look at the type and height of the work and the use of subcontractors.','Work involving heat, such as welding or roofing, is a common cause of fires.']),
('nightclub', array['Crowding, alcohol and blocked exits can cause severe injuries. Tarnfield does not usually insure this type.']);

create table public.risk_summaries (
  id uuid primary key default gen_random_uuid(), submission_id text not null references public.submissions(id), run_id uuid not null references public.agent_runs(id), assessment_id uuid not null references public.assessments(id),
  business text not null, strengths jsonb not null, worries jsonb not null, unknowns jsonb not null,
  recommendation text not null check (recommendation in ('quote','decline','refer')), reason text not null, questions jsonb not null, guidance_used jsonb not null, created_at timestamptz not null default clock_timestamp()
);
create index on public.risk_summaries (submission_id, created_at desc); create index on public.risk_summaries (run_id); create index on public.risk_summaries (assessment_id);
alter table public.risk_summaries enable row level security;
create trigger risk_summaries_no_change before update or delete on public.risk_summaries for each row execute function private.no_change();
-- Shows the newest page for each file, and whether the rules have run again since it was written.
create view public.current_summaries with (security_invoker = true) as
  select distinct on (r.submission_id) r.*, (r.assessment_id <> q.id) as out_of_date from public.risk_summaries r join public.current_queue q on q.submission_id = r.submission_id order by r.submission_id, r.created_at desc;
