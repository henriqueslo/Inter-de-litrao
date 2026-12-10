-- COLETA DO ESQUEMA REAL (SOMENTE LEITURA: um único SELECT, não altera nada, não lê dados de jogadores)
-- Rode no SQL Editor do Supabase. O resultado é UMA célula de texto (JSON) com o esquema do schema `public`:
-- tabelas/colunas, RLS, policies, permissões, funções, constraints, índices, triggers e views.
-- Serve para versionar o esquema no repositório (supabase/baseline) e testar a segurança no CI.
select jsonb_pretty(jsonb_build_object(
  'colunas', (
    select coalesce(jsonb_agg(jsonb_build_object('tabela', c.table_name, 'coluna', c.column_name, 'tipo', c.data_type,
             'udt', c.udt_name, 'anulavel', c.is_nullable, 'padrao', c.column_default, 'gerada', c.is_generated) order by c.table_name, c.ordinal_position), '[]'::jsonb)
    from information_schema.columns c where c.table_schema = 'public'),
  'tabelas_rls', (
    select coalesce(jsonb_agg(jsonb_build_object('nome', cl.relname, 'tipo', cl.relkind, 'rls', cl.relrowsecurity, 'rls_forcado', cl.relforcerowsecurity,
             'opcoes', cl.reloptions) order by cl.relname), '[]'::jsonb)
    from pg_class cl join pg_namespace n on n.oid = cl.relnamespace where n.nspname = 'public' and cl.relkind in ('r', 'v', 'm')),
  'policies', (
    select coalesce(jsonb_agg(jsonb_build_object('tabela', tablename, 'nome', policyname, 'permissiva', permissive, 'roles', roles,
             'comando', cmd, 'using', qual, 'with_check', with_check) order by tablename, policyname), '[]'::jsonb)
    from pg_policies where schemaname = 'public'),
  'permissoes_tabela', (
    select coalesce(jsonb_agg(jsonb_build_object('tabela', table_name, 'quem', grantee, 'permissoes', perms) order by table_name, grantee), '[]'::jsonb)
    from (select table_name, grantee, string_agg(privilege_type, ',' order by privilege_type) perms
          from information_schema.role_table_grants where table_schema = 'public' and grantee in ('anon', 'authenticated')
          group by table_name, grantee) t),
  'permissoes_coluna', (
    select coalesce(jsonb_agg(jsonb_build_object('tabela', table_name, 'coluna', column_name, 'quem', grantee, 'permissoes', perms) order by table_name, column_name, grantee), '[]'::jsonb)
    from (select table_name, column_name, grantee, string_agg(privilege_type, ',' order by privilege_type) perms
          from information_schema.column_privileges where table_schema = 'public' and grantee in ('anon', 'authenticated')
          group by table_name, column_name, grantee) t),
  'funcoes', (
    select coalesce(jsonb_agg(jsonb_build_object('nome', p.proname, 'args', pg_get_function_identity_arguments(p.oid), 'security_definer', p.prosecdef,
             'definicao', pg_get_functiondef(p.oid)) order by p.proname), '[]'::jsonb)
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prokind = 'f'),
  'permissoes_funcao', (
    select coalesce(jsonb_agg(jsonb_build_object('funcao', routine_name, 'quem', grantee) order by routine_name, grantee), '[]'::jsonb)
    from information_schema.routine_privileges where routine_schema = 'public' and grantee in ('anon', 'authenticated', 'PUBLIC')),
  'constraints', (
    select coalesce(jsonb_agg(jsonb_build_object('tabela', conrelid::regclass::text, 'nome', conname, 'tipo', contype,
             'definicao', pg_get_constraintdef(oid), 'validada', convalidated) order by conrelid::regclass::text, conname), '[]'::jsonb)
    from pg_constraint where connamespace = 'public'::regnamespace),
  'indices', (
    select coalesce(jsonb_agg(jsonb_build_object('tabela', tablename, 'nome', indexname, 'definicao', indexdef) order by tablename, indexname), '[]'::jsonb)
    from pg_indexes where schemaname = 'public'),
  'triggers', (
    select coalesce(jsonb_agg(jsonb_build_object('tabela', event_object_table, 'nome', trigger_name, 'evento', event_manipulation,
             'acao', action_statement, 'momento', action_timing) order by event_object_table, trigger_name), '[]'::jsonb)
    from information_schema.triggers where trigger_schema = 'public'),
  'views', (
    select coalesce(jsonb_agg(jsonb_build_object('nome', viewname, 'definicao', definition) order by viewname), '[]'::jsonb)
    from pg_views where schemaname = 'public'),
  'contagens', jsonb_build_object(
    'roster_total', (select count(*) from public.roster),
    'roster_com_conta', (select count(*) from public.roster where user_id is not null),
    'mvp_votes', (select count(*) from public.mvp_votes),
    'admins', (select count(*) from public.admins))
))::text as esquema;
