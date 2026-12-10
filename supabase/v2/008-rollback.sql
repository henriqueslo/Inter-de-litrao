-- ROLLBACK da migração 008 (supabase/v2/008-formacao.sql). Rode no SQL Editor do Supabase.
-- Guarda formação e lugares já lançados no schema `v2_arquivo` (cópia) e só então remove as colunas.
-- Gols, placares, posições e o resto da ficha NÃO são tocados. Pode rodar mais de uma vez.
begin;
create schema if not exists v2_arquivo;
do $$
declare ts text := to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS_US');
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'matches' and column_name = 'formation') then
    execute format('create table v2_arquivo.%I as select id, formation from public.matches', 'matches_formation_' || ts);
    alter table public.matches drop constraint if exists matches_formation_ok;
    alter table public.matches drop column formation;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'lineup_entries' and column_name = 'slot') then
    execute format('create table v2_arquivo.%I as select id, match_id, slot from public.lineup_entries', 'lineup_entries_slot_' || ts);
    alter table public.lineup_entries drop constraint if exists lineup_entries_slot_ok;
    alter table public.lineup_entries drop column slot;
  end if;
end $$;
commit;
