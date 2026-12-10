-- Testes da migração 008 (formação e lugar no campo). Esperam a 008 aplicada e dados do cenário de teste.
\set ON_ERROR_STOP on
reset role;

do $$ begin
  assert (select count(*) from matches where formation is not null) = 0, 'jogos existentes ficam sem formação';
  assert (select count(*) from lineup_entries where slot is not null) = 0, 'fichas existentes ficam sem lugar';
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare mid bigint; begin
  select id into mid from matches where opponent = 'A';
  update matches set formation = '4-3-3' where id = mid;
  update lineup_entries set slot = 'ZAG2' where id = (select id from lineup_entries where match_id = mid order by id limit 1);
  assert (select formation from matches where id = mid) = '4-3-3';
  assert (select count(*) from lineup_entries where match_id = mid and slot = 'ZAG2') = 1;
end $$;

do $$ declare mid bigint; falhou boolean := false; begin
  select id into mid from matches where opponent = 'A';
  begin update matches set formation = 'abc' where id = mid; exception when check_violation then falhou := true; end;
  assert falhou, 'formação inválida barrada';
  falhou := false;
  begin update lineup_entries set slot = 'zag 2' where match_id = mid; exception when check_violation then falhou := true; end;
  assert falhou, 'lugar inválido barrado';
end $$;

reset role; set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare falhou boolean := false; begin
  assert (select count(*) from matches where formation = '4-3-3') >= 1, 'visitante lê formation';
  assert (select count(*) from lineup_entries where slot = 'ZAG2') >= 1, 'visitante lê slot';
  begin update matches set formation = '4-4-2'; exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'visitante não escreve';
end $$;

reset role;
