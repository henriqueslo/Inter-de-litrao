-- Testes da migração supabase/v2/002-integridade.sql. Antes dela, run.sh insere uma ficha e um jogo "antigos" fora da regra:
-- a migração não pode falhar nem mexer neles.
\set ON_ERROR_STOP on
reset role;

do $$ begin
  assert exists (select 1 from lineup_entries where player_name = 'ANTIGA_NEGATIVA' and gols = -1), 'ficha antiga fora da regra continua intacta';
  assert exists (select 1 from matches where opponent = 'ANTIGO_NEGATIVO' and home_score = -3), 'jogo antigo fora da regra continua intacto';
  assert (select count(*) from pg_constraint where conname in ('lineup_entries_numeros_ok','lineup_entries_camisa_ok','matches_placar_ok')) = 3, 'três regras criadas';
end $$;

-- ficha válida entra; o admin cria como sempre
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare mid bigint; begin
  select id into mid from matches where opponent = 'A';
  insert into lineup_entries(match_id, player_name, gols, assistencias, amarelo, vermelho, shirt_number) values (mid, 'Valida', 2, 1, 1, 0, 10);
  insert into lineup_entries(match_id, player_name, shirt_number) values (mid, 'Sem camisa', null);
  insert into matches(date, opponent, home_score, away_score) values (current_date + 30, 'Valido', 3, 0);
  insert into matches(date, opponent) values (current_date + 31, 'Sem placar');
end $$;

-- valores absurdos novos são barrados
do $$ declare mid bigint; falhou boolean; campo text; begin
  select id into mid from matches where opponent = 'A';
  foreach campo in array array['gols','assistencias','amarelo','vermelho'] loop
    falhou := false;
    begin execute format('insert into lineup_entries(match_id, player_name, %I) values (%s, ''X'', -1)', campo, mid);
    exception when check_violation then falhou := true; end;
    assert falhou, campo || ' negativo deve ser barrado';
  end loop;
  falhou := false;
  begin insert into lineup_entries(match_id, player_name, shirt_number) values (mid, 'X', 1000); exception when check_violation then falhou := true; end;
  assert falhou, 'camisa 1000 barrada';
  falhou := false;
  begin insert into lineup_entries(match_id, player_name, shirt_number) values (mid, 'X', -1); exception when check_violation then falhou := true; end;
  assert falhou, 'camisa negativa barrada';
  falhou := false;
  begin insert into matches(date, opponent, home_score, away_score) values (current_date, 'Y', 1, -1); exception when check_violation then falhou := true; end;
  assert falhou, 'placar negativo barrado';
end $$;

-- editar outro campo de uma linha válida continua funcionando; editar a antiga para valor válido também
do $$ declare n int; begin
  update lineup_entries set position = 'ATA' where player_name = 'Valida'; get diagnostics n = row_count;
  assert n = 1;
  update lineup_entries set gols = 0 where player_name = 'ANTIGA_NEGATIVA'; get diagnostics n = row_count;
  assert n = 1, 'corrigir a ficha antiga para valor válido funciona';
end $$;
reset role;
