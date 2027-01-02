#!/bin/sh
# Builds the whole database from the migrations on a local Postgres, then runs the tests.
set -e
cd "$(dirname "$0")/../.."
db=tarnfield_test
dropdb --if-exists $db; createdb $db
psql -q -v ON_ERROR_STOP=1 -d $db -f tests/database/stand_ins.sql
for f in supabase/migrations/*.sql; do sed -E '/^create extension if not exists pg_(net|cron);$/d' "$f" | psql -q -v ON_ERROR_STOP=1 -d $db -f - > /dev/null || { echo "failed: $f"; exit 1; }; done
psql -q -At -d $db -f tests/database/decisions_test.sql | grep -v '^$' | tail -1
