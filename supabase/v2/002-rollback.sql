-- ROLLBACK da migração 002 (supabase/v2/002-integridade.sql). Rode no SQL Editor do Supabase.
-- Remove só as regras CHECK criadas. Nenhum dado é tocado. Pode rodar mais de uma vez.
begin;
alter table public.lineup_entries drop constraint if exists lineup_entries_numeros_ok;
alter table public.lineup_entries drop constraint if exists lineup_entries_camisa_ok;
alter table public.matches drop constraint if exists matches_placar_ok;
commit;
