-- Banco de TESTE que imita o do Supabase: papéis, auth.uid(), tabelas e regras RLS.
-- Serve só para os testes em tests/db. Não é aplicado em produção.
do $$ begin
  if not exists (select from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end $$;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true),'')::uuid $$;
grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
grant usage on schema public to anon, authenticated;
create table public.matches(id bigserial primary key, date date, opponent text);
create table public.roster(id bigserial primary key, name text, position text, user_id uuid unique references auth.users(id));
create table public.admins(user_id uuid primary key references auth.users(id));
create table public.lineup_entries(id bigserial primary key, match_id bigint references matches(id) on delete cascade, player_name text not null, gols int default 0, assistencias int default 0, shirt_number int, position text);
alter table matches enable row level security; alter table roster enable row level security;
alter table admins enable row level security; alter table lineup_entries enable row level security;
create policy "Leitura publica lineup" on lineup_entries for select using (true);
create policy "Admin escreve lineup" on lineup_entries for all using (exists(select 1 from admins where admins.user_id=auth.uid())) with check (exists(select 1 from admins where admins.user_id=auth.uid()));
create policy "Leitura publica roster" on roster for select using (true);
create policy "Admin escreve roster" on roster for all using (exists(select 1 from admins where admins.user_id=auth.uid()));
create policy "Leitura publica matches" on matches for select using (true);
create policy "ver proprio admin" on admins for select using (auth.uid()=user_id);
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
