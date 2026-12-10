const { test, expect, mockSupabase, at, login, adminSession } = require('./fixtures');

const JOGO_1_ENCERRADA = '2026-11-19T13:00:00-03:00'; // depois das 12h do dia seguinte
const JOGO_1_ABERTA = '2026-11-19T10:00:00-03:00';    // antes das 12h do dia seguinte

test.describe('home', () => {
  test('mostra resultados e ranking, com texto do banco sempre como texto (sem HTML)', async ({ page }) => {
    await mockSupabase(page);
    await at(page, JOGO_1_ENCERRADA);
    await page.goto('/index.html');

    // o adversário "Time <b>X</b>" aparece literalmente, e nenhum <b> foi criado
    await expect(page.locator('#resultsList')).toContainText('Time <b>X</b>');
    await expect(page.locator('#resultsList b')).toHaveCount(0);
    await expect(page.locator('#scorersList')).toContainText('Beltrano');
  });

  test('ranking vem da view player_stats e não baixa todas as escalações', async ({ page }) => {
    await mockSupabase(page);
    const pedidos = [];
    page.on('request', (r) => pedidos.push(r.url()));
    await at(page, JOGO_1_ENCERRADA);
    await page.goto('/index.html');

    // 7 gols vêm da view (a escalação de teste só tem 2)
    await expect(page.locator('#scorersList')).toContainText('7');
    await expect(page.locator('#scorersList')).toContainText('Beltrano');
    expect(pedidos.some((u) => u.includes('/rest/v1/player_stats'))).toBe(true);
    expect(pedidos.some((u) => u.includes('/rest/v1/lineup_entries'))).toBe(false);
  });

  test('se a view não existir, o ranking cai para o cálculo pelas escalações', async ({ page }) => {
    await mockSupabase(page, { statsView: false });
    await at(page, JOGO_1_ENCERRADA);
    await page.goto('/index.html');

    await expect(page.locator('#scorersList')).toContainText('Beltrano');
    await expect(page.locator('#scorersList')).toContainText('2'); // 2 gols na escalação de teste
  });

  test('marcar jogo: monta a mensagem do WhatsApp com os dados preenchidos', async ({ page }) => {
    await mockSupabase(page);
    await page.addInitScript(() => { window.open = (u) => { window.__aberto = u; return null; }; });
    await at(page, JOGO_1_ENCERRADA);
    await page.goto('/index.html');

    // a data aberta (09/12) aparece como opção
    await expect(page.locator('#slotSelect option')).not.toHaveCount(0);
    await page.fill('#teamName', 'FC Sextou');
    await page.fill('#contactName', 'João');
    await page.fill('#kitColor', 'azul');

    await page.locator('#sendBtn').click();
    const aberto = await page.evaluate(() => window.__aberto);
    const url = new URL(aberto);
    expect(url.hostname).toBe('wa.me');
    const msg = url.searchParams.get('text');
    expect(msg).toContain('João');
    expect(msg).toContain('FC Sextou');
    expect(msg).toContain('azul');
    await expect(page.locator('#confirmMsg')).toBeVisible();
  });

  test('quando o Supabase falha, mostra mensagem em vez de quebrar', async ({ page }) => {
    await mockSupabase(page, { fail: true });
    await page.goto('/index.html');
    await expect(page.getByText('Não foi possível carregar os dados agora').first()).toBeVisible();
  });
});

test.describe('partida', () => {
  test('ficha técnica: placar, resultado, adversário e escalação', async ({ page }) => {
    await mockSupabase(page);
    await at(page, JOGO_1_ENCERRADA);
    await page.goto('/partida.html?id=1');

    await expect(page.locator('.score')).toHaveText('3 x 1');
    await expect(page.locator('#summaryArea')).toContainText('Vitória');
    await expect(page.locator('#summaryArea')).toContainText('Time <b>X</b>');
    await expect(page.locator('#summaryArea b')).toHaveCount(0);
    const escalacao = page.locator('#lineupArea');
    await expect(escalacao).toContainText('Fulano');
    await expect(escalacao).toContainText('Ciclano');
    await expect(escalacao).toContainText('Reserva');
    await expect(escalacao).toContainText('MVP');
    await expect(page.locator('.match-nav')).toContainText('Bar do Zé'); // próximo jogo
  });

  test('votação encerrada: mostra o craque eleito e o pódio', async ({ page }) => {
    await mockSupabase(page);
    await at(page, JOGO_1_ENCERRADA);
    await page.goto('/partida.html?id=1');

    await expect(page.locator('#voteArea')).toContainText(/votação encerrada/i);
    await expect(page.locator('#voteArea')).toContainText('Beltrano');
    await expect(page.locator('#voteArea')).toContainText('3 votos');
  });

  test('votação aberta, sem login: pede para entrar', async ({ page }) => {
    await mockSupabase(page);
    await at(page, JOGO_1_ABERTA);
    await page.goto('/partida.html?id=1');

    await expect(page.locator('#voteArea')).toContainText('faça login');
    await expect(page.locator('input[name="voteChoice"]')).toHaveCount(0);
  });

  test('votação aberta, jogador do elenco logado: consegue votar', async ({ page }) => {
    const { calls } = await mockSupabase(page, { loggedIn: true });
    await login(page);
    await at(page, JOGO_1_ABERTA);
    await page.goto('/partida.html?id=1');

    await expect(page.locator('#voteArea')).toContainText('Votando como');
    await page.locator('input[name="voteChoice"][value="13"]').check({ force: true });
    await page.getByRole('button', { name: 'Votar' }).click();

    await expect(page.locator('#voteMsg')).toContainText('Voto registrado');
    const voto = calls.find((c) => c.method === 'POST' && c.url.includes('/mvp_votes'));
    expect(voto, 'o voto deveria ter sido enviado').toBeTruthy();
    expect(voto.body).toEqual({ match_id: 1, voter_user_id: 'user-1', voted_for_lineup_entry_id: 13 });
  });

  test('votar sem escolher ninguém não envia nada', async ({ page }) => {
    const { calls } = await mockSupabase(page, { loggedIn: true });
    await login(page);
    await at(page, JOGO_1_ABERTA);
    await page.goto('/partida.html?id=1');

    await page.getByRole('button', { name: 'Votar' }).click();
    await expect(page.locator('#voteMsg')).toContainText('Escolha um jogador');
    expect(calls).toEqual([]);
  });

  test('conta logada, mas sem nome vinculado ao elenco: não libera o voto', async ({ page }) => {
    await mockSupabase(page, { loggedIn: true, linked: false });
    await login(page);
    await at(page, JOGO_1_ABERTA);
    await page.goto('/partida.html?id=1');

    await expect(page.locator('#voteArea')).toContainText('ainda não está vinculada');
    await expect(page.locator('input[name="voteChoice"]')).toHaveCount(0);
  });

  test('jogo que não existe: mostra aviso', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/partida.html?id=999');
    await expect(page.locator('#summaryArea')).toContainText('não foi encontrado');
  });

  test('quando o Supabase falha, mostra mensagem em vez de quebrar', async ({ page }) => {
    await mockSupabase(page, { fail: true });
    await page.goto('/partida.html?id=1');
    await expect(page.locator('#summaryArea')).toContainText('Não foi possível carregar a ficha técnica');
  });

  test('modal de login abre e fecha', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/partida.html?id=1');

    await page.locator('#accountLink').click();
    await expect(page.locator('#accountModal')).toHaveClass(/open/);
    await expect(page.locator('#accountModal')).toContainText('Use sua conta pra votar');
    await page.locator('#accountModal .modal-close').click();
    await expect(page.locator('#accountModal')).not.toHaveClass(/open/);
  });
});

test.describe('admin', () => {
  for (const pagina of ['admin.html', 'admin-elenco.html']) {
    test(`${pagina}: sem login mostra só a tela de entrada e não vaza dados`, async ({ page }) => {
      await mockSupabase(page);
      await page.goto('/' + pagina);

      await expect(page.locator('#loginScreen')).toBeVisible();
      await expect(page.locator('#mainScreen')).toBeHidden();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    });
  }

  test('home não tem mais link público para o admin', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/index.html');
    await expect(page.locator('a[href*="admin"]')).toHaveCount(0);
  });

  test('login com senha errada mostra erro e não libera o painel', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/admin.html');
    await page.fill('#loginEmail', 'admin@time.com');
    await page.fill('#loginPass', 'errada');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.locator('#loginError')).toContainText('E-mail ou senha incorretos');
    await expect(page.locator('#mainScreen')).toBeHidden();
  });

  test('conta válida, mas que não é admin, é barrada', async ({ page }) => {
    await mockSupabase(page, { admin: false });
    await page.goto('/admin.html');
    await page.fill('#loginEmail', 'jogador@time.com');
    await page.fill('#loginPass', 'senha-certa');
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page.locator('#loginError')).toContainText('não tem permissão de admin');
    await expect(page.locator('#mainScreen')).toBeHidden();
  });

  test('admin entra, vê os jogos (texto do banco escapado) e a auditoria de placar', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.goto('/admin.html');
    await page.fill('#loginEmail', 'admin@time.com');
    await page.fill('#loginPass', 'senha-certa');
    await page.getByRole('button', { name: 'Entrar' }).click();

    await expect(page.locator('#mainScreen')).toBeVisible();
    await expect(page.locator('#matchesList')).toContainText('Time <b>X</b>');
    await expect(page.locator('#matchesList b')).toHaveCount(0);
    await expect(page.locator('#auditBanner')).toContainText('diferentes do placar');
  });

  test('admin edita um jogo: envia PATCH só com os campos esperados', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin.html');

    await page.locator('.match-header', { hasText: '18/11' }).click();
    await page.fill('#opp-1', 'Novo Adversário');
    await page.fill('#home-1', '5');
    await page.getByRole('button', { name: 'Salvar jogo' }).first().click();

    await expect(page.locator('#matchMsg-1')).toContainText('Salvo!');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/matches?id=eq.1'));
    expect(patch, 'a edição deveria ter sido enviada').toBeTruthy();
    expect(patch.body).toMatchObject({ opponent: 'Novo Adversário', home_score: 5, away_score: 1 });
  });

  test('admin-elenco: lista o elenco com nomes escapados', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin-elenco.html');

    await expect(page.locator('#mainScreen')).toBeVisible();
    await expect(page.locator('#pname-2')).toHaveValue('Beltrano Silva');
    await expect(page.locator('#pname-1')).toHaveValue('Fulano <i>teste</i>');
    await expect(page.locator('#rosterList i')).toHaveCount(0);
  });

  test('sessão de admin vencida (401): volta para a tela de entrada', async ({ page }) => {
    await mockSupabase(page, { fail: true });
    await adminSession(page);
    await page.goto('/admin.html');
    await expect(page.locator('#mainScreen')).toBeHidden();
    await expect(page.locator('#loginScreen')).toBeVisible();
  });

  test('escalação: nome do elenco (mesmo com maiúsculas/espaços diferentes) grava o roster_id', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin.html');
    await page.locator('.match-header', { hasText: '18/11' }).click();

    await page.locator('#picker-1 > summary').click();
    await page.fill('#newlname-1', '  beltrano SILVA ');
    await page.getByRole('button', { name: /Adicionar à ficha/ }).click();
    await page.getByRole('button', { name: 'Salvar ficha' }).click();

    await expect.poll(() => calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'))).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'));
    expect(post.body[0]).toMatchObject({ match_id: 1, player_name: 'Beltrano Silva', roster_id: 2 });
  });

  test('escalação: jogador avulso (fora do elenco) fica sem roster_id e mantém o nome digitado', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin.html');
    await page.locator('.match-header', { hasText: '18/11' }).click();

    await page.locator('#picker-1 > summary').click();
    await page.fill('#newlname-1', 'Jogador Avulso');
    await page.getByRole('button', { name: /Adicionar à ficha/ }).click();
    await page.getByRole('button', { name: 'Salvar ficha' }).click();

    await expect.poll(() => calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'))).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'));
    expect(post.body[0]).toMatchObject({ player_name: 'Jogador Avulso', roster_id: null });
  });

  test('escalação: salvar uma linha existente atualiza o roster_id', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin.html');
    await page.locator('.match-header', { hasText: '18/11' }).click();

    await page.locator('#lineup-11 > summary').click();
    await page.fill('#lname-11', 'fulano <i>teste</i>');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();

    await expect.poll(() => calls.find((c) => c.method === 'PATCH' && c.url.includes('/lineup_entries?id=eq.11'))).toBeTruthy();
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/lineup_entries?id=eq.11'));
    expect(patch.body).toMatchObject({ player_name: 'Fulano <i>teste</i>', roster_id: 1 });
  });

  test('admin-elenco: unificar nome chama a função segura do banco (sem reescrever fichas)', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin-elenco.html');

    await expect(page.locator('#namesList')).toContainText('Ciclano');
    await page.locator('#mergeTo-1').selectOption({ label: 'Beltrano Silva' }); // 1 = Ciclano (ordem alfabética)
    await page.locator('#name-1').getByRole('button', { name: 'Unificar' }).click();
    await page.locator('#dlgOk').click();

    await expect.poll(() => calls.find((c) => c.url.includes('/rpc/vincular_nome_ao_elenco'))).toBeTruthy();
    const rpc = calls.find((c) => c.url.includes('/rpc/vincular_nome_ao_elenco'));
    expect(rpc.body).toEqual({ p_nome: 'Ciclano', p_roster_id: 2 });
    // nada de PATCH direto reescrevendo o nome nas escalações
    expect(calls.some((c) => c.method === 'PATCH' && c.url.includes('/lineup_entries'))).toBe(false);
  });
});
