-- JANELA DE VOTAÇÃO: fecha às 12h (horário de Brasília) do dia seguinte ao jogo.
-- Igual ao site (partida.html, votingWindowOpen): meia-noite do jogo + 36h.
-- Roda tudo de uma vez: se der erro, nada é alterado (begin/commit).

begin;

drop policy if exists "Elenco vota" on public.mvp_votes;
create policy "Elenco vota" on public.mvp_votes
  for insert
  with check (
    auth.uid() = voter_user_id
    and exists (select 1 from public.roster r where r.user_id = auth.uid())
    and exists (
      select 1
      from public.lineup_entries le
      join public.matches m on m.id = le.match_id
      where le.id = mvp_votes.voted_for_lineup_entry_id
        and le.match_id = mvp_votes.match_id
        and now() < ((m.date::timestamp + interval '36 hours') at time zone 'America/Sao_Paulo')
    )
  );

drop policy if exists "Elenco troca o proprio voto" on public.mvp_votes;
create policy "Elenco troca o proprio voto" on public.mvp_votes
  for update
  using (auth.uid() = voter_user_id)
  with check (
    auth.uid() = voter_user_id
    and exists (
      select 1
      from public.lineup_entries le
      join public.matches m on m.id = le.match_id
      where le.id = mvp_votes.voted_for_lineup_entry_id
        and le.match_id = mvp_votes.match_id
        and now() < ((m.date::timestamp + interval '36 hours') at time zone 'America/Sao_Paulo')
    )
  );

commit;

-- ============ DESFAZER (volta para 2 dias) ============
-- Troque "interval '36 hours') at time zone 'America/Sao_Paulo'" por "interval '2 days')"
-- nas duas regras acima e rode de novo.
