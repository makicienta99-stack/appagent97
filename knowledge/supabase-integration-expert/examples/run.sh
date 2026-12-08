#!/usr/bin/env bash
# Runs every example in this folder against a throwaway local Postgres 16.
set -euo pipefail
cd "$(dirname "$0")"
PGBIN=${PGBIN:-/usr/lib/postgresql/16/bin}
D=$(mktemp -d); trap '$PGBIN/pg_ctl -D $D/data stop -m fast >/dev/null 2>&1 || true; rm -rf $D' EXIT
$PGBIN/initdb -D $D/data -U postgres -A trust >/dev/null
$PGBIN/pg_ctl -D $D/data -o "-k $D -p 54329 -c listen_addresses=''" -l $D/log start >/dev/null
P="psql -h $D -p 54329 -U postgres -v ON_ERROR_STOP=1 -q -t"
$P -c 'create database ex' >/dev/null
for f in 00-local-supabase-stub.sql 01-bookings-rls.sql 01-bookings-rls.test.sql 02-storage-job-photos.sql 02-storage-job-photos.test.sql; do
  $P -d ex -f "$f"
done
node 03-function-forwards-user-jwt.mjs
