-- BACKUP ANTES DO BACKOFFICE v2 (rodar UMA vez no SQL Editor do Supabase, ANTES de supabase/v2/001-*.sql)
--
-- O que faz: cria o schema `backup_20261210` com uma cópia das tabelas do site e o texto das views,
-- funções e policies que existem hoje. Não altera nada do app (o schema novo não é exposto pela API).
-- Seguro rodar de novo: NUNCA sobrescreve um backup que já existe (usa "if not exists"/"on conflict do nothing").
-- Como restaurar: docs/ROLLBACK-BACKOFFICE.md. Para apagar o backup quando tudo estiver estável:
--   drop schema backup_20261210 cascade;   -- só depois de alguns jogos sem problemas

begin;

create schema if not exists backup_20261210;
revoke all on schema backup_20261210 from public, anon, authenticated;

create table if not exists backup_20261210.matches        as table public.matches;
create table if not exists backup_20261210.lineup_entries as table public.lineup_entries;
create table if not exists backup_20261210.roster         as table public.roster;
create table if not exists backup_20261210.mvp_votes      as table public.mvp_votes;
create table if not exists backup_20261210.admins         as table public.admins;

-- texto das views, funções e policies de hoje (para recriar exatamente como estavam)
create table if not exists backup_20261210.definicoes (
  tipo text not null, nome text not null, definicao text, primary key (tipo, nome)
);

insert into backup_20261210.definicoes(tipo, nome, definicao)
select 'view', c.relname, pg_get_viewdef(c.oid, true)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relkind = 'v'
on conflict do nothing;

insert into backup_20261210.definicoes(tipo, nome, definicao)
select 'funcao', p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')', pg_get_functiondef(p.oid)
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.prokind = 'f'
on conflict do nothing;

insert into backup_20261210.definicoes(tipo, nome, definicao)
select 'policy', tablename || ' / ' || policyname,
       format('create policy %I on public.%I as %s for %s to %s using (%s) with check (%s);',
              policyname, tablename, permissive, cmd, array_to_string(roles, ', '),
              coalesce(qual, 'true'), coalesce(with_check, 'true'))
from pg_policies where schemaname = 'public'
on conflict do nothing;

-- permissões (grants) das tabelas e views públicas
insert into backup_20261210.definicoes(tipo, nome, definicao)
select 'grant', table_name || ' → ' || grantee, string_agg(privilege_type, ', ' order by privilege_type)
from information_schema.table_privileges
where table_schema = 'public' and grantee in ('anon', 'authenticated')
group by table_name, grantee
on conflict do nothing;

commit;

-- ===== CONFERÊNCIA (rode depois; os números têm que ser iguais nas duas colunas) =====
-- select 'matches' t, (select count(*) from public.matches) agora, (select count(*) from backup_20261210.matches) backup
-- union all select 'lineup_entries', (select count(*) from public.lineup_entries), (select count(*) from backup_20261210.lineup_entries)
-- union all select 'roster', (select count(*) from public.roster), (select count(*) from backup_20261210.roster)
-- union all select 'mvp_votes', (select count(*) from public.mvp_votes), (select count(*) from backup_20261210.mvp_votes)
-- union all select 'admins', (select count(*) from public.admins), (select count(*) from backup_20261210.admins);
-- select tipo, count(*) from backup_20261210.definicoes group by 1;
