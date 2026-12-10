-- MIGRAÇÃO 003 — vínculo de conta com APROVAÇÃO do admin (Rode no SQL Editor do Supabase)
--
-- O jogador passa a PEDIR o vínculo de uma conta a um nome do elenco; um admin aprova ou recusa.
-- ADITIVA: cria tabela e funções novas. Não altera dados existentes (os 16 vínculos atuais seguem como estão).
-- A função antiga claim_roster continua funcionando (o site em cache não quebra); ela só é fechada
-- na migração 004, depois que o site novo estiver no ar.
-- Desfazer: supabase/v2/003-rollback.sql. Pode rodar mais de uma vez.

begin;

-- 1) pedidos de vínculo
create table if not exists public.roster_claims (
  id bigserial primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  email text default (auth.jwt() ->> 'email'),
  roster_id bigint not null references public.roster(id) on delete cascade,
  status text not null default 'pendente' check (status in ('pendente', 'aprovado', 'recusado', 'cancelado')),
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid
);
-- no máximo 1 pedido pendente por conta
create unique index if not exists roster_claims_um_pendente_uq on public.roster_claims (user_id) where status = 'pendente';
create index if not exists roster_claims_roster_idx on public.roster_claims (roster_id);

alter table public.roster_claims enable row level security;
drop policy if exists "Ve os proprios pedidos ou admin ve todos" on public.roster_claims;
create policy "Ve os proprios pedidos ou admin ve todos" on public.roster_claims
  for select using (
    user_id = auth.uid()
    or exists (select 1 from public.admins a where a.user_id = auth.uid())
  );
-- escrita só pelas funções abaixo (security definer): nenhum grant de escrita pela API
revoke all on public.roster_claims from anon, authenticated;
grant select on public.roster_claims to authenticated;

-- 2) o log de ações do admin aceita os novos tipos (só amplia a lista; nenhuma linha do log é tocada)
do $$
begin
  if exists (select 1 from pg_constraint where conname = 'admin_audit_log_acao_check' and conrelid = 'public.admin_audit_log'::regclass) then
    alter table public.admin_audit_log drop constraint admin_audit_log_acao_check;
  end if;
  alter table public.admin_audit_log add constraint admin_audit_log_acao_check
    check (acao = any (array['unificar','vincular_ficha','nao_e_a_mesma','desfazer','aprovar_vinculo','recusar_vinculo']));
end $$;

-- 3) jogador pede o vínculo
create or replace function public.solicitar_vinculo(p_roster_id bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare novo bigint;
begin
  if auth.uid() is null then raise exception 'Faça login para pedir o vínculo do seu nome.'; end if;
  if not exists (select 1 from public.roster where id = p_roster_id) then raise exception 'Jogador do elenco não encontrado.'; end if;
  if exists (select 1 from public.roster where user_id = auth.uid()) then raise exception 'Sua conta já está vinculada a um jogador.'; end if;
  if exists (select 1 from public.roster where id = p_roster_id and user_id is not null) then
    raise exception 'Esse nome já está vinculado a outra conta.';
  end if;
  if exists (select 1 from public.roster_claims where user_id = auth.uid() and status = 'pendente') then
    raise exception 'Você já tem um pedido aguardando aprovação.';
  end if;
  if (select count(*) from public.roster_claims where user_id = auth.uid()) >= 10 then
    raise exception 'Muitos pedidos feitos por esta conta. Fale com um admin.';
  end if;
  insert into public.roster_claims(user_id, email, roster_id) values (auth.uid(), auth.jwt() ->> 'email', p_roster_id)
    returning id into novo;
  return novo;
end $$;

-- 4) jogador cancela o próprio pedido pendente
create or replace function public.cancelar_vinculo()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  update public.roster_claims set status = 'cancelado', decided_at = now(), decided_by = auth.uid()
   where user_id = auth.uid() and status = 'pendente';
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Você não tem pedido pendente.'; end if;
end $$;

-- 5) admin aprova
create or replace function public.aprovar_vinculo(p_claim_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare c public.roster_claims%rowtype; nome text;
begin
  perform public.unif_checar_admin();
  select * into c from public.roster_claims where id = p_claim_id for update;
  if not found then raise exception 'Pedido não existe.'; end if;
  if c.status <> 'pendente' then raise exception 'Esse pedido já foi decidido (%).', c.status; end if;
  select name into nome from public.roster where id = c.roster_id for update;
  if exists (select 1 from public.roster where id = c.roster_id and user_id is not null) then
    raise exception 'Esse nome já está vinculado a outra conta.';
  end if;
  if exists (select 1 from public.roster where user_id = c.user_id) then
    raise exception 'Essa conta já está vinculada a outro jogador.';
  end if;
  update public.roster set user_id = c.user_id where id = c.roster_id;
  update public.roster_claims set status = 'aprovado', decided_at = now(), decided_by = auth.uid() where id = c.id;
  -- outros pedidos pendentes para o mesmo nome perdem a vez
  update public.roster_claims set status = 'recusado', decided_at = now(), decided_by = auth.uid()
   where roster_id = c.roster_id and status = 'pendente' and id <> c.id;
  insert into public.admin_audit_log(acao, detalhes)
    values ('aprovar_vinculo', jsonb_build_object('claim_id', c.id, 'roster_id', c.roster_id, 'roster_name', nome, 'user_id', c.user_id, 'email', c.email));
end $$;

-- 6) admin recusa
create or replace function public.recusar_vinculo(p_claim_id bigint)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare c public.roster_claims%rowtype; nome text;
begin
  perform public.unif_checar_admin();
  select * into c from public.roster_claims where id = p_claim_id for update;
  if not found then raise exception 'Pedido não existe.'; end if;
  if c.status <> 'pendente' then raise exception 'Esse pedido já foi decidido (%).', c.status; end if;
  select name into nome from public.roster where id = c.roster_id;
  update public.roster_claims set status = 'recusado', decided_at = now(), decided_by = auth.uid() where id = c.id;
  insert into public.admin_audit_log(acao, detalhes)
    values ('recusar_vinculo', jsonb_build_object('claim_id', c.id, 'roster_id', c.roster_id, 'roster_name', nome, 'user_id', c.user_id, 'email', c.email));
end $$;

revoke all on function public.solicitar_vinculo(bigint), public.cancelar_vinculo(), public.aprovar_vinculo(bigint), public.recusar_vinculo(bigint) from public, anon;
grant execute on function public.solicitar_vinculo(bigint), public.cancelar_vinculo(), public.aprovar_vinculo(bigint), public.recusar_vinculo(bigint) to authenticated;

commit;
