-- MIGRAÇÃO 005 — visão pública do elenco SEM o id da conta (user_id). Rode no SQL Editor do Supabase.
--
-- Cria a view roster_public(id, name, position, status, vinculado): é o que o site passa a usar para listar o elenco
-- e os nomes livres. ADITIVA: não altera tabelas nem dados; o site em cache continua lendo `roster` como antes.
-- Só depois do site novo no ar vem a migração 006, que fecha a leitura de roster.user_id para visitantes.
-- A view roda com as permissões de quem a criou (é assim que ela consegue calcular "vinculado" mesmo depois da 006).
-- Desfazer: supabase/v2/005-rollback.sql. Pode rodar mais de uma vez.
begin;
create or replace view public.roster_public as
  select id, name, position, status, (user_id is not null) as vinculado
  from public.roster;
revoke all on public.roster_public from anon, authenticated;
grant select on public.roster_public to anon, authenticated;
commit;
