-- Testes das migrações 005 (view roster_public) e 006 (visitante não lê roster.user_id).
-- Esperam: 005 e 006 já aplicadas e pelo menos um jogador vinculado.
\set ON_ERROR_STOP on
reset role;
do $$ begin assert (select count(*) from roster where user_id is not null) >= 1, 'cenário precisa de vínculo'; end $$;

-- visitante
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare falhou boolean := false; n int; begin
  -- a view pública funciona e não tem user_id
  assert (select count(*) from roster_public) = (select count(*) from roster_public where vinculado is not null), 'view lê';
  assert exists (select 1 from roster_public where vinculado), 'view marca quem tem conta';
  assert exists (select 1 from roster_public where not vinculado), 'view marca nomes livres';
  begin execute 'select user_id from roster_public'; exception when undefined_column then falhou := true; end;
  assert falhou, 'a view não expõe user_id';
  -- a tabela: colunas liberadas funcionam, user_id e select * não
  assert (select count(*) from (select id, name, position, status from roster) t) > 0, 'visitante lê colunas públicas';
  falhou := false;
  begin execute 'select user_id from roster'; exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'visitante não lê roster.user_id';
  falhou := false;
  begin execute 'select * from roster'; exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'select * da tabela roster é negado ao visitante';
  falhou := false;
  begin execute 'select id from roster where user_id is null'; exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'nem filtrar por user_id é permitido (não dá para sondar)';
end $$;

-- jogador vinculado: acha o próprio vínculo
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', (select user_id::text from roster where user_id is not null order by id limit 1), false);
do $$ begin
  assert (select count(*) from roster where user_id = auth.uid()) = 1, 'jogador logado lê o próprio vínculo';
  assert (select count(*) from roster_public) > 0, 'logado também lê a view';
end $$;

-- admin vê quem está ligado
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin assert (select count(*) from roster where user_id is not null) >= 1, 'admin lê user_id'; end $$;
reset role;
