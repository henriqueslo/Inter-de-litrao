-- Testes da migração supabase/v2/001-unificacao-v2.sql (regras de unificação, prévia, log e desfazer).
-- Rodam depois de tests/db/test.sql. Qualquer 'assert' falso derruba o teste.
\set ON_ERROR_STOP on
reset role;

-- ---------- dados do cenário (como superusuário) ----------
insert into roster(name, position) values ('Gustavo Rezende','LE'), ('Gustavo Tonato','ZAG'), ('Rafael Dirun','VOL');
insert into matches(date, opponent) values ('2026-12-09','Só Tapa'), ('2026-12-16','Marcha'), ('2026-12-23','Futuro');
insert into lineup_entries(match_id, player_name, shirt_number, position, gols, assistencias)
select m.id, v.n, v.c, v.p, v.g, v.a from (values
  ('Só Tapa', 'Gustavo',        11, 'LE',  1, 0),
  ('Só Tapa', 'Gustavo Tonato',  2, 'Sub', 0, 0),   -- jogaram juntos: são pessoas diferentes
  ('Marcha',  'Gustavo',        11, 'LE',  2, 0),
  ('Só Tapa', 'Dirun',           5, 'Vol', 1, 1),
  ('Marcha',  'Dirun',           5, 'Vol', 0, 0)) v(j, n, c, p, g, a)
join matches m on m.opponent = v.j;

create temp table antes as select
  (select count(*) from lineup_entries) fichas, (select sum(gols) from lineup_entries) gols;

-- ---------- como ADMIN ----------
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);

-- prévia de Dirun -> Rafael Dirun
do $$ declare v jsonb; rid bigint; begin
  select id into rid from roster where name = 'Rafael Dirun';
  v := unif_previa('Dirun', rid);
  assert (v->'nome_stats'->>'fichas')::int = 2 and (v->'nome_stats'->>'jogos')::int = 2, 'prévia: 2 fichas em 2 jogos';
  assert (v->'depois'->>'gols')::int = 1 and (v->'depois'->>'assist')::int = 1, 'prévia: gols e assist depois';
  assert jsonb_array_length(v->'conflitos') = 0, 'Dirun nunca jogou junto com o Rafael Dirun';
  assert (v->>'ja_unificado')::boolean = false;
  assert jsonb_array_length(v->'fichas') = 2;
end $$;

-- prévia de Gustavo -> Gustavo Tonato: jogaram no mesmo jogo = conflito
do $$ declare v jsonb; rid bigint; begin
  select id into rid from roster where name = 'Gustavo Tonato';
  v := unif_previa('Gustavo', rid);
  assert jsonb_array_length(v->'conflitos') = 1, 'deve acusar o jogo em que os dois jogaram juntos';
end $$;

-- sem forçar, o conflito bloqueia
do $$ declare ok boolean := false; rid bigint; begin
  select id into rid from roster where name = 'Gustavo Tonato';
  begin perform unif_aplicar('Gustavo', rid);
  exception when raise_exception then ok := (sqlerrm like 'CONFLITO%'); end;
  assert ok, 'unificar quem jogou junto tem que ser bloqueado';
  assert (select count(*) from player_aliases) = 0, 'bloqueado não pode criar regra';
end $$;

-- unificar de verdade: cria regra, NÃO mexe nas fichas, ranking soma tudo, nome original continua
do $$ declare rid bigint; lid bigint; begin
  select id into rid from roster where name = 'Rafael Dirun';
  assert not exists (select 1 from player_stats where name = 'Rafael Dirun'), 'antes da regra, o Dirun é um avulso à parte';
  assert (select jogos from player_stats where name = 'Dirun') = 2;
  lid := unif_aplicar('Dirun', rid);
  assert lid is not null;
  assert (select count(*) from lineup_entries where player_name = 'Dirun' and roster_id is null) = 2, 'fichas intocadas';
  assert (select jogos from player_stats where name = 'Rafael Dirun') = 2 and (select gols from player_stats where name = 'Rafael Dirun') = 1;
  assert not exists (select 1 from player_stats where name = 'Dirun'), 'não pode sobrar o nome antigo no ranking';
  assert (select count(*) from admin_audit_log where acao = 'unificar') = 1;
end $$;

-- ficha NOVA com o mesmo apelido já entra unificada (regra vale para o futuro)
reset role;
insert into lineup_entries(match_id, player_name, shirt_number, position, gols, assistencias)
select id, 'Dirun', 5, 'Vol', 3, 0 from matches where opponent = 'Futuro';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ begin
  assert (select jogos from player_stats where name = 'Rafael Dirun') = 3, 'ficha nova conta para o Rafael Dirun';
  assert (select gols from player_stats where name = 'Rafael Dirun') = 4;
end $$;

-- repetir é bloqueado; nome de outro jogador do elenco também
do $$ declare ok boolean := false; ok2 boolean := false; rid bigint; begin
  select id into rid from roster where name = 'Rafael Dirun';
  begin perform unif_aplicar('dirun ', rid); exception when raise_exception then ok := true; end;
  assert ok, 'não pode criar a mesma regra duas vezes';
  begin perform unif_aplicar('Fulano', rid); exception when raise_exception then ok2 := true; end;
  assert ok2, 'nome que já é de outro jogador do elenco não vira regra';
end $$;

-- desfazer: regra desativada (guardada), ranking volta, fichas continuam intactas
do $$ declare lid bigint; ok boolean := false; begin
  select id into lid from admin_audit_log where acao = 'unificar';
  perform unif_desfazer(lid);
  assert (select count(*) from player_aliases where not ativo) = 1, 'regra fica guardada, só desativada';
  assert (select jogos from player_stats where name = 'Dirun') = 3 and not exists (select 1 from player_stats where name = 'Rafael Dirun');
  assert (select desfeita_em from admin_audit_log where id = lid) is not null;
  begin perform unif_desfazer(lid); exception when raise_exception then ok := true; end;
  assert ok, 'não desfaz duas vezes';
end $$;

-- forçar (quem decide é o admin) e desfazer
do $$ declare rid bigint; lid bigint; begin
  select id into rid from roster where name = 'Gustavo Rezende';
  lid := unif_aplicar('Gustavo', rid, true);
  assert (select (detalhes->>'forcado')::boolean from admin_audit_log where id = lid);
  assert (select jogos from player_stats where name = 'Gustavo Rezende') = 2;
  perform unif_desfazer(lid);
  assert not exists (select 1 from player_stats where name = 'Gustavo Rezende');
end $$;

-- corrigir UMA ficha e desfazer; desfazer recusa se a ficha mudou depois
do $$ declare rid bigint; fid bigint; lid bigint; lid2 bigint; ok boolean := false; begin
  select id into rid from roster where name = 'Gustavo Rezende';
  select le.id into fid from lineup_entries le join matches m on m.id = le.match_id where le.player_name = 'Gustavo' and m.opponent = 'Marcha';
  lid := unif_vincular_ficha(fid, rid);
  assert (select roster_id from lineup_entries where id = fid) = rid;
  assert (select jogos from player_stats where name = 'Gustavo Rezende') = 1;
  assert (select player_name from lineup_entries where id = fid) = 'Gustavo', 'nome original preservado';
  perform unif_desfazer(lid);
  assert (select roster_id from lineup_entries where id = fid) is null, 'ficha volta ao vínculo anterior (nenhum)';

  lid := unif_vincular_ficha(fid, rid);
  update lineup_entries set roster_id = (select id from roster where name = 'Gustavo Tonato') where id = fid; -- alguém mexeu depois
  begin perform unif_desfazer(lid); exception when raise_exception then ok := true; end;
  assert ok, 'desfazer não pode sobrescrever uma mudança posterior';
  update lineup_entries set roster_id = null where id = fid;
end $$;

-- "é outra pessoa" entra no log e pode ser desfeito
do $$ declare rid bigint; lid bigint; begin
  select id into rid from roster where name = 'Gustavo Tonato';
  lid := unif_nao_e_a_mesma('Gustavo', rid);
  assert (select acao from admin_audit_log where id = lid) = 'nao_e_a_mesma';
  perform unif_desfazer(lid);
end $$;

-- ---------- jogador comum NÃO pode nada ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000b', false);
do $$ declare rid bigint; ok boolean; begin
  select id into rid from roster where name = 'Rafael Dirun';
  ok := false; begin perform unif_previa('Dirun', rid); exception when raise_exception then ok := true; end; assert ok, 'prévia: só admin';
  ok := false; begin perform unif_aplicar('Dirun', rid); exception when raise_exception then ok := true; end; assert ok, 'aplicar: só admin';
  ok := false; begin perform unif_desfazer(1); exception when raise_exception then ok := true; end; assert ok, 'desfazer: só admin';
  ok := false; begin insert into player_aliases(alias, roster_id) values ('x', rid); exception when insufficient_privilege then ok := true; end; assert ok, 'RLS: jogador não escreve regra';
  assert (select count(*) from admin_audit_log) = 0, 'RLS: jogador não lê o log';
end $$;

-- ---------- visitante: lê ranking e regras, não executa nada do admin ----------
select set_config('request.jwt.claim.sub', '', false);
set role anon;
do $$ declare ok boolean := false; begin
  assert (select count(*) from player_stats) > 0, 'visitante lê o ranking';
  perform count(*) from player_aliases;
  begin perform unif_previa('Dirun', 1); exception when insufficient_privilege then ok := true; end;
  assert ok, 'visitante não executa a prévia';
  ok := false; begin perform count(*) from admin_audit_log; exception when insufficient_privilege then ok := true; end;
  assert ok, 'visitante não lê o log';
end $$;

-- ---------- nada do histórico foi perdido ----------
reset role;
do $$ begin
  assert (select count(*) from lineup_entries) = (select fichas from antes) + 1, 'só a ficha nova do teste; nenhuma perdida';
  assert (select sum(gols) from lineup_entries) = (select gols from antes) + 3;
  assert (select count(*) from lineup_entries where player_name = 'Dirun') = 3, 'nomes originais intactos';
end $$;
