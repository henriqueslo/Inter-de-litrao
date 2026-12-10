-- MIGRAÇÃO 006 — visitante (sem login) deixa de ler roster.user_id. Rode no SQL Editor do Supabase.
--
-- SÓ DEPOIS de: (1) a 005 aplicada, (2) o site novo no ar (usa roster_public para listar nomes livres).
-- Visitante passa a ler só id, name, position e status da tabela roster. Quem está logado continua lendo tudo
-- (o jogador precisa achar o próprio vínculo; o admin vê quem está ligado). Nenhum dado é alterado.
-- ATENÇÃO: depois disso, um `select=*` na tabela roster feito SEM login dá "permission denied" (de propósito).
-- Desfazer: supabase/v2/006-rollback.sql. Pode rodar mais de uma vez.
begin;
revoke select on public.roster from anon;
grant select (id, name, position, status) on public.roster to anon;
commit;
