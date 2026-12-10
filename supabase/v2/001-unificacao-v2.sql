-- BACKOFFICE v2 · MIGRAÇÃO 001 · Unificação com regras (aliases), prévia, log e desfazer
--
-- ADITIVA: só cria tabelas/funções novas. NÃO faz update/delete/alter em lineup_entries, matches, roster,
-- mvp_votes nem admins. A única coisa existente que é trocada é a view player_stats, com as MESMAS colunas,
-- e só se a nova versão der resultado IDÊNTICO ao da atual (conferência automática abaixo; se der
-- diferença, a transação inteira é cancelada e nada muda).
--
-- Antes de rodar: supabase/backup/antes-v2.sql e `node tools/snapshot-historico.js`.
-- Depois de rodar: `node tools/verificar-historico.js` tem que dizer "histórico idêntico".
-- Para desfazer: supabase/v2/001-rollback.sql (docs/ROLLBACK-BACKOFFICE.md).
-- Pode rodar mais de uma vez sem problema. Rode no SQL Editor do Supabase.

begin;

-- ============================================================ tabelas novas
create table if not exists public.player_aliases (
  id         bigserial primary key,
  alias      text   not null check (btrim(alias) <> ''),
  alias_norm text   generated always as (lower(btrim(alias))) stored,
  roster_id  bigint not null references public.roster(id) on delete cascade,
  ativo      boolean not null default true,
  created_by uuid   default auth.uid(),
  created_at timestamptz not null default now()
);
-- só uma regra ativa por nome
create unique index if not exists player_aliases_ativo_uq on public.player_aliases(alias_norm) where ativo;
create index if not exists player_aliases_roster_idx on public.player_aliases(roster_id);

create table if not exists public.admin_audit_log (
  id          bigserial primary key,
  at          timestamptz not null default now(),
  admin_id    uuid default auth.uid(),
  acao        text  not null check (acao in ('unificar','vincular_ficha','nao_e_a_mesma','desfazer')),
  detalhes    jsonb not null default '{}'::jsonb,
  desfeita_em timestamptz,
  desfeita_por uuid
);
create index if not exists admin_audit_log_at_idx on public.admin_audit_log(at desc);

alter table public.player_aliases  enable row level security;
alter table public.admin_audit_log enable row level security;

-- aliases: todos leem (a view do ranking precisa); só admin escreve
drop policy if exists "Leitura publica aliases" on public.player_aliases;
create policy "Leitura publica aliases" on public.player_aliases for select using (true);
drop policy if exists "Admin escreve aliases" on public.player_aliases;
create policy "Admin escreve aliases" on public.player_aliases for all
  using      (exists (select 1 from public.admins a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- log: só admin lê e escreve
drop policy if exists "Admin le log" on public.admin_audit_log;
create policy "Admin le log" on public.admin_audit_log for select
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));
drop policy if exists "Admin escreve log" on public.admin_audit_log;
create policy "Admin escreve log" on public.admin_audit_log for insert
  with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));
drop policy if exists "Admin atualiza log" on public.admin_audit_log;
create policy "Admin atualiza log" on public.admin_audit_log for update
  using      (exists (select 1 from public.admins a where a.user_id = auth.uid()))
  with check (exists (select 1 from public.admins a where a.user_id = auth.uid()));

revoke all on public.player_aliases, public.admin_audit_log from anon, authenticated;
grant select on public.player_aliases to anon, authenticated;
grant insert, update, delete on public.player_aliases to authenticated;
grant select, insert, update on public.admin_audit_log to authenticated;
grant usage on sequence public.player_aliases_id_seq, public.admin_audit_log_id_seq to authenticated;

-- ============================================================ resolução única: ficha -> jogador
-- Ordem: 1) vínculo da própria ficha (roster_id)  2) regra ativa (alias)  3) nome igual a UM jogador do elenco.
create or replace function public.unif_resolver(p_roster_id bigint, p_nome text)
returns bigint
language sql
stable
set search_path = public
as $$
  select coalesce(
    p_roster_id,
    (select a.roster_id from public.player_aliases a where a.ativo and a.alias_norm = lower(btrim(p_nome))),
    (select min(r.id) from public.roster r where lower(btrim(r.name)) = lower(btrim(p_nome)) having count(*) = 1)
  )
$$;
revoke all on function public.unif_resolver(bigint, text) from public;
grant execute on function public.unif_resolver(bigint, text) to anon, authenticated;

-- ============================================================ ranking (view) — conferência de paridade
create or replace view public.player_stats_v2
with (security_invoker = true)
as
with resolvida as (
  select le.match_id, le.player_name, le.gols, le.assistencias,
         public.unif_resolver(le.roster_id, le.player_name) as rid
  from public.lineup_entries le
)
select
  coalesce(r.name, x.player_name)                  as name,
  count(distinct x.match_id)::int                  as jogos,
  coalesce(sum(x.gols), 0)::int                    as gols,
  coalesce(sum(x.assistencias), 0)::int            as assist
from resolvida x
left join public.roster r on r.id = x.rid
group by coalesce(r.id::text, 'n:' || x.player_name), coalesce(r.name, x.player_name);

do $$
declare diff int;
begin
  -- sem regras (aliases) ativas, a v2 TEM que dar exatamente o mesmo ranking da atual
  if not exists (select 1 from public.player_aliases where ativo) then
    select count(*) into diff from (
      (select * from public.player_stats except select * from public.player_stats_v2)
      union all
      (select * from public.player_stats_v2 except select * from public.player_stats)
    ) d;
    if diff <> 0 then
      raise exception 'PARIDADE FALHOU: player_stats_v2 difere de player_stats em % linha(s). Nada foi alterado.', diff;
    end if;
  end if;
end $$;

-- troca a view oficial (mesmas colunas/tipos; as permissões já existentes são mantidas)
create or replace view public.player_stats
with (security_invoker = true)
as
with resolvida as (
  select le.match_id, le.player_name, le.gols, le.assistencias,
         public.unif_resolver(le.roster_id, le.player_name) as rid
  from public.lineup_entries le
)
select
  coalesce(r.name, x.player_name)                  as name,
  count(distinct x.match_id)::int                  as jogos,
  coalesce(sum(x.gols), 0)::int                    as gols,
  coalesce(sum(x.assistencias), 0)::int            as assist
from resolvida x
left join public.roster r on r.id = x.rid
group by coalesce(r.id::text, 'n:' || x.player_name), coalesce(r.name, x.player_name);

drop view public.player_stats_v2;
grant select on public.player_stats to anon, authenticated;

-- ============================================================ funções do admin (security invoker: valem as regras de RLS)
create or replace function public.unif_checar_admin()
returns void
language plpgsql
stable
set search_path = public
as $$
begin
  if auth.uid() is null or not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Sem permissão: só administradores.';
  end if;
end $$;

-- Prévia (somente leitura): o que muda se o nome p_nome passar a contar como o jogador p_roster_id.
create or replace function public.unif_previa(p_nome text, p_roster_id bigint)
returns jsonb
language plpgsql
stable
set search_path = public
as $$
declare
  k text := lower(btrim(coalesce(p_nome, '')));
  r record;
  v jsonb;
begin
  perform public.unif_checar_admin();
  if k = '' then raise exception 'Informe o nome a unificar.'; end if;
  select id, name, position into r from public.roster where id = p_roster_id;
  if not found then raise exception 'Jogador do elenco não encontrado (id %).', p_roster_id; end if;

  with e as (
    select le.id, le.match_id, le.player_name, le.shirt_number, le.position, le.gols, le.assistencias,
           public.unif_resolver(le.roster_id, le.player_name) as rid,
           lower(btrim(le.player_name)) = k                  as do_nome
    from public.lineup_entries le
    where lower(btrim(le.player_name)) = k
       or public.unif_resolver(le.roster_id, le.player_name) = p_roster_id
  )
  select jsonb_build_object(
    'nome',  btrim(p_nome),
    'alvo',  jsonb_build_object('id', r.id, 'name', r.name, 'position', r.position),
    'fichas', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', e.id, 'match_id', e.match_id, 'date', m.date, 'opponent', m.opponent,
                 'shirt', e.shirt_number, 'position', e.position, 'gols', e.gols, 'assist', e.assistencias,
                 'vinculo_atual', e.rid) order by m.date, e.id)
        from e left join public.matches m on m.id = e.match_id where e.do_nome), '[]'::jsonb),
    'nome_stats', (select jsonb_build_object('fichas', count(*), 'jogos', count(distinct e.match_id),
                          'gols', coalesce(sum(e.gols), 0), 'assist', coalesce(sum(e.assistencias), 0),
                          'camisas', coalesce(jsonb_agg(distinct e.shirt_number) filter (where e.shirt_number is not null), '[]'::jsonb))
                   from e where e.do_nome),
    'agora', (select jsonb_build_object('jogos', count(distinct e.match_id),
                          'gols', coalesce(sum(e.gols), 0), 'assist', coalesce(sum(e.assistencias), 0),
                          'camisas', coalesce(jsonb_agg(distinct e.shirt_number) filter (where e.shirt_number is not null), '[]'::jsonb))
                   from e where e.rid = p_roster_id),
    'depois', (select jsonb_build_object('jogos', count(distinct e.match_id),
                          'gols', coalesce(sum(e.gols), 0), 'assist', coalesce(sum(e.assistencias), 0),
                          'camisas', coalesce(jsonb_agg(distinct e.shirt_number) filter (where e.shirt_number is not null), '[]'::jsonb))
                   from e),
    -- jogaram NO MESMO jogo: provavelmente são pessoas diferentes
    'conflitos', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'match_id', a.match_id, 'date', m.date, 'opponent', m.opponent,
                 'ficha_nome', a.player_name, 'ficha_camisa', a.shirt_number,
                 'ficha_alvo', b.player_name, 'camisa_alvo', b.shirt_number) order by m.date, a.id)
        from e a
        join e b on b.match_id = a.match_id and b.id <> a.id
        left join public.matches m on m.id = a.match_id
        where a.do_nome and a.rid is distinct from p_roster_id and b.rid = p_roster_id), '[]'::jsonb),
    'ja_unificado', ((select count(*) from e where do_nome) > 0
                     and not exists (select 1 from e where do_nome and rid is distinct from p_roster_id)),
    'ligadas_a_outros', coalesce((
        select jsonb_agg(distinct jsonb_build_object('id', x.rid, 'name', rr.name))
        from e x join public.roster rr on rr.id = x.rid
        where x.do_nome and x.rid <> p_roster_id), '[]'::jsonb)
  ) into v;
  return v;
end $$;

-- Cria a regra "nome -> jogador" (não altera nenhuma ficha). Devolve o id do registro no log.
create or replace function public.unif_aplicar(p_nome text, p_roster_id bigint, p_forcar boolean default false)
returns bigint
language plpgsql
set search_path = public
as $$
declare
  k text := lower(btrim(coalesce(p_nome, '')));
  alvo public.roster%rowtype;
  prev jsonb;
  outro bigint;
  novo_alias bigint;
  log_id bigint;
begin
  perform public.unif_checar_admin();
  if k = '' then raise exception 'Informe o nome a unificar.'; end if;
  select * into alvo from public.roster where id = p_roster_id;
  if not found then raise exception 'Jogador do elenco não encontrado (id %).', p_roster_id; end if;
  if k = lower(btrim(alvo.name)) then
    raise exception 'Esse nome já é igual ao do jogador; não precisa unificar.';
  end if;
  select min(r.id) into outro from public.roster r where lower(btrim(r.name)) = k and r.id <> p_roster_id;
  if outro is not null then
    raise exception 'Esse nome já pertence a outro jogador do elenco (id %). Unifique pelo elenco, não por regra.', outro;
  end if;
  if exists (select 1 from public.player_aliases a where a.ativo and a.alias_norm = k) then
    raise exception 'Esse nome já está unificado. Desfaça a regra atual antes de criar outra.';
  end if;

  prev := public.unif_previa(p_nome, p_roster_id);
  if (prev->'nome_stats'->>'fichas')::int = 0 then
    raise exception 'Nenhuma ficha com o nome "%" (confira a grafia).', btrim(p_nome);
  end if;
  if jsonb_array_length(prev->'conflitos') > 0 and not coalesce(p_forcar, false) then
    raise exception 'CONFLITO: "%" e "%" jogaram no mesmo jogo (% jogo(s)). Provavelmente são pessoas diferentes.',
      btrim(p_nome), alvo.name, jsonb_array_length(prev->'conflitos');
  end if;

  insert into public.player_aliases(alias, roster_id) values (btrim(p_nome), p_roster_id) returning id into novo_alias;
  insert into public.admin_audit_log(acao, detalhes) values ('unificar', jsonb_build_object(
    'alias_id', novo_alias, 'alias', btrim(p_nome), 'roster_id', p_roster_id, 'roster_name', alvo.name,
    'forcado', coalesce(p_forcar, false), 'conflitos', jsonb_array_length(prev->'conflitos'),
    'antes', prev->'agora', 'depois', prev->'depois')) returning id into log_id;
  return log_id;
end $$;

-- Corrige UMA ficha (p_roster_id nulo = solta a ficha, que volta a valer pelo nome). Guarda o valor anterior.
create or replace function public.unif_vincular_ficha(p_lineup_id bigint, p_roster_id bigint)
returns bigint
language plpgsql
set search_path = public
as $$
declare
  ficha record;
  log_id bigint;
  n int;
begin
  perform public.unif_checar_admin();
  if p_roster_id is not null and not exists (select 1 from public.roster where id = p_roster_id) then
    raise exception 'Jogador do elenco não encontrado (id %).', p_roster_id;
  end if;
  select id, match_id, player_name, roster_id into ficha from public.lineup_entries where id = p_lineup_id for update;
  if not found then raise exception 'Ficha não encontrada (id %).', p_lineup_id; end if;
  if ficha.roster_id is not distinct from p_roster_id then
    raise exception 'A ficha já está assim; nada a fazer.';
  end if;
  update public.lineup_entries set roster_id = p_roster_id where id = p_lineup_id;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'Nenhuma ficha foi alterada (permissão?).'; end if;
  insert into public.admin_audit_log(acao, detalhes) values ('vincular_ficha', jsonb_build_object(
    'lineup_id', ficha.id, 'match_id', ficha.match_id, 'player_name', ficha.player_name,
    'anterior', ficha.roster_id, 'novo', p_roster_id)) returning id into log_id;
  return log_id;
end $$;

-- Marca "esses dois nomes NÃO são a mesma pessoa" (some da fila de sugestões; reversível).
create or replace function public.unif_nao_e_a_mesma(p_nome text, p_roster_id bigint)
returns bigint
language plpgsql
set search_path = public
as $$
declare log_id bigint;
begin
  perform public.unif_checar_admin();
  if btrim(coalesce(p_nome, '')) = '' then raise exception 'Informe o nome.'; end if;
  if not exists (select 1 from public.roster where id = p_roster_id) then
    raise exception 'Jogador do elenco não encontrado (id %).', p_roster_id;
  end if;
  insert into public.admin_audit_log(acao, detalhes) values ('nao_e_a_mesma', jsonb_build_object(
    'nome', btrim(p_nome), 'nome_norm', lower(btrim(p_nome)), 'roster_id', p_roster_id)) returning id into log_id;
  return log_id;
end $$;

-- Desfaz uma ação do log (a regra é desativada e fica guardada; a ficha volta ao vínculo anterior).
create or replace function public.unif_desfazer(p_log_id bigint)
returns void
language plpgsql
set search_path = public
as $$
declare
  l public.admin_audit_log%rowtype;
  n int;
begin
  perform public.unif_checar_admin();
  select * into l from public.admin_audit_log where id = p_log_id for update;
  if not found then raise exception 'Registro % não existe.', p_log_id; end if;
  if l.desfeita_em is not null then raise exception 'Essa ação já foi desfeita.'; end if;

  if l.acao = 'unificar' then
    update public.player_aliases set ativo = false where id = (l.detalhes->>'alias_id')::bigint and ativo;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'A regra já estava desativada ou não existe mais.'; end if;
  elsif l.acao = 'vincular_ficha' then
    -- só volta se a ficha continua como esta ação a deixou (senão alguém mexeu depois)
    update public.lineup_entries
       set roster_id = nullif(l.detalhes->>'anterior', '')::bigint
     where id = (l.detalhes->>'lineup_id')::bigint
       and roster_id is not distinct from nullif(l.detalhes->>'novo', '')::bigint;
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'A ficha foi alterada depois desta ação; revise manualmente.'; end if;
  elsif l.acao = 'nao_e_a_mesma' then
    null; -- só remove a marca
  else
    raise exception 'Essa ação não pode ser desfeita.';
  end if;

  update public.admin_audit_log set desfeita_em = now(), desfeita_por = auth.uid() where id = p_log_id;
  insert into public.admin_audit_log(acao, detalhes) values ('desfazer', jsonb_build_object('log_id', p_log_id, 'acao', l.acao));
end $$;

revoke all on function public.unif_checar_admin(), public.unif_previa(text, bigint),
  public.unif_aplicar(text, bigint, boolean), public.unif_vincular_ficha(bigint, bigint),
  public.unif_nao_e_a_mesma(text, bigint), public.unif_desfazer(bigint) from public, anon;
grant execute on function public.unif_checar_admin(), public.unif_previa(text, bigint),
  public.unif_aplicar(text, bigint, boolean), public.unif_vincular_ficha(bigint, bigint),
  public.unif_nao_e_a_mesma(text, bigint), public.unif_desfazer(bigint) to authenticated;

commit;

-- ===== CONFERÊNCIAS (rode depois, uma por vez) =====
-- A) Tem que continuar igual ao snapshot: no seu computador, `node tools/verificar-historico.js` → "histórico idêntico".
-- B) Nenhum nome repetido no ranking:
--    select name, count(*) from public.player_stats group by name having count(*) > 1;
-- C) As tabelas novas começam vazias:
--    select (select count(*) from public.player_aliases) aliases, (select count(*) from public.admin_audit_log) log;
