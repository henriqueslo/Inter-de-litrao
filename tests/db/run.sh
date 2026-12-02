#!/usr/bin/env bash
# Aplica os scripts do Supabase num banco de teste e roda tests/db/test.sql.
# Usa as variáveis padrão do Postgres (PGHOST, PGPORT, PGUSER, PGPASSWORD).
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=ilb_test
psql -q -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB"
run() { psql -q -d "$DB" -v ON_ERROR_STOP=1 "$@"; }

run -f tests/db/schema.sql
run -f supabase/fase3-player-stats.sql
run -f supabase/fase3b-roster-id.sql
run -f supabase/fase3b-roster-id.sql   # rodar duas vezes tem que ser seguro
run -f tests/db/test.sql
