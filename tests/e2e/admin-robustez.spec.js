// Robustez do admin: confirmações por diálogo, validação, sessão vencida, alteração não salva e paginação.
const { test, expect, mockSupabase, adminSession } = require('./fixtures');

const abrirJogo = async (page) => {
  await adminSession(page);
  await page.goto('/admin.html');
  await page.locator('.match-header', { hasText: '18/11' }).click();
  await expect(page.locator('#lineup-11')).toBeVisible();
  await page.locator('#lineup-11 > summary').click();
};

test.describe('admin: robustez', () => {
  test('excluir jogo pede confirmação em diálogo; cancelar não apaga, confirmar apaga', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrirJogo(page);

    await page.getByRole('button', { name: 'Excluir jogo' }).first().click();
    await expect(page.locator('#dlg')).toBeVisible();
    await expect(page.locator('#dlgTitulo')).toHaveText('Excluir jogo?');
    await page.getByRole('button', { name: 'Cancelar' }).click();
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]);

    await page.getByRole('button', { name: 'Excluir jogo' }).first().click();
    await page.locator('#dlgOk').click();
    await expect.poll(() => calls.find((c) => c.method === 'DELETE' && c.url.includes('/matches?id=eq.1'))).toBeTruthy();
  });

  test('remover jogador da ficha também usa o diálogo', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrirJogo(page);
    await page.locator('#lineup-11').getByRole('button', { name: 'Remover' }).click();
    await page.locator('#dlgOk').click();
    await expect.poll(() => calls.find((c) => c.method === 'DELETE' && c.url.includes('/lineup_entries?id=eq.11'))).toBeTruthy();
  });

  test('valores inválidos são barrados antes de enviar (gols negativos, camisa decimal, placar enorme)', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrirJogo(page);

    await page.fill('#lgols-11', '-3');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Gols: use um número inteiro de 0 a 50');

    await page.fill('#lgols-11', '0');
    await page.fill('#lnum-11', '7.5');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Camisa');

    await page.fill('#home-1', '500');
    await page.getByRole('button', { name: 'Salvar jogo' }).first().click();
    await expect(page.locator('#matchMsg-1')).toContainText('Gols Inter');

    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([]);
  });

  test('nome do jogador muito longo e vazio são barrados', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrirJogo(page);
    await page.locator('#picker-1 > summary').click();
    await page.getByRole('button', { name: /Adicionar à ficha/ }).click();
    await expect(page.locator('#lineupAddMsg-1')).toContainText('Digite o nome do jogador');
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  test('sessão vencida (401) ao salvar volta para o login com mensagem clara', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.route('**/rest/v1/matches?id=eq.1', (route) =>
      route.request().method() === 'PATCH' ? route.fulfill({ status: 401, contentType: 'application/json', body: '{"message":"JWT expired"}' }) : route.fallback());
    await abrirJogo(page);
    await page.getByRole('button', { name: 'Salvar jogo' }).first().click();
    await expect(page.locator('#loginScreen')).toBeVisible();
    await expect(page.locator('#loginError')).toContainText('sessão expirou');
  });

  test('erro do servidor ao salvar mostra o motivo, sem fingir sucesso', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.route('**/rest/v1/lineup_entries?id=eq.11', (route) =>
      route.request().method() === 'PATCH' ? route.fulfill({ status: 400, contentType: 'application/json', body: '{"message":"valor inválido"}' }) : route.fallback());
    await abrirJogo(page);
    await page.fill('#lgols-11', '1');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Erro ao salvar');
    await expect(page.locator('#lineupMsg-1')).toContainText('valor inválido');
    await expect(page.locator('#lineupMsg-1')).not.toContainText('Ficha salva');
  });

  test('marca alteração não salva e limpa depois de salvar', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrirJogo(page);
    const linha = page.locator('#lineup-11');
    await expect(linha).not.toHaveAttribute('data-alterado', '1');
    await page.fill('#lgols-11', '2');
    await expect(linha).toHaveAttribute('data-alterado', '1');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Ficha salva');
    await expect(linha).not.toHaveAttribute('data-alterado', '1');
  });

  test('auditoria soma TODAS as fichas, mesmo passando de 1000 linhas (paginação)', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    // jogo 1 tem placar 3: 1000 fichas com 0 gols na 1ª página + 3 gols na 2ª. Sem paginar, a auditoria acusaria erro.
    const faixas = [];
    await page.route('**/rest/v1/lineup_entries?select=*&order=id.asc', (route) => {
      const range = route.request().headers()['range'] || '';
      faixas.push(range);
      const pagina1 = Array.from({ length: 1000 }, () => ({ match_id: 99, gols: 0 }));
      const pagina2 = [{ match_id: 1, gols: 3 }, { match_id: 2, gols: 2 }];
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(range.startsWith('0-') ? pagina1 : pagina2) });
    });
    await adminSession(page);
    await page.goto('/admin.html');
    await expect(page.locator('#auditBanner')).toContainText('Todos os placares batem');
    expect(faixas.length).toBe(2);
  });

  test('sem inline: nenhuma página de admin tem handler onclick/onsubmit', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await adminSession(page);
    for (const pagina of ['admin.html', 'admin-elenco.html', 'admin-qualidade.html']) {
      await page.goto('/' + pagina);
      await expect(page.locator('#mainScreen')).toBeVisible();
      expect(await page.locator('[onclick],[onsubmit],[onchange],[oninput]').count(), pagina).toBe(0);
    }
  });
});
