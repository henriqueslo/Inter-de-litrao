# Backoffice v2: como aplicar e como desfazer

Regra de ouro: **os dados do histórico (jogos, fichas, elenco, votos) nunca são alterados pela migração.** A migração só cria
tabelas e funções novas e troca a view `player_stats` por uma equivalente (conferida automaticamente; se der diferença, a
transação inteira é cancelada). Tudo abaixo é rodado por você, no computador e no SQL Editor do Supabase.

## 1. Antes de qualquer mudança (uma vez)

1. **Backup do Supabase** (painel → Database → Backups; se o plano não tiver, use o passo 2).
2. **Cópia dentro do banco:** rode `supabase/backup/antes-v2.sql` no SQL Editor. Cria o schema `backup_20261210` com cópia das
   tabelas e o texto de views, funções e policies de hoje. Rodar de novo não sobrescreve o backup. Rode a conferência que está no fim do arquivo.
3. **Foto do histórico público** no seu computador:
   ```powershell
   node tools/snapshot-historico.js antes-v2
   ```
   Salva em `snapshots/` (fora do git). Guarde esse arquivo até o v2 estar estável.
4. Ponto de retorno do código: a tag `pre-backoffice-v2` (commit `c5fd263`, antes do v2).

## 2. Aplicar (ordem: banco → conferir → código)

1. Tire uma foto nova logo antes (`node tools/snapshot-historico.js antes-001`).
2. SQL Editor: rode `supabase/v2/001-unificacao-v2.sql`. Se aparecer `PARIDADE FALHOU`, **nada foi alterado**; me avise.
3. Confira:
   ```powershell
   node tools/verificar-historico.js
   ```
   Tem que terminar com `✓ histórico idêntico ao snapshot` (jogos, fichas, elenco, ranking, votos).
4. Só então publique o código do site (merge do PR).

Evite mexer em quarta depois das 17h e até quinta ao meio-dia (jogo e votação aberta).

## 3. Quando desfazer, e o que rodar

| Sinal | O que fazer |
|---|---|
| `verificar-historico` mostra diferença que você não esperava | Parar. Rodar o **rollback da migração** (4.1). Conferir de novo. |
| Ranking do site com nome repetido ou números diferentes | Rollback da migração (4.1). |
| Admin novo não abre ou não salva | Abrir a tela antiga com `?v1=1`. Se continuar, **rollback do código** (4.3). |
| Uma unificação ficou errada | Na tela, **Desfazer** (ação registrada). Não precisa de rollback. |
| Dado de ficha/jogo/elenco/voto estragado (não deveria acontecer) | Restaurar do backup (4.2). |

### 4.1 Rollback da migração (banco)

SQL Editor: rode `supabase/v2/001-rollback.sql`. Ele:

- recria `player_stats` exatamente como era (`supabase/unificacao-ranking.sql`);
- remove as funções `unif_*`;
- copia o conteúdo de `player_aliases` e `admin_audit_log` para o schema `v2_arquivo` e remove as tabelas de `public`.

Se já existiam regras de unificação ativas, esses nomes voltam a aparecer separados no ranking (as fichas mantêm o nome original).
Para ver quais eram: `select alias, roster_id from v2_arquivo.player_aliases_<data> where ativo;`.
Depois:

```powershell
node tools/verificar-historico.js --ignorar=player_stats
```

### 4.1b Rollback da migração 002 (regras de integridade)

SQL Editor: rode `supabase/v2/002-rollback.sql`. Remove só as três regras CHECK (`lineup_entries_numeros_ok`, `lineup_entries_camisa_ok`, `matches_placar_ok`). Nenhum dado é tocado. Use se o admin passar a recusar salvamentos legítimos.

### 4.1c Rollback do vínculo com aprovação (migrações 003 e 004)

Ordem de desfazer: **004 primeiro, depois 003**.

- `supabase/v2/004-rollback.sql`: devolve a permissão de `claim_roster` (vínculo instantâneo como antes). Use se jogadores não conseguirem pedir vínculo.
- `supabase/v2/003-rollback.sql`: remove as funções `solicitar_vinculo`, `cancelar_vinculo`, `aprovar_vinculo`, `recusar_vinculo` e copia a tabela `roster_claims` para o schema `v2_arquivo` antes de tirá-la de `public`. Vínculos já aprovados (`roster.user_id`) **não** são desfeitos; para desfazer um, use "Desvincular" no admin Elenco.
- Se desfizer só o banco, volte também o código do site (`git revert -m 1` do PR), senão o botão "Pedir vínculo" dará erro.

### 4.1d Rollback da privacidade do elenco (migrações 005 e 006)

Ordem de desfazer: **006 primeiro, depois 005**.

- `supabase/v2/006-rollback.sql`: visitante volta a ler a tabela `roster` inteira (como antes). Use se alguma página pública der "permission denied" ao carregar o elenco.
- `supabase/v2/005-rollback.sql`: remove a view `roster_public`. Só rode depois do 006-rollback, ou o site novo perde a lista de nomes livres.

### 4.1e Rollback do gol contra (migração 007)

- A 007 só **acrescenta** duas colunas (`matches.gols_contra_adv` e `lineup_entries.gols_contra`, padrão 0). Aplique **antes** de publicar o código novo do admin: sem as colunas, "Salvar jogo" e "Salvar ficha" mostram "o banco ainda não tem as colunas de gol contra".
- `supabase/v2/007-rollback.sql`: copia os gols contra já lançados para o schema `v2_arquivo` e remove as colunas. Gols, placares e o resto da ficha não são tocados.
- Se desfizer só o banco, volte também o código do site (`git revert -m 1` do PR), senão o admin tenta gravar as colunas removidas.

### 4.1f Rollback da formação e do campo (migração 008)

- A 008 só **acrescenta** duas colunas vazias (`matches.formation` e `lineup_entries.slot`). Aplique **antes** de publicar o código do campo: sem elas, "Salvar ficha" mostra "o banco ainda não tem as colunas da formação do campo".
- `supabase/v2/008-rollback.sql`: copia formação e lugares já lançados para o schema `v2_arquivo` e remove as colunas. Gols, placares, posições e o resto da ficha não são tocados.
- Se desfizer só o banco, volte também o código do site (`git revert -m 1` do PR), senão o admin tenta gravar as colunas removidas. Fichas antigas continuam abrindo: o campo é remontado pela posição de cada jogador.

### 4.2 Restaurar dados do backup (último recurso)

As cópias estão em `backup_20261210`. Restaure **só o que estragou**, sem truncar nada:

```sql
-- fichas apagadas
insert into public.lineup_entries
select * from backup_20261210.lineup_entries b
where not exists (select 1 from public.lineup_entries l where l.id = b.id);

-- vínculos (roster_id) e demais campos de fichas alteradas
update public.lineup_entries l
set roster_id = b.roster_id, player_name = b.player_name, shirt_number = b.shirt_number, "position" = b."position",
    gols = b.gols, assistencias = b.assistencias
from backup_20261210.lineup_entries b
where b.id = l.id and (l.roster_id, l.player_name) is distinct from (b.roster_id, b.player_name);
```

Para `matches`, `roster`, `mvp_votes` e `admins` o padrão é o mesmo (`insert ... where not exists` para o que sumiu).
Para recriar uma view, função ou policy como era: `select definicao from backup_20261210.definicoes where tipo = 'view' and nome = 'player_stats';`.

### 4.3 Rollback do código (site)

```powershell
git revert -m 1 <commit-do-merge>
git push
```

O GitHub Pages republica em cerca de 1 minuto. Alternativa: voltar tudo ao ponto de partida com `git checkout pre-backoffice-v2` numa branch nova.
Ordem de rollback total: **código primeiro, banco depois**.

## 5. O que é testado automaticamente

O job `banco` do CI (`tests/db/run.sh`) aplica a migração duas vezes, confirma que o ranking e as tabelas ficaram idênticos,
roda o rollback duas vezes, confirma de novo que tudo voltou ao estado de antes, reaplica e roda os testes da unificação
(prévia, conflito, regra para fichas futuras, desfazer, permissões de admin, jogador e visitante).

## 6. Depois de estável

Passados alguns jogos sem problema, apague o backup: `drop schema backup_20261210 cascade;`.
