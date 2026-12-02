-- AUDITORIA DO SUPABASE (somente leitura: nada aqui altera dados)
-- Rode cada bloco separadamente no SQL Editor e envie o resultado.

-- 1) Quais tabelas têm RLS (proteção por linha) ligada?
select c.relname as tabela, c.relrowsecurity as rls_ligado
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind in ('r','v')
order by 1;

-- 2) Quais regras (policies) existem?
select tablename as tabela, policyname as regra, cmd as operacao,
       roles, qual as condicao_leitura, with_check as condicao_escrita
from pg_policies where schemaname = 'public'
order by tablename, cmd;

-- 3) O que o visitante anônimo (anon) e o logado (authenticated) podem fazer em cada tabela?
select table_name as tabela, grantee, string_agg(privilege_type, ', ' order by privilege_type) as permissoes
from information_schema.role_table_grants
where table_schema = 'public' and grantee in ('anon','authenticated')
group by table_name, grantee
order by 1, 2;

-- 4) Funções (RPC) do banco, como claim_roster
select p.proname as funcao, p.prosecdef as roda_como_dono, pg_get_functiondef(p.oid) as codigo
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
order by 1;

-- 5) Regras de integridade (chaves, únicos) das tabelas de voto e elenco
select conrelid::regclass as tabela, conname as nome, pg_get_constraintdef(oid) as definicao
from pg_constraint
where connamespace = 'public'::regnamespace
  and conrelid::regclass::text in ('mvp_votes','roster','lineup_entries','matches','admins')
order by 1, 2;

-- 6) Gatilhos (triggers) existentes
select event_object_table as tabela, trigger_name, event_manipulation as evento, action_statement
from information_schema.triggers where trigger_schema = 'public'
order by 1, 2;

-- 7) Definição das views (ex.: mvp_vote_counts)
select viewname, definition from pg_views where schemaname = 'public';
