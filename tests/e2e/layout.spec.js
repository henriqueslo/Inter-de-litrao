// Layout responsivo: no computador aproveita a largura; no celular continua em uma coluna.
const { test, expect, mockSupabase, at } = require('./fixtures');

const ENCERRADA = '2026-11-19T13:00:00-03:00';
const box = async (page, sel) => (await page.locator(sel).first().boundingBox());

test.describe('computador (1100px)', () => {
  test.use({ viewport: { width: 1100, height: 900 } });

  test('home: "Marcar jogo" à esquerda, agenda e resultados à direita, números em faixa única', async ({ page }) => {
    await mockSupabase(page);
    await at(page, ENCERRADA);
    await page.goto('/index.html');
    await expect(page.locator('#resultsList')).toContainText('Time <b>X</b>');

    const marcar = await box(page, '#marcar');
    const agenda = await box(page, '#agenda');
    const resultados = await box(page, '#resultados');
    expect(agenda.x).toBeGreaterThan(marcar.x + marcar.width - 1);        // agenda fica à direita
    expect(resultados.x).toBeGreaterThan(marcar.x + marcar.width - 1);    // resultados também
    expect(resultados.y).toBeGreaterThan(agenda.y);                        // resultados abaixo da agenda
    // sem vão: resultados começa logo depois da agenda (menos de 120px de folga)
    expect(resultados.y - (agenda.y + agenda.height)).toBeLessThan(120);

    // números do time: 4 cartões por linha
    const cards = page.locator('#statsGrid .stat-card');
    expect(await cards.count()).toBeGreaterThanOrEqual(4);
    const ys = await cards.evaluateAll((els) => els.slice(0, 4).map((e) => Math.round(e.getBoundingClientRect().y)));
    expect(new Set(ys).size).toBe(1);

    // artilheiros e garçons lado a lado
    const art = await box(page, '#scorersList');
    const ass = await box(page, '#assistsList');
    expect(ass.x).toBeGreaterThan(art.x + art.width - 1);
  });

  test('partida: ficha e votação à esquerda, escalação à direita', async ({ page }) => {
    await mockSupabase(page);
    await at(page, ENCERRADA);
    await page.goto('/partida.html?id=1');
    await expect(page.locator('#lineupArea')).toContainText('Fulano');

    const ficha = await box(page, '#summaryArea');
    const voto = await box(page, '#voteArea');
    const escalacao = await box(page, '#lineupArea');
    expect(escalacao.x).toBeGreaterThan(ficha.x + ficha.width - 1);
    expect(voto.y).toBeGreaterThan(ficha.y);
    expect(voto.x).toBeCloseTo(ficha.x, 0);
    // nada estoura a largura da página
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});

test.describe('celular (390px)', () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test('home: tudo em uma coluna, sem rolagem horizontal', async ({ page }) => {
    await mockSupabase(page);
    await at(page, ENCERRADA);
    await page.goto('/index.html');
    await expect(page.locator('#resultsList')).toContainText('Time <b>X</b>');

    const marcar = await box(page, '#marcar');
    const agenda = await box(page, '#agenda');
    expect(agenda.y).toBeGreaterThan(marcar.y + marcar.height - 1); // agenda abaixo, não ao lado
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test('partida: escalação abaixo da ficha, sem rolagem horizontal', async ({ page }) => {
    await mockSupabase(page);
    await at(page, ENCERRADA);
    await page.goto('/partida.html?id=1');
    await expect(page.locator('#lineupArea')).toContainText('Fulano');

    const ficha = await box(page, '#summaryArea');
    const escalacao = await box(page, '#lineupArea');
    expect(escalacao.y).toBeGreaterThan(ficha.y + ficha.height - 1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
});
