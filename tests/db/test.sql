-- Testes dos scripts supabase/fase3-player-stats.sql e supabase/fase3b-roster-id.sql.
-- Rodam depois de aplicar os dois scripts sobre tests/db/schema.sql (veja tests/db/run.sh).
-- Qualquer 'assert' falso derruba o teste.
\set ON_ERROR_STOP on

-- ---------- vínculo automático por nome ----------
do $$ begin
  assert (select count(*) from lineup_entries where roster_id is not null) = 4,
    'deveria ligar 4 linhas (Beltrano Silva x2 com grafias diferentes, Fulano x2)';
  assert (select count(*) from lineup_entries where roster_id is null and player_name = 'Avulso') = 2,
    'jogador avulso não pode ser ligado';
  assert (select roster_id from lineup_entries where player_name = 'Zé Dup') is null,
    'nome ambíguo (2 no elenco) não pode ser ligado automaticamente';
  assert (select count(*) from lineup_entries) = 8 and (select sum(gols) from lineup_entries) = 8,
    'nenhuma ficha pode ser perdida ou alterada';
  assert (select count(*) from lineup_entries where player_name = 'beltrano silva ') = 1,
    'o nome original (com a grafia diferente) deve continuar guardado';
end $$;

-- ---------- ranking (view) ----------
do $$ begin
  assert (select gols from player_stats where name = 'Beltrano Silva') = 3, 'grafias diferentes devem somar num jogador só';
  assert (select jogos from player_stats where name = 'Beltrano Silva') = 2;
  assert (select jogos from player_stats where name = 'Fulano') = 2;
  assert (select jogos from player_stats where name = 'Avulso') = 2, 'avulso continua agrupado pelo nome';
end $$;

-- ---------- função de vínculo: permissões ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false); -- jogador comum
do $$ declare n int; begin
  select vincular_nome_ao_elenco('Beltrano', 1) into n;
  assert n = 0, 'jogador comum não pode alterar fichas (RLS)';
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false); -- admin
do $$ declare n int; begin
  select vincular_nome_ao_elenco('Beltrano', 1) into n;
  assert n = 1, 'admin deve conseguir vincular';
  begin
    perform vincular_nome_ao_elenco('Beltrano', 999);
    assert false, 'jogador inexistente deveria dar erro';
  exception when raise_exception then null; end;
end $$;
reset role;

do $$ begin
  assert (select player_name from lineup_entries where id = 3) = 'Beltrano', 'vincular não pode reescrever o nome';
  assert (select gols from player_stats where name = 'Beltrano Silva') = 6, 'depois do vínculo, soma tudo';
end $$;

select set_config('request.jwt.claim.sub', '', false);   -- visitante chega sem identidade
set role anon;
do $$ begin
  begin
    perform vincular_nome_ao_elenco('Avulso', 1);
    assert false, 'visitante não pode chamar a função';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from player_stats) > 0, 'visitante deve conseguir ler o ranking';
end $$;
do $$ begin
  begin update lineup_entries set gols = 99; assert false, 'visitante não pode escrever';
  exception when insufficient_privilege then null; end;   -- permissão negada (endurecimento) antes mesmo da RLS
end $$;
reset role;
do $$ begin
  assert (select sum(gols) from lineup_entries) = 8, 'visitante não pode alterar escalações';
end $$;

\echo 'testes de banco OK'
