// Acessibilidade das páginas públicas: auditoria automática (axe) + uso só com teclado.
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, mockSupabase, at, login, adminSession } = require('./fixtures');

const ENCERRADA = '2026-11-19T13:00:00-03:00';
const ABERTA = '2026-11-19T10:00:00-03:00';

async function semProblemasDeAcessibilidade(page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const resumo = r.violations.map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
  expect(resumo, 'violações de acessibilidade (axe)').toEqual([]);
}

test.describe('auditoria automática (axe)', () => {
  test('home', async ({ page }) => {
    await mockSupabase(page);
    await at(page, ENCERRADA);
    await page.goto('/index.html');
    await expect(page.locator('#scorersList')).toContainText('Beltrano');
    await semProblemasDeAcessibilidade(page);
  });

  test('partida com votação encerrada', async ({ page }) => {
    await mockSupabase(page);
    await at(page, ENCERRADA);
    await page.goto('/partida.html?id=1');
    await expect(page.locator('#lineupArea')).toContainText('Fulano');
    await semProblemasDeAcessibilidade(page);
  });

  test('partida com votação aberta e jogador logado', async ({ page }) => {
    await mockSupabase(page, { loggedIn: true });
    await login(page);
    await at(page, ABERTA);
    await page.goto('/partida.html?id=1');
    await expect(page.locator('input[name="voteChoice"]').first()).toBeAttached();
    await semProblemasDeAcessibilidade(page);
  });

  for (const pagina of ['/index.html', '/partida.html?id=1']) {
    test(`${pagina} com o modal de login aberto`, async ({ page }) => {
      await mockSupabase(page);
      await page.goto(pagina);
      await page.locator('#accountLink').click();
      await expect(page.getByRole('dialog')).toBeVisible();
      await semProblemasDeAcessibilidade(page);
    });
  }
});

test.describe('uso só com teclado', () => {
  test('modal: abre com Enter, foco vai para dentro, Tab não escapa, Esc fecha e devolve o foco', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/partida.html?id=1');

    await page.locator('#accountLink').focus();
    await page.keyboard.press('Enter');

    const dialogo = page.getByRole('dialog', { name: 'Entrar' });
    await expect(dialogo).toBeVisible();
    await expect(dialogo).toHaveAttribute('aria-modal', 'true');
    await expect(page.locator('#modalLoginEmail')).toBeFocused();

    // Tab várias vezes: o foco nunca sai do modal
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement.closest('#accountModal'))).toBe(true);
    }
    // Shift+Tab também fica dentro
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await page.evaluate(() => !!document.activeElement.closest('#accountModal'))).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(dialogo).toBeHidden();
    await expect(page.locator('#accountLink')).toBeFocused();
  });

  test('modal: "Cadastre-se" é um botão e leva o foco ao primeiro campo', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/index.html');
    await page.locator('#accountLink').click();

    await page.getByRole('button', { name: /Cadastre-se/ }).click();
    await expect(page.getByRole('dialog', { name: 'Criar conta' })).toBeVisible();
    await expect(page.locator('#modalSignupEmail')).toBeFocused();
    // os campos têm rótulo associado
    await expect(page.getByLabel('Seu e-mail')).toBeVisible();
    await expect(page.getByLabel('Crie uma senha')).toBeVisible();
  });

  for (const pagina of ['/index.html', '/partida.html?id=1']) {
    test(`${pagina}: botão de fechar do modal tem nome acessível`, async ({ page }) => {
      await mockSupabase(page);
      await page.goto(pagina);
      await page.locator('#accountLink').click();
      await page.getByRole('button', { name: 'Fechar', exact: true }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
    });
  }

  for (const pagina of ['/index.html', '/partida.html?id=1']) {
  test(`${pagina}: "Pular para o conteúdo" é o primeiro item do Tab e leva o foco ao conteúdo`, async ({ page }) => {
    await mockSupabase(page);
    await page.goto(pagina);
    await page.keyboard.press('Tab');
    const pular = page.getByRole('link', { name: 'Pular para o conteúdo' });
    await expect(pular).toBeFocused();
    await expect(pular).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.locator('#conteudo')).toBeFocused();
  });
  }

  test('votação: opções agrupadas e escolhidas pelo teclado', async ({ page }) => {
    const { calls } = await mockSupabase(page, { loggedIn: true });
    await login(page);
    await at(page, ABERTA);
    await page.goto('/partida.html?id=1');

    await expect(page.getByRole('radiogroup', { name: 'Escolha o craque da partida' })).toBeVisible();
    await page.locator('input[name="voteChoice"]').first().focus();
    await page.keyboard.press('ArrowDown'); // setas mudam a opção dentro do grupo
    await page.getByRole('button', { name: 'Votar' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#voteMsg')).toContainText('Voto registrado');
    expect(calls.some((c) => c.method === 'POST' && c.url.includes('/mvp_votes'))).toBe(true);
  });

  test('mensagens de status são anunciadas (aria-live)', async ({ page }) => {
    await mockSupabase(page, { loggedIn: true });
    await login(page);
    await at(page, ABERTA);
    await page.goto('/partida.html?id=1');
    await expect(page.locator('#voteMsg')).toHaveAttribute('aria-live', 'polite');
  });

  test('mensagens do modal de login são anunciadas (aria-live)', async ({ page }) => {
    await mockSupabase(page);
    await page.goto('/index.html');
    await page.locator('#accountLink').click();
    await expect(page.locator('#modalMsg')).toHaveAttribute('aria-live', 'polite');
  });

  test('quem pede menos movimento no sistema não vê transições nem animações', async ({ page }) => {
    await mockSupabase(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/index.html');
    const duracao = await page.evaluate(() => getComputedStyle(document.querySelector('.btn')).transitionDuration);
    expect(parseFloat(duracao)).toBeLessThan(0.001);
  });
});

test.describe('admin: auditoria automática (axe)', () => {
  test('tela de entrada (admin e admin-elenco)', async ({ page }) => {
    await mockSupabase(page);
    for (const pagina of ['/admin.html', '/admin-elenco.html']) {
      await page.goto(pagina);
      await expect(page.locator('#loginScreen')).toBeVisible();
      await semProblemasDeAcessibilidade(page);
    }
  });

  test('admin: lista de jogos e painel de edição com a ficha aberta', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await adminSession(page);
    await at(page, ENCERRADA);
    await page.goto('/admin.html');
    await expect(page.locator('#matchesList')).toContainText('Time <b>X</b>');
    await semProblemasDeAcessibilidade(page);

    await page.locator('.match-header', { hasText: '18/11' }).click();
    await expect(page.locator('#lineup-11')).toBeVisible();
    await semProblemasDeAcessibilidade(page);
  });

  test('admin-elenco: elenco e nomes das fichas', async ({ page }) => {
    await mockSupabase(page, { admin: true, pendingClaims: [{ id: 5, email: 'novato@teste.com', created_at: '2026-12-09T10:00:00Z', roster_id: 2, roster: { name: 'Beltrano Silva' } }] });
    await adminSession(page);
    await page.goto('/admin-elenco.html');
    await expect(page.locator('#claimsList')).toContainText('novato@teste.com');
    await expect(page.locator('#namesList')).toContainText('Ciclano');
    await semProblemasDeAcessibilidade(page);
  });
});

test.describe('admin: uso só com teclado', () => {
  test('login: Enter no campo de senha entra', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.goto('/admin.html');
    await page.getByLabel('E-mail').fill('admin@time.com');
    await page.getByLabel('Senha').fill('senha-certa');
    await page.keyboard.press('Enter');
    await expect(page.locator('#mainScreen')).toBeVisible();
  });

  test('cartão de jogo abre e fecha com Enter e Espaço, e informa o estado (aria-expanded)', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin.html');

    const cabecalho = page.getByRole('button', { name: /18\/11/ });
    await expect(cabecalho).toHaveAttribute('aria-expanded', 'false');
    await cabecalho.focus();
    await page.keyboard.press('Enter');
    await expect(cabecalho).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#opp-1')).toBeVisible();
    await page.keyboard.press('Space');
    await expect(cabecalho).toHaveAttribute('aria-expanded', 'false');
  });

  test('campos do admin têm rótulo (acha pelo nome visível)', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin.html');
    await expect(page.getByLabel('Data', { exact: true })).toBeVisible();
    await expect(page.getByLabel('Gols Inter')).toBeVisible();
    await expect(page.getByLabel('Data disponível pra marcar')).toBeVisible();

    await page.locator('.match-header', { hasText: '18/11' }).click();
    await page.locator('#lineup-11 > summary').click();
    await expect(page.getByLabel('Nome do jogador').first()).toBeVisible();
    await expect(page.getByLabel('Número da camisa').first()).toBeVisible();
  });

  test('admin-elenco: busca e unificação têm nome acessível', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin-elenco.html');
    await expect(page.getByLabel('Buscar jogador')).toBeVisible();
    await expect(page.getByLabel('Nome', { exact: true })).toBeVisible();
    await expect(page.getByLabel(/Unificar Ciclano com o jogador/)).toBeVisible();
  });
});
