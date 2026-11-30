#!/usr/bin/env bash
# Run every migration on a scratch Postgres, twice (they must be safe to re-run), then the security test.
# DATABASE_URL must point at a throwaway database: it gets wiped.
#   DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres npm run test:db
set -euo pipefail
cd "$(dirname "$0")/.."
: "${DATABASE_URL:?Set DATABASE_URL to a scratch Postgres database (it gets wiped)}"
export PGOPTIONS="-c client_min_messages=warning"
PSQL="psql $DATABASE_URL -q -v ON_ERROR_STOP=1"

$PSQL -c "drop schema if exists public cascade; drop schema if exists auth cascade; create schema public;" >/dev/null
cat supabase/tests/supabase-shim.sql supabase/migrations/*.sql | $PSQL >/dev/null 2>&1 || { echo "Migrations failed:"; cat supabase/tests/supabase-shim.sql supabase/migrations/*.sql | $PSQL; exit 1; }
echo "Migrations ran."
cat supabase/migrations/*.sql | $PSQL >/dev/null 2>&1 || { echo "Migrations aren't safe to run twice:"; cat supabase/migrations/*.sql | $PSQL; exit 1; }
echo "Migrations ran again (safe to re-run)."

out=$(PGOPTIONS="-c client_min_messages=notice" psql "$DATABASE_URL" -q -f supabase/tests/security.test.sql 2>&1 | sed 's/^psql:[^:]*:[0-9]*: //; s/^NOTICE:  //' | grep -E "PASS|FAIL|ERROR" || true)
echo "$out"
pass=$(grep -c "^PASS" <<<"$out" || true); fail=$(grep -cE "^FAIL|ERROR" <<<"$out" || true)
echo "Security test: $pass passed, $fail failed."
[ "$fail" -eq 0 ] && [ "$pass" -gt 0 ]
