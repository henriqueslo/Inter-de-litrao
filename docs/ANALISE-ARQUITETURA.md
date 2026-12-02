# Análise de arquitetura — Inter de Litrão

Data: 2026-12-02. Fontes: leitura de `index.html`, `partida.html`, `admin*.html`, `conta.js`, `js/*.js`, `supabase/*.sql`, `tests/`, `.github/workflows/ci.yml`, `README.md`.
Aviso: `css/`, `index.html`, `partida.html` e `js/index.js` estão sendo redesenhados em paralelo. Os números de linha desses arquivos podem ter se deslocado; confirme pelo trecho citado.
O projeto não tem código Java. Os princípios de arquitetura de backend/dados (contratos, integridade, RLS, índices, migrações) foram aplicados ao Supabase/SQL em `supabase/`.

## 1. Componentes e fluxo de dados

Site estático (GitHub Pages, domínio em `CNAME`) sem build e sem módulos. Cada página carrega scripts clássicos em ordem fixa e fala direto com o Supabase por `fetch` (PostgREST + GoTrue).

| Componente | Arquivo | Estado |
|---|---|---|
| Config pública (URL + chave publishable) | `js/config.js` | ligado |
| Conta do jogador (login, cadastro, vínculo ao elenco, modal) | `conta.js` | ligado (index, partida) |
| Home: próximo jogo, agenda, resultados, stats, ranking, formulário WhatsApp | `js/index.js` | ligado |
| Ficha da partida, votação do craque, arte de compartilhamento (canvas) | `js/partida.js` | ligado |
| Admin comum: login, `verifyIsAdmin`, logout | `js/admin-common.js` | ligado |
| Admin jogos/escalação, auditoria placar x gols | `js/admin-jogos.js` | ligado |
| Admin elenco, unificação de nomes | `js/admin-elenco.js` | ligado |
| Banco: tabelas `matches`, `roster`, `lineup_entries`, `mvp_votes`, `admins`; views `player_stats`, `mvp_vote_counts`; RPCs `claim_roster`, `vincular_nome_ao_elenco` | `supabase/*.sql` | ligado (DDL base e policies NÃO estão no repositório) |
| Testes: estático, e2e Playwright com Supabase simulado, SQL em Postgres 16 | `tests/`, `ci.yml` | ligado |
| PWA/offline, cache de dados, SEO por partida, módulos ESM | — | não existe |

```mermaid
flowchart LR
  subgraph Navegador
    IDX[index.html + js/index.js]
    PAR[partida.html + js/partida.js]
    CTA[conta.js]
    ADM[admin*.html + js/admin-*.js]
    CFG[js/config.js]
    SS[(sessionStorage<br/>ilb_player_token / ilb_admin_token)]
  end
  subgraph Supabase
    AUTH[GoTrue /auth/v1]
    REST[PostgREST /rest/v1<br/>RLS por tabela]
    DB[(Postgres)]
  end
  WA[wa.me WhatsApp]
  CFG --> IDX & PAR & ADM
  CTA --> IDX & PAR
  CTA <--> SS
  ADM <--> SS
  IDX -- "GET anon: matches, player_stats (fallback lineup_entries)" --> REST
  IDX -- "GET /user, roster" --> AUTH
  IDX -- "abre mensagem pronta" --> WA
  PAR -- "GET anon: matches, lineup_entries, mvp_vote_counts" --> REST
  PAR -- "JWT jogador: mvp_votes GET/POST/PATCH, rpc claim_roster" --> REST
  CTA -- "token, signup" --> AUTH
  ADM -- "JWT admin: CRUD matches, lineup_entries, roster, rpc vincular_nome_ao_elenco" --> REST
  REST --> DB
  AUTH --> DB
```

Fluxos principais:
1. Leitura pública: `index.js:3-54` (`supaGet`, `loadData`) busca `matches` e a view `player_stats`; renderiza por `innerHTML` com `esc()`. Atualiza no intervalo de 60 s (`index.js:411`) e ao voltar para a aba após 10 min (`index.js:428`).
2. Votação: `partida.js:61-192` lê contagem (`mvp_vote_counts`), sessão e voto próprio, e grava em `mvp_votes`. A janela é aplicada no cliente (`partida.js:55`) e de fato pelo RLS (`supabase/janela-votacao.sql`).
3. Conta: cadastro/login em `conta.js:152-196`, token em `sessionStorage`, `claim_roster` (SECURITY DEFINER) liga `auth.uid()` a uma linha livre de `roster`.
4. Admin: login, depois checagem `admins` (RLS devolve só a própria linha, `admin-common.js:56`), depois CRUD com o JWT do admin; a autorização real é o RLS.
5. Ranking: soma no banco (`player_stats`, junta por `roster_id`; sem vínculo, por nome). Há fallback no cliente (`index.js:24-33`).

## 2. Riscos e achados priorizados

Severidade: P0 corrigir logo; P1 importante; P2 melhoria; P3 detalhe.

### Segurança, RLS e CSP

| # | Sev | Achado (arquivo:linha) | Impacto | Correção sugerida |
|---|---|---|---|---|
| S1 | P0 | DDL base, policies de `matches`/`roster`/`mvp_votes`/`admins` e a view `mvp_vote_counts` não estão versionados. `supabase/` só tem patches e `auditoria.sql` (somente leitura). `tests/db/schema.sql:12-23` é uma réplica simplificada, sem `mvp_votes` nem `matches` de escrita. | A segurança real (RLS) não é revisável nem testável em PR; deriva entre produção e testes. Voto, janela e admin só são validados no e2e, com Supabase simulado. | Exportar o estado atual para `supabase/migrations/0000_baseline.sql` (`supabase db dump`); adotar Supabase CLI com migrações numeradas. Aplicar o baseline no `tests/db` e testar `mvp_votes` (janela, voto de não-elenco, voto duplicado, voto em outra partida). |
| S2 | P0 | `claim_roster` (`endurecimento.sql:25-43`) deixa qualquer conta logada assumir qualquer linha livre do elenco. O cadastro é aberto (`conta.js:173-196`) e a mensagem de erro cita "você já vinculou outro", mas a função não checa isso (depende de UNIQUE em `roster.user_id`; no schema de teste há `unique`, em produção não é verificável). | Impersonação: um estranho cadastrado "vira" um jogador e vota. A integridade do craque depende de o admin notar. | Exigir aprovação: coluna `claim_status`/convite por código ou lista de e-mails permitidos; checar `exists(select 1 from roster where user_id = auth.uid())` na função; confirmar UNIQUE em produção; ligar confirmação de e-mail e CAPTCHA/rate limit no Auth. |
| S3 | P1 | `conta.js:40` e `conta.js:129` fazem `roster?select=*`; `roster.user_id` (UUID do `auth.users`) é legível por anônimos se a policy de SELECT for pública (como no teste, `schema.sql:20`). | Vaza o identificador do usuário e o estado de vínculo de todo o elenco. | View `roster_public(id,name,position,status)` com `security_invoker`; policy própria para ver o próprio vínculo; trocar `select=*` por colunas explícitas. |
| S4 | P1 | CSP apenas por `<meta>` com `script-src 'unsafe-inline'` e `style-src 'unsafe-inline'` em todas as páginas (`index.html:5`, `partida.html:5`, `admin.html:5`, `admin-elenco.html:5`). Meta não aplica `frame-ancestors`. | `'unsafe-inline'` anula a defesa contra XSS; o token de admin está em `sessionStorage` (`admin-common.js:17`) e seria roubável. Admin e site podem ser embutidos em iframe (clickjacking). | Remover handlers inline (ver D1), depois `script-src 'self'` (sem inline) e hash/classe para estilos. Hospedar atrás de Cloudflare (ou similar) para enviar cabeçalhos reais (`frame-ancestors 'none'`, `X-Content-Type-Options`, `Referrer-Policy`). |
| S5 | P1 | Token JWT em `sessionStorage` sem `refresh_token` (`conta.js:21`, `admin-common.js:17`). O token expira em ~1 h. | Sessão cai no meio do uso; em `partida.js:325` o 401 vira "Erro ao votar. A votação pode já ter encerrado" (diagnóstico errado). Em `admin-jogos.js:186,309` o 401 também vira "Erro ao salvar". | Guardar `refresh_token`, renovar via `/auth/v1/token?grant_type=refresh_token` ou migrar para `@supabase/supabase-js` (ESM). Tratar 401 de forma central: reautenticar. |
| S6 | P2 | `partida.js:558,592,171,309`, `index.js` e outros interpolam `id` da URL direto no filtro (`matches?id=eq.${id}`). `partida.js:542-544` não valida. | O usuário só atinge a si mesmo, mas `?id=1&select=...` ou `1,2` altera a consulta (injeção de parâmetros PostgREST). | `const id = Number(params.get('id')); if(!Number.isInteger(id)) ...` e `encodeURIComponent` nas montagens. |
| S7 | P2 | `index.js:222,228,236`: `onclick="goToMarcar('${esc(m.date)}')"`. `esc` protege contexto HTML, não contexto de string JS dentro de atributo (`&#39;` vira `'` antes do JS). | Hoje `date` é tipo `date` e o risco é baixo; vira XSS se o campo mudar para texto. | Usar `data-date` + `addEventListener` (delegação), sem JS em atributo. |
| S8 | P2 | Escritas do admin sem validação de domínio no cliente (`admin-jogos.js:147-148,297-300`): números negativos, strings longas. Constraints do banco não estão no repositório. | Dados inválidos quebram ranking e auditoria. | `CHECK (gols >= 0 ...)`, `NOT NULL`, tamanho de texto, e `UNIQUE(match_id, roster_id)` em `lineup_entries`; validar também no formulário. |
| S9 | P3 | `supabase/endurecimento.sql` e `janela-votacao.sql` repetem `exists(select 1 from admins ...)` por policy (visto no teste). | Verbosidade e risco de divergência. | Função `public.is_admin()` `stable security definer` e policies enxutas. |

### Duplicação de código

| # | Sev | Achado | Impacto | Correção |
|---|---|---|---|---|
| D2 | P1 | Fluxo de login/cadastro/vínculo duplicado: `conta.js:152-213` (modal) e `partida.js:194-301` (formulários embutidos na votação). Mensagens e classes CSS diferentes (`modal-msg` x `vote-msg`). | Correção em um lado não chega ao outro; o formulário de `partida.js` não é `<form>` nem tem `autocomplete`. | Remover os formulários de `partida.js` e abrir `openAccountModal()` pelo botão da votação. |
| D3 | P1 | `esc` e `okJson` copiados em `conta.js:9-19` e `admin-common.js:4-14`. `supaGet` (`index.js:3`), `headers()` (`partida.js:1`), `playerHeaders()` (`conta.js:26`), `authHeaders()` (`admin-common.js:19`) fazem a mesma coisa. | Cinco jeitos de chamar a API; sem timeout, retry ou erro padronizado. | Camada única `api.js`: `request(path, {auth})`, erro tipado, `AbortController` com timeout. |
| D4 | P2 | Datas/constantes repetidas: `parseDate` (`index.js:129`), `fmtDate` (`partida.js:12`), `new Date(x+'T12:00:00')` (`partida.js:43`, `admin-jogos.js:76`); venue e "quarta" fixos (`index.js:121,359`, `partida.js:579`); `WHATSAPP_NUMBER` no JS. | Mudar local, dia ou horário exige caçar texto em vários arquivos. | `site-config` único (venue, hora, dia da semana, WhatsApp) e `datas.js` compartilhado. |
| D5 | P2 | Admin: leitura de campos repetida (`admin-jogos.js:172-179,292-302`), padrão `try/catch + innerHTML` copiado ~25 vezes. | Verboso e inconsistente (`alert` em exclusões: `admin-jogos.js:202,325`). | Helper `runAction(btn, fn, msgEl)` e `readForm(prefix)`. |

### Handlers inline x CSP

| # | Sev | Achado | Impacto | Correção |
|---|---|---|---|---|
| H1 | P1 | 38 usos de `onclick/onchange/onsubmit`: `index.js` (5), `partida.js` (8), `conta.js` (7), `admin-jogos.js` (9), `admin-elenco.js` (4), `admin.html` (3), `admin-elenco.html` (4), `index.html`/`partida.html` (2 cada). Exemplos: `partida.js:176` (`onclick` com várias instruções), `partida.html:25`, `admin.html:25`. | É a única razão de `script-src 'unsafe-inline'` (não há `<script>` inline; `check-static.js:39` só confere sintaxe). Bloqueia a CSP estrita (S4). | Delegação de eventos: `data-action="saveMatch" data-id="..."` e um `document.addEventListener('click', ...)` por página. Adicionar ao `check-static.js` uma regra que falha em `on\w+=` e `style=` inline. |
| H2 | P3 | `style="..."` inline em strings JS (`partida.js:99,109,118,180,185`, `conta.js:101`) e HTML. | Exige `style-src 'unsafe-inline'`. | Classes utilitárias no CSS. |

### Tratamento de erro e rede

| # | Sev | Achado | Impacto | Correção |
|---|---|---|---|---|
| E1 | P1 | `partida.js:635`: o `catch` único sobrescreve `summaryEl` com "não foi possível carregar". Qualquer falha tardia (ex.: `mvp_vote_counts` em `partida.js:69-70`, voto próprio em `171-172`) apaga a ficha que já estava na tela. | Um erro na votação derruba a página inteira. | Isolar `renderVoteArea` em `try/catch` próprio, com mensagem local e botão "tentar de novo". |
| E2 | P1 | PostgREST limita 1000 linhas por padrão. `lineup_entries?select=...` sem `limit`/paginação em `admin-jogos.js:28`, `admin-elenco.js:15`, `index.js:24` (fallback). | A partir de 1000 linhas de escalação a auditoria, a unificação e o fallback ficam silenciosamente incompletos. | Agregar no banco (RPC/view `auditoria_placar`, `nomes_fichas`); paginar com `Range`/`limit`. |
| E3 | P2 | `catch(e){}` mudo: `conta.js:132` (lista do elenco fica "Carregando..." para sempre, `conta.js:127-133`). `conta.js:41` não checa `rosterRes.ok` antes de `.json()`. | Falhas invisíveis; UI travada. | Padronizar erro (D3) e mostrar estado de erro com retry. |
| E4 | P2 | Sem timeout/retry/`AbortController` em nenhum `fetch`; `init()` mostra texto estático de erro sem botão (`index.js:391-393`). | Em rede ruim, "Carregando..." infinito. | Timeout de 8-10 s, 1 retry com backoff, botão "Tentar de novo". |
| E5 | P2 | Voto não atômico: SELECT e depois PATCH/POST (`partida.js:309-324`). | Corrida entre abas gera 409 ou duplicata, se não houver UNIQUE(`match_id`,`voter_user_id`) (não verificável, ver S1). | `POST ... Prefer: resolution=merge-duplicates` com `on_conflict=match_id,voter_user_id` (um round-trip) ou RPC `votar(match, entry)`. |
| E6 | P2 | Relógio do aparelho decide regras: `votingWindowOpen` (`partida.js:55-59`) usa fuso local; o SQL usa `America/Sao_Paulo` (`janela-votacao.sql`). `HORA_INICIO` e `todayMidnight` também (`index.js:123,133,159`). | Fora do fuso de Brasília a UI mostra votação aberta/fechada diferente do banco; "AO VIVO" aparece em hora errada. | Calcular em `America/Sao_Paulo` com `Intl.DateTimeFormat`; idealmente o banco devolve `voting_open` (coluna/RPC). |
| E7 | P3 | `location.reload()` após login, voto e vínculo (`conta.js:167,189,209`, `partida.js:254,276,297,327`). | Recarrega tudo e perde foco/scroll. | Atualizar o estado e re-renderizar a área afetada. |

### Desempenho

| # | Sev | Achado | Correção |
|---|---|---|---|
| P1 | P1 | Cascata de requisições em `partida.js`: partida + finalizadas em paralelo (`557-560`), depois escalação (`592`), depois `fetchPlayerSession` (2 chamadas, `66`) e de novo em `549`, depois contagem (`69`), depois voto próprio (`171`). São 6-8 round-trips em série e `fetchPlayerSession` roda duas vezes. | `Promise.all` de tudo que não depende de resposta anterior; uma única `session` memoizada; voto e contagem em uma RPC. |
| P2 | P2 | `matches?select=*` sem filtro (`index.js:39`) e `lineup_entries?select=*` (`partida.js:592`). Navegação anterior/próxima baixa todas as partidas finalizadas (`partida.js:559`). | Colunas explícitas; `limit`; `lt/gt` por data para vizinhos. |
| P3 | P2 | Sem cache de dados: cada visita refaz tudo; GitHub Pages serve estático com `max-age` de 10 min, mas os dados não são cacheados. | `stale-while-revalidate` simples em `localStorage` (mostra a última versão e atualiza). |
| P4 | P3 | JS sem minificação e sem `defer`; scripts ao fim do `body` (`index.html:184-186`). `rankTop5` é O(n²) (`index.js:56-68`) e inclui todos os empatados a 0 (pode listar o elenco inteiro). | `defer`; limitar o grupo de empate final. |

### Acessibilidade

Já bom (axe no CI, modal com foco preso e Esc, skip-link, `aria-live`, `prefers-reduced-motion`; ver `tests/e2e/a11y.spec.js`). Pendências:
- A11y-1 (P2): o modal de login não é `<form>` e os campos não têm `autocomplete` (`conta.js:97-125`); o Enter não envia. O login do admin já faz certo (`admin.html:25-29`). Corrigir com `<form>` + `autocomplete="username|current-password|new-password"`.
- A11y-2 (P2): `<label>` sem `for` nos formulários de `partida.js:196-199,214,227-230`; `month-toggle` sem `aria-expanded`/`aria-controls` (`index.js:247,335`), enquanto o admin tem (`admin-jogos.js:82`).
- A11y-3 (P3): `<label onclick>` simulando seleção (`partida.js:176`) deveria usar `:has(:checked)`/`:checked + span` em CSS; `confirm()`/`alert()` nativos no admin.
- A11y-4 (P3): cards "ticket" são `<a href="#marcar" onclick>` (`index.js:222-236`): leitores anunciam link para o formulário, não a data.

### Testes e CI

Já bom: esteira com 3 jobs (estático, e2e, SQL Postgres 16), `concurrency`, `permissions: contents: read`. Lacunas:
- T1 (P1): nada impede deploy com CI vermelho: não há dependência entre Pages e o workflow (no local, sem `.git`, não foi possível verificar proteção de branch). Exigir os 3 checks como obrigatórios no `main`.
- T2 (P1): `mvp_votes`, janela, `claim_roster` e policies de `matches`/`roster` não têm teste de banco (ver S1).
- T3 (P2): funções puras sem teste unitário (`rankTop5`, `computeTeamStats`, `votingWindowOpen`, `positionRank`). Com ESM dá para testar com `node --test`, sem navegador.
- T4 (P2): sem ESLint/Prettier; `check-static.js` só valida sintaxe, CSP presente e segredos. Acrescentar `no-undef`/`no-unused-vars` e a regra de handler inline (H1).
- T5 (P3): e2e sempre com Supabase simulado: nenhum contrato real. Um job noturno contra um projeto Supabase de staging detectaria mudança de schema.
- T6 (P3): `playwright.config.js:16` depende de `python3`; em Windows local falha. Usar `npx http-server` ou `node` embutido.

### SEO e compartilhamento

| # | Sev | Achado | Correção |
|---|---|---|---|
| SEO1 | P1 | `partida.html` não tem nenhuma tag `og:*` (só `description`, `partida.html:7`) e o título é fixo. Links `partida.html?id=N` compartilhados no WhatsApp saem sem prévia; o texto de compartilhamento (`partida.js:502`) divulga esse link. | Gerar páginas estáticas por partida (`/jogos/2026-11-25.html`) em Action noturna/pós-edição, com `og:title` ("Inter 3 x 1 X"), `og:image` e `og:url`. Alternativa: Cloudflare Worker que injeta as metas. |
| SEO2 | P2 | A home é renderizada só por JS: o crawler vê "Carregando dados..." (`index.js:382-385`). Sem `canonical`, `robots.txt`, `sitemap.xml`, JSON-LD (`SportsTeam`/`SportsEvent`), `twitter:card`, `og:locale`, dimensões da `og:image`. A imagem é JPG do escudo (`assets/logo.jpg`), 1:1. | Pré-renderizar o próximo jogo/resultados no HTML em build (script Node na Action); acrescentar o restante das metas e um `og:image` 1200x630. |

### Manutenibilidade de JS sem módulos

| # | Sev | Achado | Correção |
|---|---|---|---|
| M1 | P1 | Tudo em escopo global; a ordem de `<script>` é contrato implícito. Colisões latentes: `init` em `index.js:380` e `partida.js:542`; `headers` (`partida.js:1`); `today`, `MATCHES`, `SQUAD`; `let playerToken` de `conta.js:21` reatribuído em `partida.js:252`; estado em `window._mvpNames`/`window._shareData` (`partida.js:94,595`). | ESM (`<script type="module">`), um módulo por responsabilidade, estado em objeto exportado. |
| M2 | P2 | `partida.js` (640 linhas) mistura API, regras, votação, UI e canvas. `shareResultCard` tem ~200 linhas (`partida.js:334-530`). | Separar `share-card.js`, `votacao.js`, `ficha.js`. |
| M3 | P2 | Templates por concatenação de string com `esc()` manual: uma omissão vira XSS (o README já impõe a regra por convenção). | Helper `html\`...\`` com escape automático, ou `textContent`/`createElement` nos pontos dinâmicos. |
| M4 | P2 | `lineup_entries.player_name` (texto) continua sendo chave de fato quando `roster_id` é nulo (`fase3b-roster-id.sql:61-69`, `admin-elenco.js:19-31`). Votos apontam para `lineup_entries.id`, não para o jogador. | Tornar `roster_id` obrigatório depois da unificação; índice único `lower(btrim(name))` em `roster`; `mvp_votes` com `roster_id` do votado. |

## 3. Roadmap

### Fase 1 — rápidas (1-3 dias, sem mudar a arquitetura)
1. S6: `Number(id)` + `encodeURIComponent` em `partida.js`.
2. E1: isolar `renderVoteArea` em `try/catch`; `Promise.all` e `fetchPlayerSession` única (P1).
3. A11y-1/2: `<form>` e `autocomplete` no modal; `aria-expanded` nos meses.
4. SEO2: `robots.txt`, `sitemap.xml`, `canonical`, `twitter:card`, `og:*` completas; SEO1 mínimo: `og:*` genéricas em `partida.html`.
5. S3: trocar `select=*` por colunas explícitas em todo o código.
6. E6: fuso `America/Sao_Paulo` na janela de voto e no "AO VIVO".
7. T1/T4: checks obrigatórios no `main`; regra no `check-static.js` contra `on\w+=` novos (travar a regressão).
8. D4: constantes (local, hora, WhatsApp) em um só lugar (`js/config.js`).

### Fase 2 — médias (1-3 semanas)
1. S1: baseline SQL + migrações numeradas + testes de `mvp_votes`/`claim_roster`/policies no `tests/db`.
2. S2: fluxo de aprovação de vínculo; confirmação de e-mail, CAPTCHA e rate limit no Auth; confirmar UNIQUE de `roster.user_id`.
3. D2/D3: `api.js` único (timeout, retry, 401 central, refresh de token); remover os formulários duplicados.
4. H1: delegação de eventos e CSP sem `'unsafe-inline'` em scripts (depois estilos).
5. E2/E5: RPC `votar`, view/RPC de auditoria e de nomes; paginação.
6. P3: cache `stale-while-revalidate` em `localStorage`.
7. T3: testes unitários com `node --test` nas funções puras.

### Fase 3 — estruturais (1-2 meses)
1. M1/M2: migrar para ESM sem bundler obrigatório (`type="module"`, import maps ou Vite só se precisar de minificação); camada de dados única (`data/matches.js`, `data/votes.js`, `data/session.js`).
2. SEO1/SEO2: geração estática (Node + GitHub Action) de home e `/jogos/:data` com metas e JSON-LD; revalidar após o admin salvar (webhook do Supabase ou `repository_dispatch`).
3. PWA: `manifest.webmanifest`, service worker (cache do shell e última resposta dos dados), tela offline; "AO VIVO" via Supabase Realtime em vez de polling.
4. M4: modelo por `roster_id` (escalação e votos); `is_admin()`; cabeçalhos reais (CDN) com CSP estrita e `frame-ancestors`.
5. Staging do Supabase e e2e contra ele; ESLint e checagem de tipos via JSDoc/`tsc --checkJs`.

## 4. O que está bom e deve ser preservado

- Simplicidade operacional: HTML/CSS/JS puros, sem build, deploy por merge (`README.md`). Manter o custo de manutenção baixo mesmo ao adotar ESM.
- Modelo de segurança correto na base: só a chave publishable no cliente, RLS como fronteira (`js/config.js:1`), admins só pelo painel, `claim_roster` com `security definer` e `search_path` fixo, `endurecimento.sql` revogando TRUNCATE/escrita anônima, janela de voto aplicada no banco, não só na UI.
- Views com `security_invoker = true` e o ranking calculado no banco (`fase3-player-stats.sql`), com fallback no cliente já coberto por teste.
- Scripts SQL idempotentes, transacionais e com bloco "DESFAZER" e conferências (`fase3b-roster-id.sql`, `janela-votacao.sql`); `auditoria.sql` somente leitura.
- Migração gradual de nomes para `roster_id` sem destruir dados (`vincular_nome_ao_elenco`, `security invoker`).
- Escape de HTML consistente em quase todos os pontos (`esc()`), com teste e2e provando que texto do banco vira texto (`site.spec.js:7`).
- Fontes e imagens locais, sem terceiros; CSP já presente em todas as páginas; admin com `noindex`; `check-static.js` barrando segredos e Google Fonts.
- Acessibilidade levada a sério: axe no CI, modal com armadilha de foco, skip-link, regiões `aria-live`, `prefers-reduced-motion`, imagens WebP com largura/altura.
- Esteira de CI com três camadas (estático, e2e em navegador com Supabase simulado, SQL em Postgres real) e `concurrency` para cancelar execuções antigas.
- Tratamento de virada de dia e jogo "AO VIVO" sem recarregar, e atualização ao voltar para a aba (`index.js:411-433`).
- Arte de compartilhamento gerada no navegador com `navigator.share` e fallback de download (`partida.js:334-530`): ótimo para o canal real do time (WhatsApp).
