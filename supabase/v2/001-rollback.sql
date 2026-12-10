-- ROLLBACK da migração 001 (supabase/v2/001-unificacao-v2.sql). Rode no SQL Editor do Supabase.
--
-- Devolve o banco ao estado anterior: recria a player_stats como era (supabase/unificacao-ranking.sql) e remove
-- as funções novas. As tabelas novas têm o conteúdo copiado para o schema `v2_arquivo` (nome_AAAAMMDD_HHMMSS_micros) antes de saírem de public, então o histórico
-- de regras e de ações continua guardado. Nenhuma ficha, jogo, elenco ou voto é tocado.
-- ATENÇÃO: se já existirem regras (aliases) ativas, o ranking volta a tratar esses nomes como jogadores
-- separados (as fichas continuam com o nome original). Para manter, anote antes:
--   select alias, roster_id from public.player_aliases where ativo;
-- Pode rodar mais de uma vez sem problema. Depois: node tools/verificar-historico.js --ignorar=player_stats

begin;

-- 1) ranking como era antes (mesmas colunas), SEM depender de nada da v2
create or replace view public.player_stats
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
grant select on public.player_stats to anon, authenticated;

-- 2) funções novas (a view já não depende de unif_resolver)
drop function if exists public.unif_desfazer(bigint);
drop function if exists public.unif_nao_e_a_mesma(text, bigint);
drop function if exists public.unif_vincular_ficha(bigint, bigint);
drop function if exists public.unif_aplicar(text, bigint, boolean);
drop function if exists public.unif_previa(text, bigint);
drop function if exists public.unif_checar_admin();
drop function if exists public.unif_resolver(bigint, text);

-- 3) tabelas novas: o CONTEÚDO é copiado para v2_arquivo (com a data/hora no nome) e só então as tabelas saem de public
create schema if not exists v2_arquivo;
revoke all on schema v2_arquivo from public, anon, authenticated;
do $$
declare t text; sufixo text := to_char(clock_timestamp(), 'YYYYMMDD_HH24MISS_US');
begin
  foreach t in array array['player_aliases', 'admin_audit_log'] loop
    if to_regclass('public.' || t) is not null then
      execute format('create table v2_arquivo.%I as table public.%I', t || '_' || sufixo, t);
      execute format('drop table public.%I', t);
    end if;
  end loop;
end $$;

commit;

-- ===== CONFERÊNCIA =====
-- select name, count(*) from public.player_stats group by name having count(*) > 1;   -- vazio
-- select count(*) from public.player_stats;                                            -- igual ao do snapshot
