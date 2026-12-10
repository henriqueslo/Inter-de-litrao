-- Ensaio de rollback: confere que o banco está IDÊNTICO ao estado guardado no schema `ensaio`
-- (cópia tirada antes da migração v2). Roda depois de aplicar a migração e depois do rollback.
\set ON_ERROR_STOP on

do $$
declare t text; diff int;
begin
  foreach t in array array['matches', 'lineup_entries', 'roster'] loop
    execute format('select count(*) from ((select * from public.%1$I except select * from ensaio.%1$I)
                    union all (select * from ensaio.%1$I except select * from public.%1$I)) d', t) into diff;
    assert diff = 0, format('tabela %s mudou (%s linhas diferentes)', t, diff);
  end loop;
  select count(*) into diff from ((select * from public.player_stats except select * from ensaio.player_stats)
                    union all (select * from ensaio.player_stats except select * from public.player_stats)) d;
  assert diff = 0, format('player_stats mudou (%s linhas diferentes)', diff);
  assert (select count(*) from public.player_stats) = (select count(*) from ensaio.player_stats);
end $$;
