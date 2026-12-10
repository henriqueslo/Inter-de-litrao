-- MIGRAÇÃO 004 — fecha a porta antiga do vínculo (claim_roster). Rode no SQL Editor do Supabase.
--
-- SÓ DEPOIS de: (1) a migração 003 aplicada, (2) o site novo no ar (o botão "Pedir vínculo" funcionando).
-- Tira a permissão de EXECUTAR claim_roster: o vínculo instantâneo deixa de existir; sobra só o pedido com aprovação.
-- A função continua existindo (nada é apagado). Vínculos já feitos não são tocados. Pode rodar mais de uma vez.
-- Desfazer: supabase/v2/004-rollback.sql
begin;
revoke execute on function public.claim_roster(bigint) from public, anon, authenticated;
commit;
