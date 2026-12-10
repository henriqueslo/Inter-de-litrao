// Vínculo de conta com aprovação do admin: o jogador PEDE, o admin decide.
const { test, expect, mockSupabase, at, login, adminSession } = require('./fixtures');

const JOGO_ABERTO = '2026-12-09T12:00:00-03:00';
const pedido = (status) => ({ id: 7, status, roster_id: 2, created_at: '2026-12-09T10:00:00Z', roster: { name: 'Beltrano Silva' } });
const rpcCalls = (calls, nome) => calls.filter((c) => c.url.includes('/rpc/' + nome));

async function abrirPartida(page, opcoes) {
  const { calls } = await mockSupabase(page, { loggedIn: true, linked: false, ...opcoes });
  await login(page);
  await at(page, JOGO_ABERTO);
  await page.goto('/partida.html?id=3');
  return calls;
}

test.describe('jogador: pedir vínculo', () => {
  test('sem pedido: escolhe o nome e envia o PEDIDO (não vincula na hora)', async ({ page }) => {
    const calls = await abrirPartida(page, {});
    await expect(page.locator('#voteArea')).toContainText('um admin confirma');
    await page.locator('#claimRosterId').selectOption({ label: 'Beltrano Silva' });
    await page.getByRole('button', { name: 'Pedir vínculo' }).click();
    await expect.poll(() => rpcCalls(calls, 'solicitar_vinculo').length).toBe(1);
    expect(rpcCalls(calls, 'solicitar_vinculo')[0].body).toEqual({ p_roster_id: 2 });
    expect(rpcCalls(calls, 'claim_roster')).toHaveLength(0);
  });

  test('lista de nomes livres vem da view pública (sem ler user_id da tabela roster)', async ({ page }) => {
    const urls = [];
    page.on('request', (r) => urls.push(r.url()));
    await abrirPartida(page, {});
    await expect(page.locator('#claimRosterId')).toBeVisible();
    expect(urls.some((u) => u.includes('/rest/v1/roster_public?'))).toBe(true);
    expect(urls.some((u) => /\/rest\/v1\/roster\?[^ ]*user_id=is\.null/.test(u))).toBe(false);
  });

  test('pedido pendente: mostra "aguardando" e permite cancelar', async ({ page }) => {
    const calls = await abrirPartida(page, { claim: pedido('pendente') });
    await expect(page.locator('#voteArea')).toContainText('Pedido enviado');
    await expect(page.locator('#voteArea')).toContainText('Beltrano Silva');
    await expect(page.locator('#claimRosterId')).toHaveCount(0);
    await page.getByRole('button', { name: 'Cancelar pedido' }).click();
    await expect.poll(() => rpcCalls(calls, 'cancelar_vinculo').length).toBe(1);
  });

  test('pedido recusado: explica e deixa pedir de novo', async ({ page }) => {
    await abrirPartida(page, { claim: pedido('recusado') });
    await expect(page.locator('#voteArea')).toContainText('não foi aprovado');
    await expect(page.locator('#claimRosterId')).toBeVisible();
  });

  test('erro do banco aparece em português na tela', async ({ page }) => {
    await mockSupabase(page, { loggedIn: true, linked: false });
    await page.route('**/rpc/solicitar_vinculo', (route) =>
      route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: 'Esse nome já está vinculado a outra conta.' }) }));
    await login(page);
    await at(page, JOGO_ABERTO);
    await page.goto('/partida.html?id=3');
    await page.locator('#claimRosterId').selectOption({ label: 'Beltrano Silva' });
    await page.getByRole('button', { name: 'Pedir vínculo' }).click();
    await expect(page.locator('#voteMsg')).toContainText('já está vinculado a outra conta');
  });
});

test.describe('admin: aprovar e recusar pedidos', () => {
  const FILA = [
    { id: 5, email: 'novato@teste.com', created_at: '2026-12-09T10:00:00Z', roster_id: 2, roster: { name: 'Beltrano Silva' } },
    { id: 6, email: 'outro@teste.com', created_at: '2026-12-09T11:00:00Z', roster_id: 1, roster: { name: 'Fulano' } },
  ];

  test('lista pedidos com e-mail e nome; aprovar pede confirmação e chama a função', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true, pendingClaims: FILA });
    await adminSession(page);
    await page.goto('/admin-elenco.html');
    await expect(page.locator('#claimsList')).toContainText('novato@teste.com');
    await expect(page.locator('#claimsList')).toContainText('Beltrano Silva');
    await expect(page.locator('#claimsCount')).toHaveText('2');
    await page.locator('#claim-5').getByRole('button', { name: 'Aprovar' }).click();
    await expect(page.locator('#dlg')).toContainText('novato@teste.com');
    await page.locator('#dlgOk').click();
    await expect.poll(() => rpcCalls(calls, 'aprovar_vinculo').length).toBe(1);
    expect(rpcCalls(calls, 'aprovar_vinculo')[0].body).toEqual({ p_claim_id: 5 });
  });

  test('recusar chama a função de recusa', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true, pendingClaims: FILA });
    await adminSession(page);
    await page.goto('/admin-elenco.html');
    await page.locator('#claim-6').getByRole('button', { name: 'Recusar' }).click();
    await page.locator('#dlgOk').click();
    await expect.poll(() => rpcCalls(calls, 'recusar_vinculo').length).toBe(1);
    expect(rpcCalls(calls, 'recusar_vinculo')[0].body).toEqual({ p_claim_id: 6 });
  });

  test('Aprovar e Recusar ficam visíveis (com contraste) lado a lado', async ({ page }) => {
    await mockSupabase(page, { admin: true, pendingClaims: FILA });
    await adminSession(page);
    await page.goto('/admin-elenco.html');
    const recusar = page.locator('#claim-5').getByRole('button', { name: 'Recusar' });
    await expect(recusar).toBeVisible();
    const cor = await recusar.evaluate((el) => getComputedStyle(el).color);
    expect(cor).not.toBe('rgb(247, 241, 225)'); // o creme do cabeçalho escuro sumia no cartão claro
    await expect(page.locator('#claim-5').getByRole('button', { name: 'Aprovar' })).toBeVisible();
  });

  test('outras páginas do admin avisam quantos pedidos esperam', async ({ page }) => {
    await mockSupabase(page, { admin: true, pendingClaims: FILA });
    await adminSession(page);
    await page.goto('/admin.html');
    await expect(page.locator('a[href="admin-elenco.html"] .nav-badge')).toHaveText('2 pedidos');
  });

  test('sem pedidos: mostra aviso', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await adminSession(page);
    await page.goto('/admin-elenco.html');
    await expect(page.locator('#claimsList')).toContainText('Nenhum pedido aguardando');
  });
});
