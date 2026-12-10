-- ROLLBACK da migração 005: remove a view roster_public. Rode ANTES o 006-rollback.sql se a 006 estiver aplicada. Pode rodar mais de uma vez.
begin;
drop view if exists public.roster_public;
commit;
