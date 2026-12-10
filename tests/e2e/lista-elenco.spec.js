// Elenco do admin: busca, filtros com contagem, linha compacta que abre para editar.
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, mockSupabase, adminSession } = require('./fixtures');

const ELENCO = [
  { id: 1, name: 'Ana Goleira', position: 'GOL', status: 'Mensal', user_id: 'u1' },
  { id: 2, name: 'Bruno Zagueiro', position: 'Zagueiro', status: 'Mensal', user_id: null },
  { id: 3, name: 'Caio Avulso', position: 'ATA', status: 'Avulso', user_id: null },
  { id: 4, name: 'Davi Intercâmbio', position: 'MEI', status: 'Avulso/Intercambio', user_id: null },
  { id: 5, name: 'Eder Sem Nada', position: null, status: null, user_id: null },
];

const abrir = async (page) => {
  const api = await mockSupabase(page, { admin: true });
  await page.route(/\/rest\/v1\/roster\?select=id,name/, (route) =>
    route.request().method() === 'GET' ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(ELENCO) }) : route.fallback());
  await adminSession(page);
  await page.goto('/admin-elenco.html');
  await expect(page.locator('#rosterList .jog')).toHaveCount(5);
  return api;
};
const visiveis = (page) => page.locator('#rosterList .jog:visible');

test.describe('admin: elenco', () => {
  test('filtros mostram a contagem e escondem o resto', async ({ page }) => {
    await abrir(page);
    await expect(page.getByRole('button', { name: /^Mensal 2/ })).toBeVisible();
    await page.getByRole('button', { name: /^Mensal/ }).click();
    await expect(visiveis(page)).toHaveCount(2);
    await page.getByRole('button', { name: /^Com conta/ }).click();
    await expect(visiveis(page)).toHaveCount(1);
    await expect(visiveis(page)).toContainText('Ana Goleira');
    await page.getByRole('button', { name: /^Sem status/ }).click();
    await expect(visiveis(page)).toContainText('Eder Sem Nada');
    await page.getByRole('button', { name: /^Intercâmbio/ }).click();
    await expect(visiveis(page)).toContainText('Davi');
    await page.getByRole('button', { name: /^Todos/ }).click();
    await expect(visiveis(page)).toHaveCount(5);
  });

  test('busca por nome ou posição, sem acento; sem resultado avisa', async ({ page }) => {
    await abrir(page);
    await page.fill('#searchBox', 'intercambio');
    await expect(visiveis(page)).toHaveCount(1);
    await page.fill('#searchBox', 'goleiro');
    await expect(visiveis(page)).toContainText('Ana');
    await page.fill('#searchBox', 'zzz');
    await expect(visiveis(page)).toHaveCount(0);
    await expect(page.locator('#elencoVazio')).toBeVisible();
  });

  test('linha compacta mostra posição e vínculo; tocar abre a edição', async ({ page }) => {
    await abrir(page);
    await expect(page.locator('#player-1 .jog-pos')).toHaveText('GOL');
    await expect(page.locator('#player-1')).toContainText('conta');
    await expect(page.locator('#player-2 .jog-pos')).toHaveText('ZAG'); // "Zagueiro" vira o código
    await expect(page.locator('#pname-3')).toBeHidden();
    await page.locator('#player-3 summary').click();
    await expect(page.locator('#pname-3')).toBeVisible();
  });

  test('salvar atualiza só a linha, mantém aberta e grava posição e status', async ({ page }) => {
    const { calls } = await abrir(page);
    await page.locator('#player-5 summary').click();
    await page.fill('#pname-5', 'Eder Novo');
    await page.selectOption('#ppos-5', 'VOL');
    await page.selectOption('#pstatus-5', 'Avulso');
    await page.locator('#player-5').getByRole('button', { name: 'Salvar' }).click();
    await expect(page.locator('#msg-5')).toContainText('Salvo!');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/roster?id=eq.5'));
    expect(patch.body).toMatchObject({ name: 'Eder Novo', position: 'VOL', status: 'Avulso' });
    await expect(page.locator('#player-5 .jog-pos')).toHaveText('VOL');
    await expect(page.locator('#player-5')).toHaveAttribute('open', '');
    await expect(page.getByRole('button', { name: /^Avulso 2/ })).toBeVisible(); // contagem atualizou
  });

  test('acessibilidade (axe) com filtros e linhas', async ({ page }) => {
    await abrir(page);
    await page.locator('#player-3 summary').click();
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => `${v.id} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});
