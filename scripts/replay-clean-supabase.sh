#!/usr/bin/env bash
set -euo pipefail

# Destructive operations are deliberately restricted to the local Supabase stack.
# Never add --linked or a production database URL to this script.
if [[ $# -ne 0 ]]; then
  echo "this script accepts no project ref, database URL, or CLI arguments" >&2
  exit 64
fi
if [[ -n "${SUPABASE_ACCESS_TOKEN:-}" || -n "${SUPABASE_DB_URL:-}" ]]; then
  echo "refusing to replay while remote Supabase credentials are present" >&2
  exit 64
fi
if ! command -v supabase >/dev/null 2>&1; then
  echo "supabase CLI is required" >&2
  exit 127
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "Docker is required by the local Supabase stack" >&2
  exit 127
fi

repo_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$repo_root"

echo "Starting the isolated local Supabase stack..."
supabase start

echo "Rebuilding the local database from every committed migration..."
supabase db reset --local

echo "Checking the replayed schema for database errors..."
supabase db lint --local --level error

echo "Testing mission adherence in the disposable local database..."
# The fixed container name is derived from supabase/config.toml's local-only project_id.
docker exec -i supabase_db_mission-reinforceable-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/mission-adherence-local-test.sql

echo "Testing authenticated fictional research RPCs in the disposable local database..."
docker exec -i supabase_db_mission-reinforceable-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/fictional-research-rpc-local-test.sql

echo "Testing multi-observer availability and explicit roles in the disposable local database..."
docker exec -i supabase_db_mission-reinforceable-local psql -U postgres -d postgres -v ON_ERROR_STOP=1 < scripts/spring-availability-local-test.sql

echo "Running repository migration-order and architecture checks..."
node --test scripts/supabase-migration-order.test.mjs

echo "Clean local Supabase replay passed."
