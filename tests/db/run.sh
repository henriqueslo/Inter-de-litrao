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
# 4b) F4.2: vínculo com aprovação (precisa da 001 aplicada). Desfaz a 003 antes da 001.
run -f supabase/v2/003-vinculo-aprovado.sql
run -f supabase/v2/003-vinculo-aprovado.sql
run -f tests/db/test-vinculo.sql
run -f supabase/v2/003-rollback.sql
run -f supabase/v2/003-rollback.sql
run -c "do \$\$ begin assert to_regclass('public.roster_claims') is null and to_regprocedure('public.aprovar_vinculo(bigint)') is null; assert (select count(*) from information_schema.tables where table_schema = 'v2_arquivo' and table_name like 'roster_claims\_%') >= 1; end \$\$;"
run -f supabase/v2/003-vinculo-aprovado.sql   # reaplica depois do rollback
# 4c) F4.2 passo B: fecha a porta antiga (claim_roster) e desfaz
run -f supabase/v2/004-fecha-claim-roster.sql
run -f supabase/v2/004-fecha-claim-roster.sql
run -c "do \$\$ begin assert not has_function_privilege('authenticated', 'public.claim_roster(bigint)', 'execute') and not has_function_privilege('anon', 'public.claim_roster(bigint)', 'execute'), 'claim_roster fechada'; end \$\$;"
run -f supabase/v2/004-rollback.sql
run -f supabase/v2/004-rollback.sql
run -c "do \$\$ begin assert has_function_privilege('authenticated', 'public.claim_roster(bigint)', 'execute'), 'rollback devolve a permissão'; end \$\$;"
# 4d) F4.3: visão pública do elenco (005) e fechamento da leitura de user_id (006), com rollback
run -f supabase/v2/005-roster-publico.sql
run -f supabase/v2/005-roster-publico.sql
run -f supabase/v2/006-roster-privado.sql
run -f supabase/v2/006-roster-privado.sql
run -f tests/db/test-roster-privado.sql
run -f supabase/v2/006-rollback.sql
run -f supabase/v2/006-rollback.sql
run -c "do \$$ begin assert has_table_privilege('anon', 'public.roster', 'select'), 'rollback devolve a leitura'; end \$$;"
run -f supabase/v2/005-rollback.sql
run -f supabase/v2/005-rollback.sql
run -c "do \$$ begin assert to_regclass('public.roster_public') is null; end \$$;"
run -f supabase/v2/005-roster-publico.sql   # reaplica depois do rollback
run -f supabase/v2/006-roster-privado.sql
# 5) rollback com a v2 já usada (caminho do arquivamento com nome repetido) e o ranking continua legível
run -f supabase/v2/001-rollback.sql
run -c "do \$\$ begin assert (select count(*) from public.player_stats) > 0; end \$\$;"
# ---- F4.1: integridade (CHECK NOT VALID) — não pode falhar por dado antigo ruim ----
run -c "insert into matches(date, opponent, home_score, away_score) values (current_date - 400, 'ANTIGO_NEGATIVO', -3, 0);
        insert into lineup_entries(match_id, player_name, gols) select id, 'ANTIGA_NEGATIVA', -1 from matches where opponent = 'A';"
run -f supabase/v2/002-integridade.sql
run -f supabase/v2/002-integridade.sql
run -f tests/db/test-integridade.sql
run -f supabase/v2/002-rollback.sql
run -f supabase/v2/002-rollback.sql
run -c "do \$\$ begin assert (select count(*) from pg_constraint where conname in ('lineup_entries_numeros_ok','lineup_entries_camisa_ok','matches_placar_ok')) = 0; end \$\$;"
run -f supabase/v2/002-integridade.sql   # reaplica depois do rollback
# ---- F5.2: gol contra (007) com rollback ----
run -f supabase/v2/007-gol-contra.sql
run -f supabase/v2/007-gol-contra.sql
run -f tests/db/test-gol-contra.sql
run -f supabase/v2/007-rollback.sql
run -f supabase/v2/007-rollback.sql
run -c "do \$\$ begin assert not exists (select 1 from information_schema.columns where table_schema='public' and column_name in ('gols_contra_adv','gols_contra')), 'colunas removidas'; assert (select count(*) from information_schema.tables where table_schema='v2_arquivo' and table_name like '%gols\_contra\_%') >= 2, 'arquivo guardado'; end \$\$;"
run -f supabase/v2/007-gol-contra.sql   # reaplica depois do rollback
# ---- F5.3: formação e lugar no campo (008) com rollback ----
run -f supabase/v2/008-formacao.sql
run -f supabase/v2/008-formacao.sql
run -f tests/db/test-formacao.sql
run -f supabase/v2/008-rollback.sql
run -f supabase/v2/008-rollback.sql
run -c "do \$\$ begin assert not exists (select 1 from information_schema.columns where table_schema='public' and column_name in ('formation','slot')), 'colunas removidas'; assert (select count(*) from information_schema.tables where table_schema='v2_arquivo' and (table_name like 'matches\_formation\_%' or table_name like 'lineup\_entries\_slot\_%')) >= 2, 'arquivo guardado'; end \$\$;"
run -f supabase/v2/008-formacao.sql   # reaplica depois do rollback
echo "✓ banco ok (migração, testes e ensaio de rollback)"
