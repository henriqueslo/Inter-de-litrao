-- BASELINE DO BANCO DE PRODUÇÃO (schema public) — GERADO por tools/gerar-baseline.js
-- Fonte: esquema-producao-2026-12-10.json (coletado com supabase/baseline/coletar.sql).
-- REFERÊNCIA PARA REVISÃO E TESTES: não rode em produção. Para atualizar, rode coletar.sql de novo e regenere.

-- ===== Tabelas e colunas =====
create table public."admin_audit_log" (
  "id" int8 not null default nextval('admin_audit_log_id_seq'::regclass),
  "at" timestamptz not null default now(),
  "admin_id" uuid default auth.uid(),
  "acao" text not null,
  "detalhes" jsonb not null default '{}'::jsonb,
  "desfeita_em" timestamptz,
  "desfeita_por" uuid
);
create table public."admins" (
  "user_id" uuid not null
);
create table public."lineup_entries" (
  "id" int8 not null,
  "match_id" int8,
  "shirt_number" int4,
  "position" text,
  "player_name" text not null,
  "gols" int4 not null default 0,
  "assistencias" int4 not null default 0,
  "amarelo" int4 not null default 0,
  "vermelho" int4 not null default 0,
  "mvp" bool not null default false,
  "roster_id" int8
);
create table public."matches" (
  "id" int8 not null,
  "date" date not null,
  "opponent" text,
  "home_score" int4,
  "away_score" int4,
  "is_open" bool default false,
  "is_folga" bool default false,
  "note" text
);
create table public."mvp_votes" (
  "id" int8 not null,
  "match_id" int8,
  "voter_user_id" uuid,
  "voted_for_lineup_entry_id" int8,
  "created_at" timestamptz default now()
);
create table public."player_aliases" (
  "id" int8 not null default nextval('player_aliases_id_seq'::regclass),
  "alias" text not null,
  "alias_norm" text,
  "roster_id" int8 not null,
  "ativo" bool not null default true,
  "created_by" uuid default auth.uid(),
  "created_at" timestamptz not null default now()
);
create table public."roster" (
  "id" int8 not null,
  "name" text not null,
  "position" text,
  "status" text,
  "user_id" uuid
);

-- ===== Constraints (p=primária, f=estrangeira, u=única, c=check) =====
alter table admin_audit_log add constraint "admin_audit_log_acao_check" CHECK ((acao = ANY (ARRAY['unificar'::text, 'vincular_ficha'::text, 'nao_e_a_mesma'::text, 'desfazer'::text])));
alter table admin_audit_log add constraint "admin_audit_log_pkey" PRIMARY KEY (id);
alter table admins add constraint "admins_pkey" PRIMARY KEY (user_id);
alter table admins add constraint "admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table lineup_entries add constraint "lineup_entries_match_id_fkey" FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE;
alter table lineup_entries add constraint "lineup_entries_pkey" PRIMARY KEY (id);
alter table lineup_entries add constraint "lineup_entries_roster_id_fkey" FOREIGN KEY (roster_id) REFERENCES roster(id) ON DELETE SET NULL;
alter table matches add constraint "matches_pkey" PRIMARY KEY (id);
alter table mvp_votes add constraint "mvp_votes_match_id_fkey" FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE;
alter table mvp_votes add constraint "mvp_votes_match_id_voter_user_id_key" UNIQUE (match_id, voter_user_id);
alter table mvp_votes add constraint "mvp_votes_pkey" PRIMARY KEY (id);
alter table mvp_votes add constraint "mvp_votes_voted_for_lineup_entry_id_fkey" FOREIGN KEY (voted_for_lineup_entry_id) REFERENCES lineup_entries(id) ON DELETE CASCADE;
alter table mvp_votes add constraint "mvp_votes_voter_user_id_fkey" FOREIGN KEY (voter_user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table player_aliases add constraint "player_aliases_alias_check" CHECK ((btrim(alias) <> ''::text));
alter table player_aliases add constraint "player_aliases_pkey" PRIMARY KEY (id);
alter table player_aliases add constraint "player_aliases_roster_id_fkey" FOREIGN KEY (roster_id) REFERENCES roster(id) ON DELETE CASCADE;
alter table roster add constraint "roster_pkey" PRIMARY KEY (id);
alter table roster add constraint "roster_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
alter table roster add constraint "roster_user_id_unique" UNIQUE (user_id);

-- ===== Índices =====
CREATE INDEX admin_audit_log_at_idx ON public.admin_audit_log USING btree (at DESC);
CREATE UNIQUE INDEX admin_audit_log_pkey ON public.admin_audit_log USING btree (id);
CREATE UNIQUE INDEX admins_pkey ON public.admins USING btree (user_id);
CREATE INDEX idx_lineup_match ON public.lineup_entries USING btree (match_id);
CREATE UNIQUE INDEX lineup_entries_pkey ON public.lineup_entries USING btree (id);
CREATE INDEX lineup_entries_roster_id_idx ON public.lineup_entries USING btree (roster_id);
CREATE UNIQUE INDEX matches_pkey ON public.matches USING btree (id);
CREATE UNIQUE INDEX mvp_votes_match_id_voter_user_id_key ON public.mvp_votes USING btree (match_id, voter_user_id);
CREATE UNIQUE INDEX mvp_votes_pkey ON public.mvp_votes USING btree (id);
CREATE UNIQUE INDEX player_aliases_ativo_uq ON public.player_aliases USING btree (alias_norm) WHERE ativo;
CREATE UNIQUE INDEX player_aliases_pkey ON public.player_aliases USING btree (id);
CREATE INDEX player_aliases_roster_idx ON public.player_aliases USING btree (roster_id);
CREATE UNIQUE INDEX roster_pkey ON public.roster USING btree (id);
CREATE UNIQUE INDEX roster_user_id_unique ON public.roster USING btree (user_id);

-- ===== RLS =====
alter table public."admin_audit_log" enable row level security;
alter table public."admins" enable row level security;
alter table public."lineup_entries" enable row level security;
alter table public."matches" enable row level security;
alter table public."mvp_votes" enable row level security;
alter table public."player_aliases" enable row level security;
alter table public."roster" enable row level security;

-- ===== Policies =====
create policy "Admin atualiza log" on public."admin_audit_log" as permissive for update to public
  using (EXISTS ( SELECT 1 FROM admins a WHERE (a.user_id = auth.uid())))
  with check (EXISTS ( SELECT 1 FROM admins a WHERE (a.user_id = auth.uid())))
;
create policy "Admin escreve log" on public."admin_audit_log" as permissive for insert to public
  with check (EXISTS ( SELECT 1 FROM admins a WHERE (a.user_id = auth.uid())))
;
create policy "Admin le log" on public."admin_audit_log" as permissive for select to public
  using (EXISTS ( SELECT 1 FROM admins a WHERE (a.user_id = auth.uid())))
;
create policy "Usuario ve seu proprio status de admin" on public."admins" as permissive for select to public
  using (auth.uid() = user_id)
;
create policy "Admin escreve lineup" on public."lineup_entries" as permissive for all to public
  using (EXISTS ( SELECT 1 FROM admins WHERE (admins.user_id = auth.uid())))
  with check (EXISTS ( SELECT 1 FROM admins WHERE (admins.user_id = auth.uid())))
;
create policy "Leitura publica lineup" on public."lineup_entries" as permissive for select to public
  using true
;
create policy "Admin escreve matches" on public."matches" as permissive for all to public
  using (EXISTS ( SELECT 1 FROM admins WHERE (admins.user_id = auth.uid())))
  with check (EXISTS ( SELECT 1 FROM admins WHERE (admins.user_id = auth.uid())))
;
create policy "Leitura publica matches" on public."matches" as permissive for select to public
  using true
;
create policy "Admin ve todos os votos" on public."mvp_votes" as permissive for select to public
  using (EXISTS ( SELECT 1 FROM admins WHERE (admins.user_id = auth.uid())))
;
create policy "Elenco troca o proprio voto" on public."mvp_votes" as permissive for update to public
  using (auth.uid() = voter_user_id)
  with check ((auth.uid() = voter_user_id) AND (EXISTS ( SELECT 1 FROM (lineup_entries le JOIN matches m ON ((m.id = le.match_id))) WHERE ((le.id = mvp_votes.voted_for_lineup_entry_id) AND (le.match_id = mvp_votes.match_id) AND (now() < (((m.date)::timestamp without time zone + '36:00:00'::interval) AT TIME ZONE 'America/Sao_Paulo'::text))))))
;
create policy "Elenco vota" on public."mvp_votes" as permissive for insert to public
  with check ((auth.uid() = voter_user_id) AND (EXISTS ( SELECT 1 FROM roster r WHERE (r.user_id = auth.uid()))) AND (EXISTS ( SELECT 1 FROM (lineup_entries le JOIN matches m ON ((m.id = le.match_id))) WHERE ((le.id = mvp_votes.voted_for_lineup_entry_id) AND (le.match_id = mvp_votes.match_id) AND (now() < (((m.date)::timestamp without time zone + '36:00:00'::interval) AT TIME ZONE 'America/Sao_Paulo'::text))))))
;
create policy "Usuario ve seu proprio voto" on public."mvp_votes" as permissive for select to public
  using (auth.uid() = voter_user_id)
;
create policy "Admin escreve aliases" on public."player_aliases" as permissive for all to public
  using (EXISTS ( SELECT 1 FROM admins a WHERE (a.user_id = auth.uid())))
  with check (EXISTS ( SELECT 1 FROM admins a WHERE (a.user_id = auth.uid())))
;
create policy "Leitura publica aliases" on public."player_aliases" as permissive for select to public
  using true
;
create policy "Admin escreve roster" on public."roster" as permissive for all to public
  using (EXISTS ( SELECT 1 FROM admins WHERE (admins.user_id = auth.uid())))
  with check (EXISTS ( SELECT 1 FROM admins WHERE (admins.user_id = auth.uid())))
;
create policy "Leitura publica roster" on public."roster" as permissive for select to public
  using true
;

-- ===== Views =====
create view public."mvp_vote_counts" as SELECT match_id, voted_for_lineup_entry_id, count(*) AS votes FROM mvp_votes GROUP BY match_id, voted_for_lineup_entry_id;
create view public."player_stats" with (security_invoker=true) as WITH resolvida AS ( SELECT le.match_id, le.player_name, le.gols, le.assistencias, unif_resolver(le.roster_id, le.player_name) AS rid FROM lineup_entries le ) SELECT COALESCE(r.name, x.player_name) AS name, (count(DISTINCT x.match_id))::integer AS jogos, (COALESCE(sum(x.gols), (0)::bigint))::integer AS gols, (COALESCE(sum(x.assistencias), (0)::bigint))::integer AS assist FROM (resolvida x LEFT JOIN roster r ON ((r.id = x.rid))) GROUP BY COALESCE((r.id)::text, ('n:'::text || x.player_name)), COALESCE(r.name, x.player_name);

-- ===== Funções =====
CREATE OR REPLACE FUNCTION public.claim_roster(target_roster_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null then
    raise exception 'Faça login para vincular seu nome.';
  end if;

  update roster
  set user_id = auth.uid()
  where id = target_roster_id
    and user_id is null;

  if not found then
    raise exception 'Não foi possível vincular esse jogador (nome já pode estar em uso, ou você já vinculou outro).';
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.unif_aplicar(p_nome text, p_roster_id bigint, p_forcar boolean DEFAULT false)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.unif_checar_admin()
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is null or not exists (select 1 from public.admins a where a.user_id = auth.uid()) then
    raise exception 'Sem permissão: só administradores.';
  end if;
end $function$;

CREATE OR REPLACE FUNCTION public.unif_desfazer(p_log_id bigint)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.unif_nao_e_a_mesma(p_nome text, p_roster_id bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.unif_previa(p_nome text, p_roster_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.unif_resolver(p_roster_id bigint, p_nome text)
 RETURNS bigint
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select coalesce(
    p_roster_id,
    (select a.roster_id from public.player_aliases a where a.ativo and a.alias_norm = lower(btrim(p_nome))),
    (select min(r.id) from public.roster r where lower(btrim(r.name)) = lower(btrim(p_nome)) having count(*) = 1)
  )
$function$;

CREATE OR REPLACE FUNCTION public.unif_vincular_ficha(p_lineup_id bigint, p_roster_id bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
end $function$;

CREATE OR REPLACE FUNCTION public.vincular_nome_ao_elenco(p_nome text, p_roster_id bigint)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare n integer;
begin
  if not exists (select 1 from public.roster where id = p_roster_id) then
    raise exception 'Jogador do elenco não encontrado.';
  end if;
  update public.lineup_entries set roster_id = p_roster_id where player_name = p_nome;
  get diagnostics n = row_count;
  return n;
end;
$function$;

-- ===== Permissões de tabela (anon / authenticated) =====
grant insert, select, update on public."admin_audit_log" to authenticated;
grant select on public."admins" to anon;
grant select on public."admins" to authenticated;
grant select on public."lineup_entries" to anon;
grant delete, insert, select, update on public."lineup_entries" to authenticated;
grant select on public."matches" to anon;
grant delete, insert, select, update on public."matches" to authenticated;
grant select on public."mvp_vote_counts" to anon;
grant select on public."mvp_vote_counts" to authenticated;
grant select on public."mvp_votes" to anon;
grant delete, insert, select, update on public."mvp_votes" to authenticated;
grant select on public."player_aliases" to anon;
grant delete, insert, select, update on public."player_aliases" to authenticated;
grant select on public."player_stats" to anon;
grant select on public."player_stats" to authenticated;
grant select on public."roster" to anon;
grant delete, insert, select, update on public."roster" to authenticated;

-- ===== Permissões de execução de funções =====
grant execute on function public.claim_roster to anon;  -- confira os argumentos no bloco de funções
grant execute on function public.claim_roster to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_aplicar to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_checar_admin to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_desfazer to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_nao_e_a_mesma to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_previa to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_resolver to anon;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_resolver to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.unif_vincular_ficha to authenticated;  -- confira os argumentos no bloco de funções
grant execute on function public.vincular_nome_ao_elenco to authenticated;  -- confira os argumentos no bloco de funções

-- Contagens no dia da coleta: {"admins":1,"mvp_votes":25,"roster_total":33,"roster_com_conta":16}
