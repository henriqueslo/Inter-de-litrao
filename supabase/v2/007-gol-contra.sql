-- MIGRAÇÃO 007 — gol contra na ficha técnica. Rode no SQL Editor do Supabase.
--
-- Duas colunas novas, ambas com padrão 0 (nenhuma linha existente é reescrita ou alterada em valor):
--   matches.gols_contra_adv   gols que o ADVERSÁRIO fez contra si mesmo (contam no placar do Inter, sem jogador)
--   lineup_entries.gols_contra gols contra feitos por jogador do Inter (contam no placar do adversário)
-- A view player_stats NÃO muda: gol contra não soma como gol do jogador.
-- As regras (>= 0) são NOT VALID, como na 002. Pode rodar mais de uma vez. Desfazer: supabase/v2/007-rollback.sql
begin;

alter table public.matches        add column if not exists gols_contra_adv integer not null default 0;
alter table public.lineup_entries add column if not exists gols_contra     integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'matches_gols_contra_adv_ok' and conrelid = 'public.matches'::regclass) then
    alter table public.matches add constraint matches_gols_contra_adv_ok check (gols_contra_adv >= 0) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'lineup_entries_gols_contra_ok' and conrelid = 'public.lineup_entries'::regclass) then
    alter table public.lineup_entries add constraint lineup_entries_gols_contra_ok check (gols_contra >= 0) not valid;
  end if;
end $$;

commit;
