#!/bin/sh
# Builds the whole database from the migrations on a local Postgres, then runs the tests.
set -e
cd "$(dirname "$0")/../.."
db=tarnfield_test
dropdb --if-exists $db; createdb $db
psql -q -v ON_ERROR_STOP=1 -d $db -f tests/database/stand_ins.sql
for f in supabase/migrations/*.sql; do sed -E '/^create extension if not exists pg_(net|cron);$/d' "$f" | psql -q -v ON_ERROR_STOP=1 -d $db -f - > /dev/null || { echo "failed: $f"; exit 1; }; done
# Many entries at the same moment must still form one unbroken chain.
for i in 1 2 3 4 5 6 7 8; do psql -q -d $db -c "do \$\$ begin for i in 1..50 loop insert into public.logbook (actor_type, actor, action) values ('system', 'test $i', 'busy'); commit; end loop; end \$\$" & done; wait
psql -q -At -d $db -c "select case when count(*) filter (where prev_hash is distinct from before) = 0 and count(*) >= 400 then 'busy logbook: in order' else 'BUSY LOGBOOK BROKEN' end from (select prev_hash, lag(hash) over (order by id) before from public.logbook) x"
psql -q -At -d $db -f tests/database/decisions_test.sql | grep -v '^$' | tail -1

# The real logbook had a few links out of order before the fix. Copy that, apply the fix, then remove one of those old lines.
old=tarnfield_old_logbook; dropdb --if-exists $old; createdb $old
psql -q -v ON_ERROR_STOP=1 -d $old -f tests/database/stand_ins.sql 2>/dev/null
for f in supabase/migrations/*.sql; do
  case $f in *logbook_order.sql) psql -q -v ON_ERROR_STOP=1 -d $old -c "
    insert into public.logbook (actor_type, actor, action) select 'system', 'x', 'y' from generate_series(1, 5);
    insert into public.logbook (id, actor_type, actor, action) overriding system value values (7, 'system', 'x', 'second'); insert into public.logbook (id, actor_type, actor, action) overriding system value values (6, 'system', 'x', 'late');";; esac
  sed -E '/^create extension if not exists pg_(net|cron);$/d' "$f" | psql -q -v ON_ERROR_STOP=1 -d $old -f - > /dev/null
done
psql -q -At -d $old <<'SQL' | grep -v '^$'
insert into auth.users values (md5('g')::uuid); insert into public.sign_ins (user_id, staff_id) values (md5('g')::uuid, 'grace'); set request.jwt.claim.sub = ''; select set_config('request.jwt.claim.sub', md5('g')::uuid::text, false) \g /dev/null
insert into public.logbook (actor_type, actor, action) values ('system', 'x', 'after the fix');
select 'old links out of order, nothing changed: intact = ' || (public.check_logbook()->>'intact');
alter table public.logbook disable trigger logbook_no_change; delete from public.logbook where id = 6;
select 'one old line removed: intact = ' || (public.check_logbook()->>'intact');
SQL
