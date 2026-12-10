-- CORREÇÃO: o ranking mostrava o mesmo jogador duas vezes quando parte das fichas estava ligada ao
-- elenco (roster_id) e outra parte só tinha o MESMO nome escrito (sem roster_id). Exemplo real: "Antônio"
-- aparecia duas vezes, uma com as fichas ligadas e outra com as fichas soltas.
--
-- O que este script faz (tudo numa transação; não apaga nem reescreve nenhum nome):
--  1) liga ao elenco as fichas soltas cujo nome bate com UM único jogador do elenco
--     (ignora maiúsculas e espaços nas pontas; mesma regra do passo 2 de fase3b-roster-id.sql);
--  2) recria a view player_stats para tratar assim também as fichas que ainda ficarem soltas
--     (por exemplo, lançadas depois), sem depender de alguém lembrar de rodar o passo 1.
-- Pode rodar mais de uma vez sem problema. Rode no SQL Editor do Supabase.

begin;

-- 1) backfill
update public.lineup_entries le
set roster_id = m.id
from (
  select lower(btrim(name)) as k, min(id) as id
  from public.roster
  group by 1
  having count(*) = 1
) m
where le.roster_id is null
  and lower(btrim(le.player_name)) = m.k;

-- 2) ranking: ficha solta com nome igual ao de UM jogador do elenco conta como esse jogador
drop view if exists public.player_stats;
create view public.player_stats
with (security_invoker = true)
as
with resolvida as (
  select le.match_id, le.player_name, le.gols, le.assistencias,
         coalesce(
           le.roster_id,
           (select min(r.id) from public.roster r
             where lower(btrim(r.name)) = lower(btrim(le.player_name))
             having count(*) = 1)
         ) as rid
  from public.lineup_entries le
)
select
  coalesce(r.name, x.player_name)                  as name,
  count(distinct x.match_id)::int                  as jogos,
  coalesce(sum(x.gols), 0)::int                    as gols,
  coalesce(sum(x.assistencias), 0)::int            as assist
from resolvida x
left join public.roster r on r.id = x.rid
group by coalesce(r.id::text, 'n:' || x.player_name), coalesce(r.name, x.player_name);

revoke all on public.player_stats from anon, authenticated;
grant select on public.player_stats to anon, authenticated;

commit;

-- ===== CONFERÊNCIAS (rode depois, uma por vez) =====
-- A) Não deve devolver nenhuma linha (nome repetido no ranking):
-- select name, count(*) from public.player_stats group by name having count(*) > 1;
--
-- B) Fichas soltas que ainda sobraram (avulsos de verdade, ou grafias para unificar no admin):
-- select player_name, count(*) from public.lineup_entries where roster_id is null group by 1 order by 2 desc, 1;
