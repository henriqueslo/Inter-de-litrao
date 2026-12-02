-- FASE 3a: estatísticas por jogador calculadas no banco (view)
-- Só CRIA uma view nova. Não altera tabelas, regras nem dados existentes.
-- A home passa a ler esta view em vez de baixar todas as escalações.

create or replace view public.player_stats
with (security_invoker = true)   -- respeita as regras (RLS) de quem consulta
as
select
  player_name                                   as name,
  count(distinct match_id)::int                 as jogos,
  coalesce(sum(gols), 0)::int                   as gols,
  coalesce(sum(assistencias), 0)::int           as assist
from public.lineup_entries
group by player_name;

-- visitantes e logados só leem
revoke all on public.player_stats from anon, authenticated;
grant select on public.player_stats to anon, authenticated;

-- CONFERÊNCIA: os 5 maiores artilheiros (compare com o ranking do site)
-- select name, gols from public.player_stats order by gols desc, name limit 5;

-- DESFAZER (se necessário):
-- drop view if exists public.player_stats;
