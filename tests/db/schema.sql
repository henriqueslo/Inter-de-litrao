-- Banco de TESTE que imita o do Supabase: papéis, auth.uid(), tabelas e regras RLS.
-- Serve só para os testes em tests/db. Não é aplicado em produção.
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true),''),'{}')::jsonb $$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid(), auth.jwt() to anon, authenticated;
grant usage on schema public to anon, authenticated;
create table public.matches(id bigserial primary key, date date not null, opponent text, home_score int, away_score int, is_open boolean default false, is_folga boolean default false, note text);
create table public.roster(id bigserial primary key, name text not null, position text, status text, user_id uuid constraint roster_user_id_unique unique references auth.users(id));
create table public.admins(user_id uuid primary key references auth.users(id));
create table public.lineup_entries(id bigserial primary key, match_id bigint references matches(id) on delete cascade, player_name text not null, gols int not null default 0, assistencias int not null default 0, amarelo int not null default 0, vermelho int not null default 0, mvp boolean not null default false, shirt_number int, position text);
create table public.mvp_votes(id bigserial primary key, match_id bigint references matches(id) on delete cascade, voter_user_id uuid references auth.users(id) on delete cascade, voted_for_lineup_entry_id bigint references lineup_entries(id) on delete cascade, created_at timestamptz default now(), unique(match_id, voter_user_id));
create view public.mvp_vote_counts as select match_id, voted_for_lineup_entry_id, count(*) as votes from mvp_votes group by match_id, voted_for_lineup_entry_id;
alter table matches enable row level security; alter table roster enable row level security;
alter table admins enable row level security; alter table lineup_entries enable row level security; alter table mvp_votes enable row level security;
create policy "Leitura publica lineup" on lineup_entries for select using (true);
create policy "Admin escreve lineup" on lineup_entries for all using (exists(select 1 from admins where admins.user_id=auth.uid())) with check (exists(select 1 from admins where admins.user_id=auth.uid()));
create policy "Leitura publica roster" on roster for select using (true);
create policy "Admin escreve roster" on roster for all using (exists(select 1 from admins where admins.user_id=auth.uid()));
create policy "Leitura publica matches" on matches for select using (true);
create policy "ver proprio admin" on admins for select using (auth.uid()=user_id);
create policy "Admin escreve matches" on matches for all using (exists(select 1 from admins where admins.user_id=auth.uid())) with check (exists(select 1 from admins where admins.user_id=auth.uid()));
create policy "Usuario ve seu proprio voto" on mvp_votes for select using (auth.uid()=voter_user_id);
create policy "Admin ve todos os votos" on mvp_votes for select using (exists(select 1 from admins where admins.user_id=auth.uid()));
-- "Elenco vota" e "Elenco troca o proprio voto" vêm de supabase/janela-votacao.sql (aplicado em run.sh)
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage on all sequences in schema public to anon, authenticated;
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'),('00000000-0000-0000-0000-00000000000b');
insert into admins values ('00000000-0000-0000-0000-00000000000a');
insert into matches(date,opponent) values ('2026-11-18','A'),('2026-11-25','B'),('2026-12-02','C');
insert into roster(name,position) values ('Beltrano Silva','ATA'),('Fulano','GOL'),('Zé Dup','MEI'),('zé dup','MEI');
insert into lineup_entries(match_id,player_name,gols,assistencias) values
 (1,'Beltrano Silva',2,1),(2,'beltrano silva ',1,0),(3,'Beltrano',3,2),
 (1,'Fulano',0,0),(2,'FULANO',0,1),
 (1,'Avulso',1,1),(3,'Avulso',0,0),
 (1,'Zé Dup',1,0);
