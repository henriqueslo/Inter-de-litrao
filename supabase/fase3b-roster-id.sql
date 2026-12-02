-- FASE 3b: ligar cada linha de escalação ao jogador do elenco por ID (não só pelo nome)
-- IMPORTANTE: rode ESTE SQL ANTES de fazer o merge do PR de código (o admin passa a enviar roster_id).
-- Tudo roda numa transação: se algo der erro, nada é alterado.
-- Não apaga nem reescreve nenhum nome existente. Dá para desfazer (veja o final).

begin;

-- 1) Nova coluna (opcional) + índice. Se o jogador sair do elenco, a ficha continua existindo.
alter table public.lineup_entries
  add column if not exists roster_id bigint references public.roster(id) on delete set null;
create index if not exists lineup_entries_roster_id_idx on public.lineup_entries(roster_id);

-- 2) Preenche automaticamente onde o nome bate com UM único jogador do elenco
--    (ignora maiúsculas/minúsculas e espaços nas pontas). Nomes ambíguos ficam de fora.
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

-- 3) "Unificar" sem destruir nada: só liga o nome ao jogador do elenco.
--    O nome original continua guardado na ficha. Roda com as permissões de quem chama,
--    então só admin consegue de fato alterar (as regras RLS já garantem isso).
create or replace function public.vincular_nome_ao_elenco(p_nome text, p_roster_id bigint)
returns integer
language plpgsql
security invoker
set search_path to 'public'
as $function$
declare n integer;
begin
  if not exists (select 1 from public.roster where id = p_roster_id) then
    raise exception 'Jogador do elenco não encontrado.';
  end if;
  update public.lineup_entries set roster_id = p_roster_id where player_name = p_nome;
  get diagnostics n = row_count;
  return n;
end;
$function$;

revoke all on function public.vincular_nome_ao_elenco(text, bigint) from public, anon;
grant execute on function public.vincular_nome_ao_elenco(text, bigint) to authenticated;

-- 4) Ranking: quem está ligado ao elenco é somado como UM jogador, com o nome do elenco.
--    Quem não está ligado continua agrupado pelo nome, como antes.
drop view if exists public.player_stats;
create view public.player_stats
with (security_invoker = true)
as
select
  coalesce(r.name, le.player_name)               as name,
  count(distinct le.match_id)::int               as jogos,
  coalesce(sum(le.gols), 0)::int                 as gols,
  coalesce(sum(le.assistencias), 0)::int         as assist
from public.lineup_entries le
left join public.roster r on r.id = le.roster_id
group by coalesce(r.id::text, 'n:' || le.player_name), coalesce(r.name, le.player_name);

revoke all on public.player_stats from anon, authenticated;
grant select on public.player_stats to anon, authenticated;

commit;

-- ===== CONFERÊNCIAS (rode depois, uma por vez) =====
-- A) Quantas linhas foram ligadas e quantas ficaram sem vínculo:
-- select count(*) filter (where roster_id is not null) as ligadas,
--        count(*) filter (where roster_id is null)     as sem_vinculo
-- from public.lineup_entries;
--
-- B) Nomes que ficaram sem vínculo (jogador avulso, ou grafia diferente para unificar no admin):
-- select player_name, count(*) as linhas from public.lineup_entries
-- where roster_id is null group by 1 order by 2 desc, 1;
--
-- C) Top 5 artilheiros (compare com o site):
-- select name, gols from public.player_stats order by gols desc, name limit 5;

-- ===== DESFAZER (volta ao estado anterior; nenhum nome foi alterado) =====
-- begin;
-- drop view if exists public.player_stats;
-- create view public.player_stats with (security_invoker = true) as
--   select player_name as name, count(distinct match_id)::int as jogos,
--          coalesce(sum(gols),0)::int as gols, coalesce(sum(assistencias),0)::int as assist
--   from public.lineup_entries group by player_name;
-- grant select on public.player_stats to anon, authenticated;
-- drop function if exists public.vincular_nome_ao_elenco(text, bigint);
-- alter table public.lineup_entries drop column if exists roster_id;
-- commit;
