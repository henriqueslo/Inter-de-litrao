// Lista de jogos do admin: painel "Hoje", filtros, busca, meses, selos e tipo do jogo.
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, mockSupabase, adminSession, at, LINEUP } = require('./fixtures');

const AGORA = '2026-12-10T10:00:00-03:00';
const JOGOS = [
  { id: 5, date: '2026-12-20', opponent: 'Capra FC', home_score: null, away_score: null, is_open: false, is_folga: false, note: '' },
  { id: 3, date: '2026-12-09', opponent: null, home_score: null, away_score: null, is_open: true, is_folga: false, note: 'Quarta livre' },
  { id: 2, date: '2026-11-25', opponent: 'Bar do Zé', home_score: null, away_score: null, is_open: false, is_folga: false, note: '' },
  { id: 1, date: '2026-11-18', opponent: 'Time X', home_score: 3, away_score: 1, is_open: false, is_folga: false, note: '' },
  { id: 4, date: '2026-11-10', opponent: 'Zagueiros FC', home_score: 5, away_score: 0, is_open: false, is_folga: false, note: '' },
];
// jogo 1 bate (3 gols); jogo 4 tem placar 5 e só 1 gol na ficha; jogos 2, 3 e 5 não têm ficha
const FICHAS = LINEUP.concat([{ id: 41, match_id: 4, player_name: 'Fulano', position: 'ATA', shirt_number: 9, gols: 1, assistencias: 0, mvp: false }]);

const abrir = async (page, { pedidos = [] } = {}) => {
  const api = await mockSupabase(page, { admin: true, pendingClaims: pedidos });
  await page.route('**/rest/v1/matches?select=*&order=date.desc', (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(JOGOS) }) : route.fallback());
  await page.route('**/rest/v1/lineup_entries?select=*&order=id.asc', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(FICHAS) }));
  await at(page, AGORA);
  await adminSession(page);
  await page.goto('/admin.html');
  await expect(page.locator('#matchesList .match-card')).toHaveCount(5);
  return api;
};
const visiveis = (page) => page.locator('#matchesList .match-card:visible');

test.describe('admin: lista de jogos', () => {
  test('painel "Hoje" resume o que precisa de atenção e mostra o próximo jogo', async ({ page }) => {
    await abrir(page, { pedidos: [{ id: 5, email: 'a@teste.com', created_at: '2026-12-09T10:00:00Z', roster_id: 2, roster: { name: 'Beltrano Silva' } }] });
    const hoje = page.locator('#hojePainel');
    await expect(hoje).toContainText('Próximo jogo: 20/12 · Capra FC');
    await expect(hoje).toContainText('1 pedido de vínculo esperando você'.replace('1 ', '1'));
    await expect(hoje.locator('.hoje-item.pede', { hasText: 'sem placar' })).toContainText('1');
    await expect(hoje.locator('.hoje-item.pede', { hasText: 'sem ficha técnica' })).toContainText('1'); // só o jogo 2 (o 3 é data livre; o 4 tem ficha)
    await expect(hoje.locator('.hoje-item.pede', { hasText: 'não bate' })).toContainText('1');
  });

  test('tocar num item do painel filtra a lista', async ({ page }) => {
    await abrir(page);
    await page.locator('.hoje-item', { hasText: 'sem placar' }).click();
    await expect(visiveis(page)).toHaveCount(1);
    await expect(visiveis(page)).toContainText('Bar do Zé');
    await expect(page.locator('.chip[aria-pressed="true"]')).toContainText('Sem placar');
  });

  test('filtros: próximos, sem ficha e placar não bate; "Todos" volta', async ({ page }) => {
    await abrir(page);
    await page.getByRole('button', { name: /^Próximos/ }).click();
    await expect(visiveis(page)).toHaveCount(1);
    await expect(visiveis(page)).toContainText('Capra FC');
    await page.getByRole('button', { name: /^Sem ficha/ }).click();
    await expect(visiveis(page)).toHaveCount(1);
    await expect(visiveis(page)).toContainText('Bar do Zé');
    await page.getByRole('button', { name: /^Placar não bate/ }).click();
    await expect(visiveis(page)).toHaveCount(1);
    await expect(visiveis(page)).toContainText('Zagueiros FC');
    await page.getByRole('button', { name: /^Todos/ }).click();
    await expect(visiveis(page)).toHaveCount(5);
  });

  test('busca por adversário, observação e data; sem resultado mostra aviso', async ({ page }) => {
    await abrir(page);
    await page.fill('#busca', 'capra');
    await expect(visiveis(page)).toHaveCount(1);
    await page.fill('#busca', 'quarta livre');
    await expect(visiveis(page)).toContainText('Data disponível');
    await page.fill('#busca', '18/11');
    await expect(visiveis(page)).toContainText('Time X');
    await page.fill('#busca', 'xyzxyz');
    await expect(visiveis(page)).toHaveCount(0);
    await expect(page.locator('#listaVazia')).toBeVisible();
  });

  test('jogos agrupados por mês, do mais novo para o mais antigo', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('.mes-head')).toHaveText(['dezembro de 2026', 'novembro de 2026']);
    await page.getByRole('button', { name: /^Próximos/ }).click();
    await expect(page.locator('.mes-head:visible')).toHaveText(['dezembro de 2026']);
  });

  test('cartão mostra resultado (V/E/D) e selos do que falta', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#mh-1 .res-v')).toContainText('Vitória');
    await expect(page.locator('#mh-4 .res-v')).toBeVisible();
    await expect(page.locator('#mh-2')).toContainText('sem placar');
    await expect(page.locator('#mh-2')).toContainText('sem ficha');
    await expect(page.locator('#mh-4')).toContainText('placar não bate');
    await expect(page.locator('#mh-5')).toContainText('Próximo jogo');
  });

  test('tipo do jogo: um seletor só (marcado, data livre ou folga) grava os mesmos campos', async ({ page }) => {
    const { calls } = await abrir(page);
    await page.locator('#mh-3').click();
    await expect(page.locator('#tipo-3')).toHaveValue('livre');
    await page.selectOption('#tipo-3', 'folga');
    await page.getByRole('button', { name: 'Salvar jogo' }).first().click();
    await expect(page.locator('#matchMsg-3')).toContainText('Salvo!');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/matches?id=eq.3'));
    expect(patch.body).toMatchObject({ is_open: false, is_folga: true });
    await expect(page.locator('#mh-3')).toContainText('Folga'); // cabeçalho atualiza sem recarregar a lista
  });

  test('adicionar jogo usa o seletor de tipo e entra na lista sem recarregar', async ({ page }) => {
    const { calls } = await abrir(page);
    let cargas = 0;
    page.on('request', (r) => { if (r.method() === 'GET' && r.url().includes('/matches?select')) cargas++; });
    await page.fill('#newDate', '2026-12-30');
    await page.selectOption('#newTipo', 'livre');
    await page.locator('#matchAddMsg').scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: 'Adicionar', exact: true }).first().click();
    await expect(page.locator('#matchAddMsg')).toContainText('Jogo adicionado');
    const post = calls.find((c) => c.method === 'POST' && c.url.includes('/matches'));
    expect(post.body).toMatchObject({ date: '2026-12-30', is_open: true, is_folga: false });
    await expect(page.locator('#matchesList .match-card')).toHaveCount(6);
    await expect(page.locator('#matchesList .match-card').first()).toContainText('30/12');
    expect(cargas).toBe(0); // a lista não foi recarregada
  });

  test('acessibilidade (axe) da lista com painel, filtros e selos', async ({ page }) => {
    await abrir(page);
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => `${v.id} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});
