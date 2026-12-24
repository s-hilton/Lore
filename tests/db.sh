#!/usr/bin/env bash
# Runs every migration on an empty, throwaway Postgres (never the live project), then tests/catalog.sql.
# Needs Postgres 16 or later installed: npm run test:db
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
bin="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
[ -n "$bin" ] || bin="$(dirname "$(command -v initdb)")"
dir="$(mktemp -d)"
as() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$dir"
stop() { as "$bin/pg_ctl" -D "$dir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$dir"; }
trap stop EXIT
as "$bin/initdb" -D "$dir/data" -U postgres --auth=trust -E UTF8 --locale=C.UTF-8 >/dev/null
as "$bin/pg_ctl" -D "$dir/data" -o "-k $dir -c listen_addresses='' -c fsync=off" -l "$dir/log" -w start >/dev/null
run() { "$bin/psql" -h "$dir" -U postgres -v ON_ERROR_STOP=1 -q "$@"; }
run < "$here/tests/supabase-stub.sql"
for f in "$here"/supabase/migrations/*.sql; do run -1 < "$f" >/dev/null || { echo "failed: $f"; exit 1; }; done
run -o /dev/null < "$here/tests/catalog.sql"
echo "database tests passed"
