#!/usr/bin/env bash
# Runs the runnable examples: (01) SQL on a throwaway local Postgres 16, (02) Node unit test with stubbed HTTP.
# Needs initdb (run as non-root) and, for example 02, npm access to install @supabase/supabase-js into a temp dir.
set -euo pipefail
cd "$(dirname "$0")"
HERE=$PWD
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
D=$(mktemp -d); trap '$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null 2>&1 || true; rm -rf $D' EXIT
$PGBIN/initdb -D $D/data -U postgres -A trust >/dev/null
$PGBIN/pg_ctl -D $D/data -o "-k $D -p 54329 -c listen_addresses=''" -l $D/log start >/dev/null
P="psql -h $D -p 54329 -U postgres -v ON_ERROR_STOP=1 -q -t"
$P -c 'create database ex' >/dev/null
for f in ../../supabase-integration-expert/examples/00-local-supabase-stub.sql 00-stub-extra.sql 01-profiles-roles.sql 01-profiles-roles.test.sql; do
  $P -d ex -f "$f"
done
# Example 02: real supabase-js, only the network (fetch) is stubbed.
mkdir -p $D/node && cp 02-require-super-admin.mjs 02-require-super-admin.test.mjs $D/node/
( cd $D/node && npm init -y >/dev/null && npm i --silent @supabase/supabase-js >/dev/null 2>&1 && node 02-require-super-admin.test.mjs )
