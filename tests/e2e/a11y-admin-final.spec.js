// Passada final de acessibilidade do admin: 375 px, pop-ups, teclado, rolagem lateral e alvos de toque.
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, mockSupabase, adminSession, at } = require('./fixtures');

const ENCERRADA = '2026-11-19T13:00:00-03:00';
const axe = async (page) => {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(r.violations.map((v) => `${v.id} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
};
const semRolagemLateral = async (page) => {
  const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(sobra, 'conteúdo passa da largura da tela').toBeLessThanOrEqual(0);
};
const entrar = async (page, url) => {
  await mockSupabase(page, { admin: true });
  await adminSession(page);
  await at(page, ENCERRADA);
  await page.goto(url);
};

test.describe('admin em 375 px', () => {
  test.use({ viewport: { width: 375, height: 800 } });

  for (const url of ['/admin.html', '/admin-elenco.html', '/admin-qualidade.html']) {
    test(`${url}: sem problemas do axe (WCAG 2.2 AA) e sem rolagem lateral`, async ({ page }) => {
      await entrar(page, url);
      await expect(page.locator('main')).toBeVisible();
      await page.waitForLoadState('networkidle');
      await axe(page);
      await semRolagemLateral(page);
    });
  }

  test('ficha: seletor de jogador e pop-up de estatísticas passam no axe e fecham com Esc', async ({ page }) => {
    await entrar(page, '/admin.html');
    await page.locator('.match-header', { hasText: '18/11' }).click();
    await expect(page.locator('#campoWrap-1 .campo')).toBeVisible();
    await semRolagemLateral(page);

    await page.locator('#campoWrap-1 [data-act="pick-slot"]').first().click();
    await expect(page.locator('#pickDlg')).toBeVisible();
    await axe(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#pickDlg')).toBeHidden();

    await page.locator('#campoWrap-1 .slot:not(.vazio)').first().click();
    await expect(page.locator('#statDlg')).toBeVisible();
    await axe(page);
    await page.keyboard.press('Escape');
    await expect(page.locator('#statDlg')).toBeHidden();
  });

  test('alvos de toque: botões e campos do admin têm pelo menos 24 px (WCAG 2.2)', async ({ page }) => {
    await entrar(page, '/admin.html');
    await expect(page.locator('#matchesList .match-card').first()).toBeVisible();
    const pequenos = await page.evaluate(() => [...document.querySelectorAll('button, [role=button], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), summary')]
      .filter((e) => e.offsetParent !== null)
      .map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.width < 24 || r.height < 24))
      .map(({ e }) => (e.id ? '#' + e.id : e.tagName.toLowerCase() + '.' + e.className)));
    expect(pequenos).toEqual([]);
  });
});

test.describe('admin: teclado', () => {
  test('filtros da lista funcionam com Tab e Enter e informam o estado (aria-pressed)', async ({ page }) => {
    await entrar(page, '/admin.html');
    await expect(page.locator('#filtros .chip').first()).toBeVisible();
    const chip = page.getByRole('button', { name: /^Sem placar/ });
    await chip.focus();
    await page.keyboard.press('Enter');
    await expect(chip).toHaveAttribute('aria-pressed', 'true');
    await expect(chip).toBeFocused(); // o foco não se perde ao filtrar
  });

  test('foco visível: botões e campos mostram contorno ao receber foco pelo teclado', async ({ page }) => {
    await entrar(page, '/admin.html');
    await expect(page.locator('#filtros .chip').first()).toBeVisible();
    for (const sel of ['#filtros .chip', '#busca', '.match-header']) {
      await page.locator(sel).first().focus();
      const c = await page.locator(sel).first().evaluate((e) => { const s = getComputedStyle(e); return { w: parseFloat(s.outlineWidth), st: s.outlineStyle, sh: s.boxShadow }; });
      expect(c.st !== 'none' && c.w >= 2 || c.sh !== 'none', `sem indicador de foco em ${sel}`).toBe(true);
    }
  });

  test('elenco: linha abre e fecha com Enter e Espaço', async ({ page }) => {
    await entrar(page, '/admin-elenco.html');
    const sum = page.locator('#rosterList .jog summary').first();
    await expect(sum).toBeVisible();
    await sum.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#rosterList .jog').first()).toHaveAttribute('open', '');
    await page.keyboard.press('Space');
    await expect(page.locator('#rosterList .jog').first()).not.toHaveAttribute('open', '');
  });
});
