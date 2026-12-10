-- ROLLBACK da migração 007 (supabase/v2/007-gol-contra.sql). Rode no SQL Editor do Supabase.
-- Guarda os gols contra já lançados no schema `v2_arquivo` (cópia) e só então remove as colunas.
-- Os gols normais, placares e o resto da ficha NÃO são tocados. Pode rodar mais de uma vez.
begin;
create schema if not exists v2_arquivo;
do $$
declare ts text := to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS_US');
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'matches' and column_name = 'gols_contra_adv') then
    execute format('create table v2_arquivo.%I as select id, gols_contra_adv from public.matches', 'matches_gols_contra_' || ts);
    alter table public.matches drop constraint if exists matches_gols_contra_adv_ok;
    alter table public.matches drop column gols_contra_adv;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'lineup_entries' and column_name = 'gols_contra') then
    execute format('create table v2_arquivo.%I as select id, match_id, gols_contra from public.lineup_entries', 'lineup_entries_gols_contra_' || ts);
    alter table public.lineup_entries drop constraint if exists lineup_entries_gols_contra_ok;
    alter table public.lineup_entries drop column gols_contra;
  end if;
end $$;
commit;
