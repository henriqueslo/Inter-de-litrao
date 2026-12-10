-- Testes de SEGURANÇA do banco (estado de produção): votos do MVP, permissões de visitante/logado/admin e vínculo de conta.
-- Rodam com o esquema de tests/db/schema.sql + supabase/endurecimento.sql + supabase/janela-votacao.sql
-- (o mesmo que o baseline de produção mostra). Qualquer 'assert' falso derruba o teste.
\set ON_ERROR_STOP on
reset role;

-- ---------- cenário (como superusuário) ----------
insert into auth.users values ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'), ('00000000-0000-0000-0000-000000000003');
insert into roster(name, position, status) values ('Craque Vinculado','ATA','ativo'), ('Livre Um','MEI','ativo'), ('Livre Dois','ZAG','ativo');
update roster set user_id = '00000000-0000-0000-0000-000000000001' where name = 'Craque Vinculado';
insert into matches(date, opponent, is_open) values (current_date, 'Jogo Aberto', true), (current_date - 10, 'Jogo Fechado', true);
insert into lineup_entries(match_id, player_name, gols) select m.id, v.n, 0 from matches m join (values ('Jogo Aberto','Alvo Aberto'),('Jogo Aberto','Outro Aberto'),('Jogo Fechado','Alvo Fechado')) v(j, n) on v.j = m.opponent;
create temp table ids as select
  (select id from matches where opponent = 'Jogo Aberto') m_aberto,
  (select id from matches where opponent = 'Jogo Fechado') m_fechado,
  (select id from lineup_entries where player_name = 'Alvo Aberto') l_aberto,
  (select id from lineup_entries where player_name = 'Outro Aberto') l_aberto2,
  (select id from lineup_entries where player_name = 'Alvo Fechado') l_fechado;
grant select on ids to anon, authenticated;

-- ---------- como jogador VINCULADO (conta 01) ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', false);

do $$ declare i ids%rowtype; begin select * into i from ids;
  insert into mvp_votes(match_id, voter_user_id, voted_for_lineup_entry_id) values (i.m_aberto, auth.uid(), i.l_aberto);
  assert (select count(*) from mvp_votes) = 1, 'jogador do elenco vota dentro da janela';
end $$;

do $$ declare i ids%rowtype; falhou boolean := false; begin select * into i from ids;
  begin insert into mvp_votes(match_id, voter_user_id, voted_for_lineup_entry_id) values (i.m_aberto, auth.uid(), i.l_aberto2);
  exception when unique_violation then falhou := true; end;
  assert falhou, 'não pode votar duas vezes na mesma partida';
end $$;

do $$ declare i ids%rowtype; falhou boolean := false; begin select * into i from ids;
  begin insert into mvp_votes(match_id, voter_user_id, voted_for_lineup_entry_id) values (i.m_fechado, auth.uid(), i.l_fechado);
  exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'votação fechada (passou de 36 h) rejeita voto novo';
end $$;

do $$ declare i ids%rowtype; falhou boolean := false; begin select * into i from ids;
  begin insert into mvp_votes(match_id, voter_user_id, voted_for_lineup_entry_id) values (i.m_fechado, auth.uid(), i.l_aberto);
  exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'ficha de outra partida não vale como voto';
end $$;

do $$ declare i ids%rowtype; falhou boolean := false; begin select * into i from ids;
  begin insert into mvp_votes(match_id, voter_user_id, voted_for_lineup_entry_id) values (i.m_aberto, '00000000-0000-0000-0000-000000000002', i.l_aberto);
  exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'não pode votar em nome de outra conta';
end $$;

-- troca do próprio voto: dentro da janela pode; apontar para partida fechada não
do $$ declare i ids%rowtype; n int; begin select * into i from ids;
  update mvp_votes set voted_for_lineup_entry_id = i.l_aberto2 where voter_user_id = auth.uid() and match_id = i.m_aberto;
  get diagnostics n = row_count;
  assert n = 1, 'troca o próprio voto dentro da janela';
end $$;
do $$ declare i ids%rowtype; falhou boolean := false; begin select * into i from ids;
  begin update mvp_votes set voted_for_lineup_entry_id = i.l_fechado where voter_user_id = auth.uid() and match_id = i.m_aberto;
  exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'troca não pode apontar para ficha de outra partida';
end $$;

-- jogador comum não escreve em tabelas do admin
do $$ declare falhou boolean := false; n int; begin
  begin insert into matches(date, opponent) values (current_date, 'Invasor'); exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'logado comum não cria partida';
  update roster set name = 'Hackeado' where name = 'Livre Um'; get diagnostics n = row_count;
  assert n = 0, 'logado comum não edita elenco';
  update lineup_entries set gols = 99; get diagnostics n = row_count;
  assert n = 0, 'logado comum não edita fichas';
  delete from mvp_votes where match_id is not null; get diagnostics n = row_count;
  assert n = 0, 'ninguém apaga voto pela API (não há policy de DELETE)';
end $$;

-- ---------- como CONTA SEM VÍNCULO (02): não pode votar ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', false);
do $$ declare i ids%rowtype; falhou boolean := false; begin select * into i from ids;
  begin insert into mvp_votes(match_id, voter_user_id, voted_for_lineup_entry_id) values (i.m_aberto, auth.uid(), i.l_aberto);
  exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'conta sem vínculo com o elenco não vota';
  assert (select count(*) from mvp_votes) = 0, 'conta comum não enxerga voto dos outros';
end $$;

-- ---------- vínculo de conta (claim_roster) — ESTADO ATUAL ----------
-- (A F4.2 troca isso por pedido com aprovação do admin; este teste documenta o comportamento de hoje.)
do $$ declare rid bigint; begin
  select id into rid from roster where name = 'Livre Um';
  perform claim_roster(rid);
  assert (select user_id from roster where id = rid) = '00000000-0000-0000-0000-000000000002', 'ESTADO ATUAL: qualquer conta logada assume um nome livre';
end $$;
do $$ declare rid bigint; falhou boolean := false; begin
  select id into rid from roster where name = 'Livre Dois';
  begin perform claim_roster(rid); exception when others then falhou := true; end;
  assert falhou, 'uma conta só pode ter um nome (UNIQUE em roster.user_id)';
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', false);
do $$ declare rid bigint; falhou boolean := false; begin
  select id into rid from roster where name = 'Livre Um';
  begin perform claim_roster(rid); exception when others then falhou := true; end;
  assert falhou, 'nome já ocupado não pode ser tomado por outra conta';
end $$;

-- ---------- como VISITANTE (sem login) ----------
reset role; set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare falhou boolean := false; begin
  begin perform claim_roster((select id from roster where name = 'Livre Dois')); exception when others then falhou := true; end;
  assert falhou, 'visitante não vincula nome';
end $$;
do $$ declare falhou boolean; tabela text; begin
  foreach tabela in array array['matches','roster','lineup_entries','mvp_votes','admins'] loop
    falhou := false;
    begin execute format('delete from %I', tabela); exception when insufficient_privilege then falhou := true; end;
    assert falhou, 'visitante não apaga em ' || tabela;
    falhou := false;
    begin execute format('update %I set %I = %I', tabela, case when tabela = 'admins' then 'user_id' else 'id' end, case when tabela = 'admins' then 'user_id' else 'id' end); exception when insufficient_privilege then falhou := true; end;
    assert falhou, 'visitante não altera ' || tabela;
  end loop;
  assert (select count(*) from matches) >= 2 and (select count(*) from lineup_entries) >= 3, 'visitante lê partidas e fichas';
  assert (select count(*) from mvp_votes) = 0, 'visitante não enxerga votos individuais (RLS)';
  assert (select count(*) from mvp_vote_counts) >= 0, 'visitante lê a contagem pública';
end $$;
-- ESTADO ATUAL (S3): visitante enxerga o UUID da conta de quem se vinculou. A F4.3 fecha isso.
do $$ begin
  assert (select count(*) from roster where user_id is not null) >= 2, 'ESTADO ATUAL: roster.user_id legível por visitante';
end $$;

-- ---------- como ADMIN: continua podendo gerir tudo ----------
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare n int; begin
  update roster set position = 'GOL' where name = 'Livre Dois'; get diagnostics n = row_count;
  assert n = 1, 'admin edita elenco';
  assert (select count(*) from mvp_votes) >= 1, 'admin vê todos os votos';
end $$;
reset role;
