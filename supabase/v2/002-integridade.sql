-- MIGRAÇÃO 002 — regras de integridade (CHECK) para ficha e placar. Rode no SQL Editor do Supabase.
--
-- Cria as regras como NOT VALID: valem para linhas NOVAS ou EDITADAS e NÃO revalidam o histórico.
-- Nenhuma linha existente é lida para validar, alterada ou apagada. Pode rodar mais de uma vez.
-- Desfazer: supabase/v2/002-rollback.sql
--
-- lineup_entries: gols, assistências, amarelos, vermelhos >= 0; camisa vazia ou 0..999
-- matches: placares vazios ou >= 0

begin;

-- Aviso (não bloqueia): quantas linhas ANTIGAS já violam. Elas continuam como estão.
do $$
declare a int; b int;
begin
  select count(*) into a from public.lineup_entries
   where gols < 0 or assistencias < 0 or amarelo < 0 or vermelho < 0 or shirt_number < 0 or shirt_number > 999;
  select count(*) into b from public.matches where home_score < 0 or away_score < 0;
  raise notice 'Linhas antigas fora da regra: fichas=%, partidas=% (ficam como estão; só linhas novas/editadas são checadas)', a, b;
end $$;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'lineup_entries_numeros_ok' and conrelid = 'public.lineup_entries'::regclass) then
    alter table public.lineup_entries add constraint lineup_entries_numeros_ok
      check (gols >= 0 and assistencias >= 0 and amarelo >= 0 and vermelho >= 0) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'lineup_entries_camisa_ok' and conrelid = 'public.lineup_entries'::regclass) then
    alter table public.lineup_entries add constraint lineup_entries_camisa_ok
      check (shirt_number is null or (shirt_number between 0 and 999)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'matches_placar_ok' and conrelid = 'public.matches'::regclass) then
    alter table public.matches add constraint matches_placar_ok
      check ((home_score is null or home_score >= 0) and (away_score is null or away_score >= 0)) not valid;
  end if;
end $$;

commit;
