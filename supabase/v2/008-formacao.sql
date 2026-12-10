-- MIGRAÇÃO 008 — formação e lugar de cada jogador no campo. Rode no SQL Editor do Supabase.
--
-- Duas colunas novas, ambas vazias (null) nas linhas existentes: nada é reescrito.
--   matches.formation      formação escolhida para o jogo, ex.: '4-3-3'
--   lineup_entries.slot    lugar no campo, ex.: 'ZAG2'; vazio = banco (ou ficha antiga, que o site encaixa sozinho)
-- As regras de formato são NOT VALID, como na 002. Pode rodar mais de uma vez. Desfazer: supabase/v2/008-rollback.sql
begin;

alter table public.matches        add column if not exists formation text;
alter table public.lineup_entries add column if not exists slot      text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'matches_formation_ok' and conrelid = 'public.matches'::regclass) then
    alter table public.matches add constraint matches_formation_ok
      check (formation is null or formation ~ '^[0-9](-[0-9]){1,3}$') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'lineup_entries_slot_ok' and conrelid = 'public.lineup_entries'::regclass) then
    alter table public.lineup_entries add constraint lineup_entries_slot_ok
      check (slot is null or slot ~ '^[A-Z]{2,3}[0-9]$') not valid;
  end if;
end $$;

commit;
