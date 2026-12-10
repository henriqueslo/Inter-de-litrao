-- Testes da migração supabase/v2/003-vinculo-aprovado.sql (pedido de vínculo com aprovação do admin).
-- Rodam com a migração 001 aplicada (usa unif_checar_admin e admin_audit_log).
\set ON_ERROR_STOP on
reset role;

insert into auth.users values ('00000000-0000-0000-0000-000000000011'), ('00000000-0000-0000-0000-000000000012');
insert into roster(name, position, status) values ('Pedido A','ATA','ativo'), ('Pedido B','MEI','ativo'), ('Pedido C','ZAG','ativo');
create temp table r as select
  (select id from roster where name = 'Pedido A') a, (select id from roster where name = 'Pedido B') b, (select id from roster where name = 'Pedido C') c;
grant select on r to anon, authenticated;
create temp table antes_vinc as select count(*) n from roster where user_id is not null;

-- ---------- visitante não pede ----------
set role anon;
select set_config('request.jwt.claim.sub', '', false);
do $$ declare falhou boolean := false; begin
  begin perform solicitar_vinculo((select a from r)); exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'visitante não pode pedir vínculo';
end $$;

-- ---------- conta 11 pede o nome A ----------
reset role; set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', false);
select set_config('request.jwt.claims', '{"email":"j11@teste.com"}', false);
do $$ begin
  perform solicitar_vinculo((select a from r));
  assert (select status from roster_claims where user_id = auth.uid()) = 'pendente', 'pedido fica pendente';
  assert (select email from roster_claims where user_id = auth.uid()) = 'j11@teste.com', 'guarda o e-mail para o admin ver';
  assert (select user_id from roster where name = 'Pedido A') is null, 'pedir NÃO vincula';
end $$;
do $$ declare falhou boolean := false; begin
  begin perform solicitar_vinculo((select b from r)); exception when others then falhou := true; end;
  assert falhou, 'só um pedido pendente por conta';
end $$;
-- não escreve direto na tabela
do $$ declare falhou boolean := false; begin
  begin insert into roster_claims(roster_id, status) values ((select b from r), 'aprovado'); exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'jogador não insere direto';
  falhou := false;
  begin update roster_claims set status = 'aprovado'; exception when insufficient_privilege then falhou := true; end;
  assert falhou, 'jogador não aprova o próprio pedido';
  falhou := false;
  begin perform aprovar_vinculo((select id from roster_claims limit 1)); exception when others then falhou := true; end;
  assert falhou, 'jogador não chama aprovar';
end $$;

-- ---------- conta 12 pede o MESMO nome; só vê o próprio pedido ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000012', false);
select set_config('request.jwt.claims', '{"email":"j12@teste.com"}', false);
do $$ begin
  perform solicitar_vinculo((select a from r));
  assert (select count(*) from roster_claims) = 1, 'cada conta enxerga só o próprio pedido';
end $$;

-- ---------- admin aprova o da conta 11 ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare cid bigint; begin
  assert (select count(*) from roster_claims where status = 'pendente') = 2, 'admin vê todos os pedidos';
  select id into cid from roster_claims where email = 'j11@teste.com';
  perform aprovar_vinculo(cid);
  assert (select user_id from roster where name = 'Pedido A') = '00000000-0000-0000-0000-000000000011', 'aprovar vincula a conta ao nome';
  assert (select status from roster_claims where email = 'j12@teste.com') = 'recusado', 'outro pedido pelo mesmo nome perde a vez';
  assert exists (select 1 from admin_audit_log where acao = 'aprovar_vinculo' and (detalhes->>'claim_id')::bigint = cid), 'ação registrada no log';
  begin perform aprovar_vinculo(cid); assert false, 'não aprova duas vezes'; exception when raise_exception then null; end;
end $$;

-- ---------- conta 12: nome tomado, escolhe outro, cancela, pede de novo, admin recusa ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000012', false);
do $$ declare falhou boolean := false; begin
  begin perform solicitar_vinculo((select a from r)); exception when raise_exception then falhou := true; end;
  assert falhou, 'nome já vinculado não aceita novo pedido';
  perform solicitar_vinculo((select b from r));
  perform cancelar_vinculo();
  assert (select status from roster_claims where roster_id = (select b from r)) = 'cancelado', 'cancelar o próprio pedido';
  falhou := false;
  begin perform cancelar_vinculo(); exception when raise_exception then falhou := true; end;
  assert falhou, 'sem pedido pendente não há o que cancelar';
  perform solicitar_vinculo((select c from r));
end $$;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-00000000000a', false);
do $$ declare cid bigint; begin
  select id into cid from roster_claims where roster_id = (select c from r) and status = 'pendente';
  perform recusar_vinculo(cid);
  assert (select status from roster_claims where id = cid) = 'recusado';
  assert (select user_id from roster where name = 'Pedido C') is null, 'recusar não vincula';
  assert exists (select 1 from admin_audit_log where acao = 'recusar_vinculo');
  begin perform recusar_vinculo(cid); assert false, 'não recusa duas vezes'; exception when raise_exception then null; end;
end $$;

-- ---------- conta já vinculada não pede outro ----------
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000011', false);
do $$ declare falhou boolean := false; begin
  begin perform solicitar_vinculo((select c from r)); exception when raise_exception then falhou := true; end;
  assert falhou, 'conta já vinculada não pede outro nome';
end $$;

-- ---------- nada além do esperado mudou nos vínculos ----------
reset role;
do $$ begin assert (select count(*) from roster where user_id is not null) = (select n from antes_vinc) + 1, 'só 1 vínculo novo (o aprovado)'; end $$;
