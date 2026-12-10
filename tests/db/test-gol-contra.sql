-- Testes da migração 007 (gol contra). Esperam a 007 aplicada e dados do cenário de teste.
\set ON_ERROR_STOP on
reset role;

do $$ begin
  assert (select count(*) from matches where gols_contra_adv <> 0) = 0, 'jogos existentes ficam com 0';
  assert (select count(*) from lineup_entries where gols_contra <> 0) = 0, 'fichas existentes ficam com 0';
end $$;

-- admin grava gol contra dos dois lados
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare mid bigint; begin
  select id into mid from matches where opponent = 'A';
  update matches set gols_contra_adv = 1 where id = mid;
  update lineup_entries set gols_contra = 1 where id = (select id from lineup_entries where match_id = mid order by id limit 1);
  assert (select gols_contra_adv from matches where id = mid) = 1;
  assert (select count(*) from lineup_entries where match_id = mid and gols_contra = 1) = 1;
end $$;

-- valor negativo novo é barrado
do $$ declare mid bigint; falhou boolean := false; begin
  select id into mid from matches where opponent = 'A';
  begin update matches set gols_contra_adv = -1 where id = mid; exception when check_violation then falhou := true; end;
  assert falhou, 'gols_contra_adv negativo barrado';
  falhou := false;
  begin update lineup_entries set gols_contra = -1 where match_id = mid; exception when check_violation then falhou := true; end;
  assert falhou, 'gols_contra negativo barrado';
end $$;

-- visitante só lê; não escreve
reset role; set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare falhou boolean := false; begin
  assert (select count(*) from matches where gols_contra_adv = 1) >= 1, 'visitante lê gols_contra_adv';
  assert (select count(*) from lineup_entries where gols_contra = 1) >= 1, 'visitante lê gols_contra';
  begin update matches set gols_contra_adv = 5; exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'visitante não escreve';
end $$;

reset role;
