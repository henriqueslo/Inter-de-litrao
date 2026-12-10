// Ficha técnica nova: gol contra dos dois lados, conta do placar, botões − / +, MVP único, "Quem jogou?" e salvar a ficha toda.
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, mockSupabase, adminSession } = require('./fixtures');

// jogo 1: placar 3 x 1; ficha com 0 + 2 + 1 + 0 = 3 gols
const abrir = async (page, data = '18/11') => {
  await adminSession(page);
  await page.goto('/admin.html');
  await page.locator('.match-header', { hasText: data }).click();
};

test.describe('ficha técnica: gol contra e conta do placar', () => {
  test('placar que bate com a ficha mostra a conta com visto', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await expect(page.locator('#conta-1')).toContainText('3 gol(s) dos jogadores = 3');
    await expect(page.locator('#conta-1')).toContainText('bate com a ficha');
  });

  test('gol contra do adversário entra na conta; o botão ajusta o placar do Inter', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.getByRole('button', { name: 'Aumentar gol contra do adversário' }).click();
    await expect(page.locator('#gc-1')).toHaveValue('1');
    await expect(page.locator('#conta-1')).toContainText('+ 1 gol(s) contra do adversário = 4');
    await expect(page.locator('#conta-1')).toContainText('não bate');
    await page.getByRole('button', { name: 'Usar 4 como placar do Inter' }).click();
    await expect(page.locator('#home-1')).toHaveValue('4');
    await expect(page.locator('#conta-1')).toContainText('bate com a ficha');
  });

  test('salvar o jogo envia gols_contra_adv', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.fill('#gc-1', '1');
    await page.fill('#home-1', '4');
    await page.getByRole('button', { name: 'Salvar jogo' }).first().click();
    await expect(page.locator('#matchMsg-1')).toContainText('Salvo!');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/matches?id=eq.1'));
    expect(patch.body).toMatchObject({ home_score: 4, gols_contra_adv: 1 });
  });

  test('gol contra de jogador do Inter vai na ficha e conta para o adversário', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.locator('#mais-11 > summary').click();
    await page.getByRole('button', { name: 'Aumentar gols contra' }).first().click();
    await expect(page.locator('#conta-1')).toContainText('Gol contra de jogadores do Inter: 1');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Ficha salva');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/lineup_entries?id=eq.11'));
    expect(patch.body).toMatchObject({ gols_contra: 1 });
  });

  test('placar do adversário menor que os gols contra do Inter é apontado', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.fill('#away-1', '0');
    await page.locator('#mais-11 > summary').click();
    await page.fill('#lgc-11', '1');
    await expect(page.locator('#conta-1')).toContainText('menor que isso');
  });

  test('migração 007 ainda não aplicada: mensagem clara em vez de erro técnico', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.route('**/rest/v1/matches?id=eq.1', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"PGRST204","message":"Could not find the \'gols_contra_adv\' column of \'matches\' in the schema cache"}' })
        : route.fallback());
    await abrir(page);
    await page.getByRole('button', { name: 'Salvar jogo' }).first().click();
    await expect(page.locator('#matchMsg-1')).toContainText('migração 007');
  });
});

test.describe('ficha técnica: edição rápida', () => {
  test('botões − e + mudam o número, marcam a linha e a barra avisa', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await expect(page.locator('#fichaStatus-1')).toHaveText('Sem alterações');
    await page.getByRole('button', { name: 'Aumentar gols' }).first().click();
    await expect(page.locator('#lgols-11')).toHaveValue('1');
    await expect(page.locator('#lineup-11')).toHaveAttribute('data-alterado', '1');
    await expect(page.locator('#fichaStatus-1')).toContainText('1 linha com alterações não salvas');
    await page.getByRole('button', { name: 'Diminuir gols' }).first().click();
    await page.getByRole('button', { name: 'Diminuir gols' }).first().click(); // não passa de zero
    await expect(page.locator('#lgols-11')).toHaveValue('0');
  });

  test('MVP é um só: marcar outro desmarca o anterior', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await expect(page.locator('#lmvp-12')).toBeChecked();
    await page.locator('#mais-11 > summary').click();
    await page.locator('#lmvp-11').check();
    await expect(page.locator('#resumo-11')).toContainText('MVP');
    await expect(page.locator('#resumo-12')).not.toContainText('MVP');
    await expect(page.locator('#lmvp-12')).not.toBeChecked();
  });

  test('"Quem jogou?": marca do elenco, entra na ficha com camisa/posição e salva tudo num envio só', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.locator('#picker-' + (await page.locator('.match-body.open').getAttribute('id')).replace('body-', '') + ' > summary').click();
    await page.fill('#pickSearch-1', 'beltr');
    await expect(page.locator('#pickList-1 .pick-item:visible')).toHaveCount(1);
    await page.locator('#pickList-1 .pick-item', { hasText: 'Beltrano Silva' }).locator('input').check();
    await page.getByRole('button', { name: 'Adicionar marcados' }).click();
    await expect(page.locator('.lineup-nova .lr-name')).toHaveValue('Beltrano Silva');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect.poll(() => calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'))).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'));
    expect(post.body).toHaveLength(1);
    expect(post.body[0]).toMatchObject({ match_id: 1, player_name: 'Beltrano Silva', roster_id: 2, gols: 0, gols_contra: 0 });
    expect(calls.filter((c) => c.method === 'PATCH' && c.url.includes('lineup_entries'))).toEqual([]);
  });

  test('"Repetir escalação do último jogo" copia jogadores com estatísticas zeradas', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.route('**/rest/v1/lineup_entries?match_id=eq.2*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await abrir(page, '25/11'); // ficha vazia: o seletor já abre sozinho
    await expect(page.locator('#picker-2')).toHaveAttribute('open', '');
    await page.getByRole('button', { name: 'Repetir escalação do último jogo' }).click();
    await expect(page.locator('.lineup-nova')).toHaveCount(4);
    await expect(page.locator('.lineup-nova .lr-name').first()).toHaveValue('Fulano');
    await expect(page.locator('#lgols-n2')).toHaveValue('0');
  });

  test('sem alterações: salvar a ficha avisa em vez de enviar', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Nada para salvar');
    expect(calls).toEqual([]);
  });

  test('acessibilidade (axe) com a ficha aberta', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await expect(page.locator('#conta-1')).toContainText('Conta do placar');
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(r.violations.map((v) => `${v.id} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
  });
});

test.describe('página pública da partida', () => {
  test('mostra o gol contra do adversário sob o placar e o gol contra do jogador na ficha', async ({ page }) => {
    await mockSupabase(page);
    await page.route('**/rest/v1/matches?*id=eq.1*', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([{ id: 1, date: '2026-11-18', opponent: 'Time X', home_score: 4, away_score: 2, gols_contra_adv: 1 }]),
    }));
    await page.route('**/rest/v1/lineup_entries?match_id=eq.1*', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      // ids 12 e 13 existem porque a votação de teste aponta para eles
      body: JSON.stringify([
        { id: 12, match_id: 1, player_name: 'Fulano', position: 'ZAG', shirt_number: 4, gols: 0, assistencias: 0, gols_contra: 1, mvp: false },
        { id: 13, match_id: 1, player_name: 'Ciclano', position: 'ATA', shirt_number: 9, gols: 2, assistencias: 0, gols_contra: 0, mvp: false },
      ]),
    }));
    await page.goto('/partida.html?id=1');
    await expect(page.locator('.gc-note')).toHaveText('Inclui 1 gol contra do adversário');
    await expect(page.locator('.player-row', { hasText: 'Fulano' })).toContainText('1 gol contra');
  });
});
