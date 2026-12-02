-- ENDURECIMENTO DE PERMISSÕES (rodar no SQL Editor do Supabase)
-- Não muda regras de RLS nem dados. Só remove permissões que o site não usa.
-- Para desfazer, rode o bloco "DESFAZER" no final.

-- 1) Ninguém precisa de TRUNCATE, TRIGGER ou REFERENCES via API (TRUNCATE ignora RLS)
revoke truncate, trigger, references on
  public.admins, public.lineup_entries, public.matches,
  public.mvp_votes, public.roster, public.mvp_vote_counts
from anon, authenticated;

-- 2) Visitante sem login só lê. Toda escrita no site exige login.
revoke insert, update, delete on
  public.admins, public.lineup_entries, public.matches,
  public.mvp_votes, public.roster, public.mvp_vote_counts
from anon;

-- 3) A view de contagem de votos é só leitura para todos
revoke insert, update, delete on public.mvp_vote_counts from authenticated;

-- 4) A tabela de admins não é alterada pelo site (admins entram só pelo painel do Supabase)
revoke insert, update, delete on public.admins from authenticated;

-- 5) claim_roster: exige estar logado
create or replace function public.claim_roster(target_roster_id bigint)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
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

-- ============ DESFAZER (só se algo quebrar) ============
-- grant insert, update, delete on public.admins, public.lineup_entries, public.matches,
--   public.mvp_votes, public.roster to anon, authenticated;
-- grant insert, update, delete on public.mvp_vote_counts to anon, authenticated;
