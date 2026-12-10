-- ROLLBACK da migração 006: visitante volta a ler a tabela roster inteira (como antes). Pode rodar mais de uma vez.
begin;
grant select on public.roster to anon;
commit;
