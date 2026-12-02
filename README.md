# Inter de Litrão

Site do time Inter de Litrão: agenda, resultados, ficha técnica das partidas, ranking
e votação do craque da partida. Publicado no GitHub Pages em
<https://www.interdelitrao.com.br>.

## Como funciona

Site estático (HTML, CSS e JavaScript puros, sem build). O banco de dados e o login ficam no
[Supabase](https://supabase.com); as páginas conversam com ele direto do navegador.

| Arquivo | Para que serve |
|---|---|
| `index.html` | Página principal (próximo jogo, agenda, resultados, ranking) |
| `partida.html` | Ficha da partida e votação do craque |
| `conta.js` | Login e cadastro do jogador (compartilhado) |
| `admin.html` | Admin: jogos e escalações (acesse digitando o endereço, não há link público) |
| `admin-elenco.html` | Admin: elenco e unificação de nomes |
| `supabase/` | Scripts SQL do banco (veja abaixo) |

## Design

- `css/tokens.css` concentra cores, espaçamentos, raios e movimento (tema claro, com tema escuro automático). Use sempre esses nomes (`--ink`, `--surface`, `--gold`...) e nunca cores soltas.
- `css/site.css` tem os componentes compartilhados (cabeçalho, botões, modal, campos); `index.css` e `partida.css` só o que é de cada página. O admin mantém o visual próprio.
- A análise de arquitetura e o roteiro de melhorias estão em `docs/ANALISE-ARQUITETURA.md`.

## Fontes e imagens

- As fontes (Anton, Work Sans, Space Mono) são hospedadas aqui em `assets/fonts/` (licença OFL em `assets/fonts/LICENSES.txt`) e carregadas por `css/fonts.css`. **Não use Google Fonts** nem outro serviço externo: a política de segurança (CSP) bloqueia e a esteira falha.
- Imagens da página são WebP já no tamanho de uso (`assets/*.webp`). `assets/logo.jpg` fica só para a pré-visualização ao compartilhar o link (og:image) e para a arte de compartilhamento do resultado.

## Segurança

- A chave `sb_publishable_...` nas páginas é pública por desenho. **A proteção real está no RLS do Supabase.**
- Nunca coloque no repositório a chave `service_role` nem senhas.
- Admins são cadastrados direto no painel do Supabase (tabela `admins`); o site não cria admins.
- Todo texto vindo do banco deve passar por `esc()` antes de entrar em HTML.

## Scripts SQL (`supabase/`)

Rodar no SQL Editor do Supabase.

- `auditoria.sql`: consultas de leitura para conferir RLS, permissões e funções.
- `endurecimento.sql`: remove permissões não usadas e exige login em `claim_roster`.
- `janela-votacao.sql`: votação fecha às 12h (Brasília) do dia seguinte ao jogo.
- `fase3-player-stats.sql`: view `player_stats` (ranking calculado no banco).
- `fase3b-roster-id.sql`: liga as escalações ao elenco por id (`roster_id`) e cria a função de vínculo. **Rode antes de publicar o código que a usa.**

## Como alterar o site

Edite os arquivos, abra um Pull Request e faça o merge no `main`. O GitHub Pages publica sozinho.
Antes de aprovar, abra as 4 páginas e teste: login, voto e edição no admin.

## Testes

```bash
npm install
npx playwright install chromium
npm test                 # verificações estáticas + testes de navegador (Supabase simulado)
PGHOST=localhost PGUSER=postgres tests/db/run.sh   # testes do SQL, precisa de um Postgres local
```

A esteira (`.github/workflows/ci.yml`) roda tudo isso a cada Pull Request.
