// Ficha técnica em campo: formação, escolher jogador pelo lugar, banco, pop-up de estatísticas, gol contra e conta do placar.
const AxeBuilder = require('@axe-core/playwright').default;
const { test, expect, mockSupabase, adminSession } = require('./fixtures');

// jogo 1: placar 3 x 1; ficha antiga (sem formação): Fulano GOL, Beltrano ATA (2 gols, MVP), Ciclano MEI (1 gol), Reserva no banco
const abrir = async (page, data = '18/11', jogo = 1) => {
  await adminSession(page);
  await page.goto('/admin.html');
  await page.locator('.match-header', { hasText: data }).click();
  await expect(page.locator(`#campoWrap-${jogo} .campo`)).toBeVisible();
};
const jogador = (page, id) => page.locator(`[data-act="open-stat"][data-row="${id}"]`).first();
const lancar = async (page, id, campos) => {
  await jogador(page, id).click();
  for (const [campo, valor] of Object.entries(campos)) await page.fill(`#sg-${campo}`, String(valor));
  await page.getByRole('button', { name: 'Pronto' }).click();
};

test.describe('ficha em campo: conta do placar e gol contra', () => {
  test('ficha antiga é encaixada pela posição, com o banco ao lado', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await expect(page.locator('#formacao-1')).toHaveValue(/^\d(-\d)+$/);
    await expect(page.locator('.campo .slot.cheio')).toHaveCount(3);
    await expect(page.locator('.campo .slot.vazio')).toHaveCount(8);
    await expect(page.locator('.banco')).toContainText('Reserva');
    await expect(jogador(page, 12)).toContainText('Beltrano');
    await expect(jogador(page, 12)).toContainText('⚽2');
  });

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
    await lancar(page, 11, { gc: 1 });
    await expect(page.locator('#conta-1')).toContainText('Gol contra de jogadores do Inter: 1');
    await expect(jogador(page, 11)).toContainText('GC1');
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Ficha salva');
    const patch = calls.find((c) => c.method === 'PATCH' && c.url.includes('/lineup_entries?id=eq.11'));
    expect(patch.body).toMatchObject({ gols_contra: 1, slot: 'GOL1', position: 'GOL' });
  });

  test('placar do adversário menor que os gols contra do Inter é apontado', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.fill('#away-1', '0');
    await lancar(page, 11, { gc: 1 });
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

  test('migração 008 ainda não aplicada: mensagem clara ao salvar a formação', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.route('**/rest/v1/matches?id=eq.1', (route) =>
      route.request().method() === 'PATCH'
        ? route.fulfill({ status: 400, contentType: 'application/json', body: '{"code":"PGRST204","message":"Could not find the \'formation\' column of \'matches\' in the schema cache"}' })
        : route.fallback());
    await abrir(page);
    await lancar(page, 12, { gols: 3 });
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('migração 008');
  });
});

test.describe('ficha em campo: montar a escalação', () => {
  test('pop-up: botões − e + mudam o número, o selo no campo acompanha e a barra avisa', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await expect(page.locator('#fichaStatus-1')).toHaveText('Sem alterações');
    await jogador(page, 12).click();
    await page.getByRole('button', { name: 'Aumentar gols' }).click();
    await expect(page.locator('#sg-gols')).toHaveValue('3');
    await page.getByRole('button', { name: 'Diminuir assistências' }).click();
    await page.getByRole('button', { name: 'Diminuir assistências' }).click(); // não passa de zero
    await expect(page.locator('#sg-ast')).toHaveValue('0');
    await page.getByRole('button', { name: 'Pronto' }).click();
    await expect(jogador(page, 12)).toContainText('⚽3');
    await expect(page.locator('#fichaStatus-1')).toContainText('não salva');
    await expect(page.locator('#conta-1')).toContainText('4 gol(s) dos jogadores = 4');
  });

  test('pop-up valida os números antes de aceitar', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await jogador(page, 11).click();
    await page.fill('#sg-gols', '-3');
    await page.getByRole('button', { name: 'Pronto' }).click();
    await expect(page.locator('#statErro')).toContainText('Gols: use um número inteiro de 0 a 50');
    await page.fill('#sg-gols', '0');
    await page.fill('#sg-num', '7.5');
    await page.getByRole('button', { name: 'Pronto' }).click();
    await expect(page.locator('#statErro')).toContainText('Camisa');
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('MVP é um só: marcar outro desmarca o anterior', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await expect(jogador(page, 12)).toContainText('★');
    await lancar(page, 11, {});
    await jogador(page, 11).click();
    await page.locator('#sg-mvp').check();
    await page.getByRole('button', { name: 'Pronto' }).click();
    await expect(jogador(page, 11)).toContainText('★');
    await expect(jogador(page, 12)).not.toContainText('★');
  });

  test('lugar vazio: escolhe do elenco, entra na posição certa e salva tudo num envio só', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.locator('.slot.vazio', { hasText: 'PD' }).click();
    await expect(page.locator('#pickDlgTitulo')).toHaveText('Quem joga de Ponta direita?');
    await page.fill('#pickBusca', 'beltr');
    await expect(page.locator('#pickList .pick-item:visible')).toHaveCount(1);
    await page.locator('#pickList .pick-item', { hasText: 'Beltrano Silva' }).click();
    await expect(page.locator('.campo .slot.cheio', { hasText: 'Beltrano' })).toHaveCount(2); // o da ficha antiga e o novo
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect.poll(() => calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'))).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'));
    expect(post.body).toHaveLength(1);
    expect(post.body[0]).toMatchObject({ match_id: 1, player_name: 'Beltrano Silva', roster_id: 2, slot: 'PD1', position: 'PD', gols: 0, gols_contra: 0 });
    // ficha antiga gravada com formação e lugares
    expect(calls.find((c) => c.method === 'PATCH' && c.url.includes('/matches?id=eq.1')).body).toHaveProperty('formation');
    expect(calls.filter((c) => c.method === 'PATCH' && c.url.includes('/lineup_entries?id=eq.1')).length).toBeGreaterThan(0);
  });

  test('jogador avulso: nome livre fica sem roster_id; nome do elenco com grafia diferente usa o do elenco', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.locator('.slot.vazio', { hasText: 'PE' }).click();
    await page.fill('#pickAvulso', 'Jogador Avulso');
    await page.locator('#pickDlg').getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.locator('.slot.vazio', { hasText: 'PD' }).click();
    await page.fill('#pickAvulso', '  beltrano SILVA ');
    await page.locator('#pickDlg').getByRole('button', { name: 'Adicionar', exact: true }).click();
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect.poll(() => calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries'))).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.url.includes('/lineup_entries')).body;
    expect(post.find((x) => x.slot === 'PE1')).toMatchObject({ player_name: 'Jogador Avulso', roster_id: null });
    expect(post.find((x) => x.slot === 'PD1')).toMatchObject({ player_name: 'Beltrano Silva', roster_id: 2 });
  });

  test('avulso com nome vazio ou repetido é barrado', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.locator('.slot.vazio', { hasText: 'PE' }).click();
    await page.locator('#pickDlg').getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(page.locator('#pickErro')).toContainText('Digite o nome do jogador');
    await page.fill('#pickAvulso', 'ciclano');
    await page.locator('#pickDlg').getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(page.locator('#pickErro')).toContainText('já está na ficha');
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('banco: adicionar reserva e colocar em campo trocando de lugar', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.locator('[data-act="pick-banco"]').click();
    await page.fill('#pickAvulso', 'Novo Reserva');
    await page.locator('#pickDlg').getByRole('button', { name: 'Adicionar', exact: true }).click();
    await expect(page.locator('.banco')).toContainText('Novo');
    // quem está no banco aparece na lista do lugar vazio
    await page.locator('.slot.vazio', { hasText: 'PE' }).click();
    await page.locator('#pickList .pick-item', { hasText: 'Reserva' }).first().click();
    await expect(page.locator('.campo .slot.cheio', { hasText: 'Reserva' })).toHaveCount(1);
    await expect(page.locator('.banco [data-row="14"]')).toHaveCount(0);
    await expect(page.locator('.banco')).toContainText('Novo');
  });

  test('mandar pro banco, trocar jogador e tirar da ficha', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await jogador(page, 13).click();
    await page.getByRole('button', { name: 'Mandar pro banco' }).click();
    await expect(page.locator('.banco')).toContainText('Ciclano');
    await jogador(page, 12).click();
    await page.getByRole('button', { name: 'Trocar jogador' }).click();
    await expect(page.locator('#pickDlgTitulo')).toHaveText('Quem joga de Atacante?');
    await page.locator('#pickList .pick-item', { hasText: 'Ciclano' }).click();
    await expect(page.locator('.campo .slot.cheio', { hasText: 'Ciclano' })).toHaveCount(1);
    await expect(page.locator('.banco')).toContainText('Beltrano');
    await jogador(page, 14).click();
    await page.getByRole('button', { name: 'Tirar da ficha' }).click();
    await page.locator('#dlgOk').click();
    await expect(page.locator('.banco [data-row="14"]')).toHaveCount(0);
    expect(calls.filter((c) => c.method === 'DELETE')).toEqual([]); // só apaga ao salvar
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect.poll(() => calls.find((c) => c.method === 'DELETE' && c.url.includes('/lineup_entries?id=eq.14'))).toBeTruthy();
    const slotCiclano = calls.find((c) => c.method === 'PATCH' && c.url.includes('/lineup_entries?id=eq.13')).body;
    expect(slotCiclano).toMatchObject({ slot: 'ATA1', position: 'ATA' });
  });

  test('trocar a formação mantém quem cabe e salva a formação no jogo', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.selectOption('#formacao-1', '4-3-3');
    await expect(page.locator('.campo')).toHaveAttribute('aria-label', /4-3-3/);
    await expect(page.locator('.campo .slot.cheio')).toHaveCount(3);
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect.poll(() => calls.find((c) => c.method === 'PATCH' && c.url.includes('/matches?id=eq.1'))).toBeTruthy();
    expect(calls.find((c) => c.method === 'PATCH' && c.url.includes('/matches?id=eq.1')).body).toEqual({ formation: '4-3-3' });
  });

  test('"Repetir último jogo" copia jogadores, lugares e zera as estatísticas', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await page.route('**/rest/v1/lineup_entries?match_id=eq.2*', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
    await abrir(page, '25/11', 2);
    await expect(page.locator('.campo .slot.cheio')).toHaveCount(0);
    await page.getByRole('button', { name: 'Repetir último jogo' }).click();
    await expect(page.locator('.campo .slot.cheio')).toHaveCount(3);
    await expect(page.locator('.campo')).not.toContainText('⚽');
    await expect(page.locator('#lineupMsg-2')).toContainText('copiados do jogo anterior');
  });

  test('sem alterações: salvar a ficha avisa em vez de enviar', async ({ page }) => {
    const { calls } = await mockSupabase(page, { admin: true });
    await abrir(page);
    await page.getByRole('button', { name: 'Salvar ficha' }).click();
    await expect(page.locator('#lineupMsg-1')).toContainText('Nada para salvar');
    expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  test('acessibilidade (axe): campo, seletor e pop-up', async ({ page }) => {
    await mockSupabase(page, { admin: true });
    await abrir(page);
    const axe = async () => {
      const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(r.violations.map((v) => `${v.id} -> ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
    };
    await axe();
    await jogador(page, 12).click();
    await axe();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    await page.locator('.slot.vazio', { hasText: 'PE' }).click();
    await axe();
  });
});

test.describe('página pública da partida', () => {
  test('mostra o gol contra do adversário sob o placar e o gol contra do jogador no campo', async ({ page }) => {
    await mockSupabase(page);
    await page.route('**/rest/v1/matches?*id=eq.1*', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([{ id: 1, date: '2026-11-18', opponent: 'Time X', home_score: 4, away_score: 2, gols_contra_adv: 1, formation: '4-4-2' }]),
    }));
    await page.route('**/rest/v1/lineup_entries?match_id=eq.1*', (route) => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify([
        { id: 12, match_id: 1, player_name: 'Fulano', position: 'ZAG', shirt_number: 4, gols: 0, assistencias: 0, gols_contra: 1, mvp: false, slot: 'ZAG1' },
        { id: 13, match_id: 1, player_name: 'Ciclano', position: 'ATA', shirt_number: 9, gols: 2, assistencias: 0, gols_contra: 0, mvp: false, slot: 'ATA1' },
        { id: 14, match_id: 1, player_name: 'Banquinho', position: 'SUB', shirt_number: 15, gols: 0, assistencias: 0, gols_contra: 0, mvp: false, slot: null },
      ]),
    }));
    await page.goto('/partida.html?id=1');
    await expect(page.locator('.gc-note')).toHaveText('Inclui 1 gol contra do adversário');
    await expect(page.locator('.campo')).toHaveAttribute('aria-label', /4-4-2/);
    await expect(page.locator('.campo .slot.cheio', { hasText: 'Ciclano' })).toContainText('⚽2');
    await expect(page.locator('.campo .slot.cheio', { hasText: 'Fulano' })).toContainText('GC1');
    await expect(page.locator('.banco')).toContainText('Banquinho');
  });
});
