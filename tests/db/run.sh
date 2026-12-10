#!/usr/bin/env bash
# Aplica os scripts do Supabase num banco de teste e roda tests/db/test.sql.
# Usa as variáveis padrão do Postgres (PGHOST, PGPORT, PGUSER, PGPASSWORD).
set -euo pipefail
cd "$(dirname "$0")/../.."
DB=ilb_test
psql -q -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB"
run() { psql -q -d "$DB" -v ON_ERROR_STOP=1 "$@"; }

run -f tests/db/schema.sql
run -f supabase/endurecimento.sql      # permissões como em produção (visitante só lê)
run -f supabase/janela-votacao.sql     # policies de voto como em produção
run -f supabase/fase3-player-stats.sql
run -f supabase/fase3b-roster-id.sql
run -f supabase/fase3b-roster-id.sql   # rodar duas vezes tem que ser seguro
run -f tests/db/test.sql
run -f tests/db/test-seguranca.sql   # votos, permissões e vínculo (estado de produção)
run -f supabase/unificacao-ranking.sql # estado atual de produção (view player_stats com fallback por nome)
run -f supabase/unificacao-ranking.sql

# ---- Backoffice v2: migração 001 + ENSAIO DE ROLLBACK ----
# 1) foto do estado de hoje
run -c "create schema ensaio;
        create table ensaio.matches as table public.matches;
        create table ensaio.lineup_entries as table public.lineup_entries;
        create table ensaio.roster as table public.roster;
        create table ensaio.player_stats as table public.player_stats;"
# 2) migração (duas vezes: tem que ser idempotente) e o ranking não pode mudar
run -f supabase/v2/001-unificacao-v2.sql
run -f supabase/v2/001-unificacao-v2.sql
run -f tests/db/ensaio-paridade.sql
# 3) rollback (duas vezes): volta tudo ao estado de hoje e guarda as tabelas novas em v2_arquivo
run -f supabase/v2/001-rollback.sql
run -f supabase/v2/001-rollback.sql
run -f tests/db/ensaio-paridade.sql
run -c "do \$\$ begin
  assert to_regprocedure('public.unif_resolver(bigint,text)') is null, 'funções da v2 deveriam ter sido removidas';
  assert (select count(*) from information_schema.tables where table_schema = 'v2_arquivo' and table_name like 'player_aliases\_%') >= 1, 'tabelas arquivadas';
  assert to_regclass('public.player_aliases') is null, 'tabela não pode ficar em public';
end \$\$;"
# 4) aplica de novo e roda os testes da v2
run -f supabase/v2/001-unificacao-v2.sql
run -f tests/db/test-v2.sql
# 5) rollback com a v2 já usada (caminho do arquivamento com nome repetido) e o ranking continua legível
run -f supabase/v2/001-rollback.sql
run -c "do \$\$ begin assert (select count(*) from public.player_stats) > 0; end \$\$;"
echo "✓ banco ok (migração, testes e ensaio de rollback)"
