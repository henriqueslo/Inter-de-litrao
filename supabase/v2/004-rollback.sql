-- ROLLBACK da migração 004: devolve a permissão de executar claim_roster (vínculo instantâneo como antes). Pode rodar mais de uma vez.
begin;
grant execute on function public.claim_roster(bigint) to anon, authenticated;
commit;
