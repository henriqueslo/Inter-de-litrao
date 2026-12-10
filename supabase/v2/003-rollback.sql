-- ROLLBACK da migração 003 (supabase/v2/003-vinculo-aprovado.sql). Rode no SQL Editor do Supabase.
-- Remove as funções novas e guarda os pedidos no schema `v2_arquivo` (cópia) antes de tirar a tabela de public.
-- NÃO desfaz vínculos já aprovados (roster.user_id fica como está) e NÃO mexe no log de ações
-- (a lista ampliada de tipos no log fica; é inofensiva). Pode rodar mais de uma vez.
begin;
drop function if exists public.solicitar_vinculo(bigint);
drop function if exists public.cancelar_vinculo();
drop function if exists public.aprovar_vinculo(bigint);
drop function if exists public.recusar_vinculo(bigint);
create schema if not exists v2_arquivo;
do $$
begin
  if to_regclass('public.roster_claims') is not null then
    execute format('create table v2_arquivo.%I as table public.roster_claims',
                   'roster_claims_' || to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS_US'));
    drop table public.roster_claims;
  end if;
end $$;
commit;
