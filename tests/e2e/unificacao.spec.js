// Unificação de nomes no admin-elenco: casos que antes não funcionavam.
const { test, expect, mockSupabase, adminSession } = require('./fixtures');

const ELENCO = [
  { id: 1, name: 'Antônio', position: 'ZAG', user_id: null },
  { id: 2, name: 'Rafael Dirun', position: 'ATA', user_id: null },
];
const linha = (id, match_id, player_name, roster_id = null) =>
  ({ id, match_id, player_name, roster_id, position: 'ZAG', shirt_number: 4, gols: 0, assistencias: 0, mvp: false });

// o item de um nome na lista (o texto dos seletores repete todos os nomes, então acha pelo rótulo do seletor)
const item = (page, nome) => page.locator('#namesList .player-item')
  .filter({ has: page.locator(`select[aria-label="Unificar ${nome} com o jogador"]`) });

async function abrir(page, { fichas, elenco = ELENCO, rpc }) {
  const { calls } = await mockSupabase(page, { admin: true });
  // rotas registradas depois valem primeiro: trocam só o elenco, as fichas e a função
  await page.route('**/rest/v1/roster?*', (route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(elenco) })
    : route.fallback());
  await page.route('**/rest/v1/lineup_entries*', (route) => route.request().method() === 'GET'
    ? route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(fichas) })
    : route.fallback());
  if (rpc !== undefined) {
    await page.route('**/rpc/vincular_nome_ao_elenco', (route) => {
      calls.push({ method: 'POST', url: route.request().url(), body: JSON.parse(route.request().postData() || 'null') });
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rpc) });
    });
  }
  await adminSession(page);
  await page.goto('/admin-elenco.html');
  await expect(page.locator('#namesList')).toContainText('Antônio');
  return calls;
}

test.describe('admin-elenco: unificar nomes', () => {
  test('nome igual ao do elenco, mas sem vínculo: avisa, já sugere o jogador e deixa vincular', async ({ page }) => {
    const calls = await abrir(page, {
      // "Antonio" já está ligado ao Antônio; "Antônio" (com acento) tem o mesmo nome do elenco e NÃO está ligado
      fichas: [linha(1, 1, 'Antonio', 1), linha(2, 2, 'Antonio', 1), linha(3, 3, 'Antônio'), linha(4, 4, 'Antônio')],
      rpc: 2,
    });

    const linhaLigada = item(page, 'Antonio');
    await expect(linhaLigada).toContainText('vinculado a Antônio');
    const semVinculo = item(page, 'Antônio');
    await expect(semVinculo).toContainText('igual ao elenco, mas não vinculado');
    await expect(page.locator('#namesList')).toContainText('sem vínculo');
    await expect(semVinculo.locator('select')).toHaveValue('1'); // já vem com o Antônio escolhido

    await semVinculo.getByRole('button', { name: 'Unificar' }).click();
    await page.locator('#dlgOk').click();

    await expect.poll(() => calls.find((c) => c.url.includes('/rpc/vincular_nome_ao_elenco'))).toBeTruthy();
    const rpc = calls.find((c) => c.url.includes('/rpc/vincular_nome_ao_elenco'));
    expect(rpc.body).toEqual({ p_nome: 'Antônio', p_roster_id: 1 });
    await expect(page.locator('#namesList')).toContainText('2 fichas vinculadas a Antônio');
  });

  test('nome ligado a outro jogador mostra "vinculado a ..." e some o aviso de sem vínculo', async ({ page }) => {
    await abrir(page, {
      fichas: [linha(1, 1, 'Dirun', 2), linha(2, 2, 'Antônio', 1)],
    });
    await expect(item(page, 'Dirun')).toContainText('vinculado a Rafael Dirun');
    await expect(page.locator('#namesList')).not.toContainText('sem vínculo');
  });

  test('se o banco não alterar nenhuma ficha (função devolve 0), mostra erro em vez de fingir sucesso', async ({ page }) => {
    await abrir(page, { fichas: [linha(1, 1, 'Dirun'), linha(2, 2, 'Antônio', 1)], rpc: 0 });
    const linhaDirun = item(page, 'Dirun');
    await linhaDirun.locator('select').selectOption({ label: 'Rafael Dirun' });
    await linhaDirun.getByRole('button', { name: 'Unificar' }).click();
    await page.locator('#dlgOk').click();
    await expect(linhaDirun).toContainText('Nenhuma ficha foi alterada');
  });

  test('já vinculado ao mesmo jogador: avisa e não chama o banco', async ({ page }) => {
    const calls = await abrir(page, { fichas: [linha(1, 1, 'Dirun', 2), linha(2, 2, 'Antônio', 1)] });
    const linhaDirun = item(page, 'Dirun');
    await linhaDirun.getByRole('button', { name: 'Unificar' }).click(); // já vem com Rafael Dirun escolhido
    await expect(linhaDirun).toContainText('já estão vinculadas');
    expect(calls.some((c) => c.url.includes('/rpc/'))).toBe(false);
  });
});
