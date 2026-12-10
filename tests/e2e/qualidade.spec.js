// admin-qualidade.html: unificação v2 (prévia, regra, desfazer) e relatório de qualidade.
const { test, expect, mockSupabase, adminSession } = require('./fixtures');
const AxeBuilder = require('@axe-core/playwright').default;

const ELENCO = [
  { id: 2, name: 'Guilherme (Pops)', position: 'ZAG' }, { id: 5, name: 'Gustavo Tonato', position: 'ZAG' },
  { id: 6, name: 'Gustavo Rezende', position: 'LE' }, { id: 8, name: 'Pedro Henrique', position: 'ATA' },
];
const PARTIDAS = [
  { id: 1, date: '2026-08-12', opponent: 'Fiasco FC', home_score: 1, away_score: 0 },
  { id: 2, date: '2026-10-14', opponent: 'Marcha na Boneca', home_score: 0, away_score: 2 },
];
let n = 100;
const F = (match_id, player_name, x = {}) => ({ id: ++n, match_id, player_name, shirt_number: 9, position: 'ATA', gols: 0, assistencias: 0, roster_id: null, ...x });
const FICHAS = () => [
  F(1, 'Gui', { shirt_number: 4, position: 'Zag' }),
  F(1, 'Gustavo Tonato', { roster_id: 5, shirt_number: 2 }), F(1, 'Gustavo', { shirt_number: 11, position: 'LE' }),
  F(2, 'Gustavo', { shirt_number: 11, position: 'LE' }),
  F(2, 'Gabriel', { shirt_number: 1, position: 'Gol' }), F(2, 'Gabriel', { shirt_number: 4, position: 'Zagueiro' }),
];

const PREVIA = (nome, alvo, conflitos = []) => ({
  nome, alvo: { id: alvo.id, name: alvo.name }, fichas: [{ id: 1, match_id: 1, date: '2026-08-12', opponent: 'Fiasco FC', shirt: 4, position: 'Zag', gols: 0, assist: 0 }],
  nome_stats: { fichas: 1, jogos: 1, gols: 0, assist: 0, camisas: [4] },
  agora: { jogos: 3, gols: 2, assist: 1, camisas: [3] }, depois: { jogos: 4, gols: 2, assist: 1, camisas: [3, 4] },
  conflitos, ja_unificado: false, ligadas_a_outros: [],
});

async function abrir(page, { aliases = [], log = [], semMigracao = false, previas = {}, rpcErro = null, fichas = FICHAS() } = {}) {
  const { calls } = await mockSupabase(page, { admin: true });
  const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const get = (padrao, corpo, status) => page.route(padrao, (route) => route.request().method() === 'GET' ? json(route, corpo, status) : route.fallback());
  await get('**/rest/v1/roster?*', ELENCO);
  await get('**/rest/v1/matches?*', PARTIDAS);
  await get('**/rest/v1/lineup_entries?*', fichas);
  await get('**/rest/v1/player_aliases?*', semMigracao ? { message: 'not found' } : aliases, semMigracao ? 404 : 200);
  await get('**/rest/v1/admin_audit_log?*', semMigracao ? { message: 'not found' } : log, semMigracao ? 404 : 200);
  await page.route('**/rest/v1/rpc/*', (route) => {
    const nome = route.request().url().split('/rpc/')[1];
    const body = JSON.parse(route.request().postData() || '{}');
    calls.push({ rpc: nome, body });
    if (rpcErro) return json(route, { message: rpcErro }, 400);
    if (nome === 'unif_previa') return json(route, previas[body.p_nome] || PREVIA(body.p_nome, ELENCO.find((r) => r.id === body.p_roster_id)));
    return json(route, 1);
  });
  await adminSession(page);
  await page.goto('/admin-qualidade.html');
  await expect(page.locator('#pendList')).not.toContainText('Carregando');
  return calls;
}
const card = (page, nome) => page.locator('.qcard').filter({ has: page.getByRole('heading', { name: nome, exact: true }) });

test.describe('admin-qualidade: pendências', () => {
  test('sugere o jogador, mostra a prévia e unifica com confirmação', async ({ page }) => {
    const calls = await abrir(page);
    const c = card(page, 'Gui');
    await expect(c).toContainText('Guilherme (Pops)');
    await expect(c.locator('select')).toHaveValue('2');

    await c.getByRole('button', { name: 'Ver prévia' }).click();
    await expect(c.locator('.previa')).toContainText('3 jogos');
    await expect(c.locator('.previa')).toContainText('4 jogos');
    expect(calls.find((x) => x.rpc === 'unif_previa').body).toEqual({ p_nome: 'Gui', p_roster_id: 2 });

    await c.getByRole('button', { name: 'Unificar', exact: true }).click();
    await expect(page.locator('#dlg')).toBeVisible();
    await expect(page.locator('#dlg')).toContainText('Gui');
    await page.getByRole('button', { name: 'Unificar', exact: true }).last().click();
    await expect(page.locator('#aviso')).toContainText('agora conta como Guilherme (Pops)');
    expect(calls.find((x) => x.rpc === 'unif_aplicar').body).toEqual({ p_nome: 'Gui', p_roster_id: 2, p_forcar: false });
  });

  test('cancelar a confirmação não grava nada', async ({ page }) => {
    const calls = await abrir(page);
    await card(page, 'Gui').getByRole('button', { name: 'Unificar', exact: true }).click();
    await page.getByRole('button', { name: 'Cancelar' }).click();
    expect(calls.filter((x) => x.rpc === 'unif_aplicar')).toEqual([]);
  });

  test('quem jogou junto: avisa na sugestão e só unifica com confirmação reforçada', async ({ page }) => {
    const conflito = [{ match_id: 1, date: '2026-08-12', opponent: 'Fiasco FC', ficha_nome: 'Gustavo', ficha_camisa: 11, ficha_alvo: 'Gustavo Tonato', camisa_alvo: 2 }];
    const calls = await abrir(page, { previas: { Gustavo: PREVIA('Gustavo', ELENCO[1], conflito) } });
    const c = card(page, 'Gustavo');
    await expect(c).toContainText('jogaram juntos');
    await c.locator('select').selectOption('5'); // Gustavo Tonato
    await c.getByRole('button', { name: 'Unificar', exact: true }).click();
    await expect(page.locator('#dlg')).toContainText('mesmo jogo');
    await expect(page.locator('#dlgTitulo')).toHaveText('Unificar mesmo assim?');
    await page.getByRole('button', { name: 'Unificar mesmo assim' }).click();
    await expect(page.locator('#aviso')).toContainText('agora conta como Gustavo Tonato');
    expect(calls.find((x) => x.rpc === 'unif_aplicar').body).toEqual({ p_nome: 'Gustavo', p_roster_id: 5, p_forcar: true });
  });

  test('"É outra pessoa" grava no log e erro do banco aparece no cartão', async ({ page }) => {
    const calls = await abrir(page);
    await card(page, 'Gui').getByRole('button', { name: 'É outra pessoa' }).click();
    await expect(page.locator('#aviso')).toContainText('"Gui" não é "Guilherme (Pops)"');
    expect(calls.find((x) => x.rpc === 'unif_nao_e_a_mesma').body).toEqual({ p_nome: 'Gui', p_roster_id: 2 });
  });

  test('erro do banco é mostrado em português no próprio cartão', async ({ page }) => {
    await abrir(page, { rpcErro: 'Sem permissão: só administradores.' });
    const c = card(page, 'Gui');
    await c.getByRole('button', { name: 'Ver prévia' }).click();
    await expect(c).toContainText('Sem permissão');
  });

  test('sem escolher jogador, pede para escolher e não chama o banco', async ({ page }) => {
    const calls = await abrir(page);
    await page.locator('summary', { hasText: 'Avulsos sem sugestão' }).click();
    const c = card(page, 'Gabriel');
    await c.getByRole('button', { name: 'Ver prévia' }).click();
    await expect(c).toContainText('Escolha o jogador do elenco');
    expect(calls.filter((x) => x.rpc)).toEqual([]);
  });
});

test.describe('admin-qualidade: feitas', () => {
  const alias = { id: 7, alias: 'Dirun', alias_norm: 'dirun', roster_id: 8, ativo: true, created_at: '2026-12-10T12:00:00Z' };
  const log = [
    { id: 31, at: '2026-12-10T12:00:00Z', acao: 'unificar', detalhes: { alias_id: 7, alias: 'Dirun', roster_id: 8, roster_name: 'Pedro Henrique' }, desfeita_em: null },
    { id: 30, at: '2026-12-09T12:00:00Z', acao: 'nao_e_a_mesma', detalhes: { nome: 'PX', nome_norm: 'px', roster_id: 6 }, desfeita_em: null },
  ];

  test('lista a regra ativa e desfaz com confirmação', async ({ page }) => {
    const calls = await abrir(page, { aliases: [alias], log });
    await page.getByRole('tab', { name: /Feitas/ }).click();
    await expect(page.locator('#feitasList')).toContainText('Dirun');
    await expect(page.locator('#feitasList')).toContainText('Pedro Henrique');
    await page.locator('[data-act="desfazer"][data-log="31"]').click();
    await expect(page.locator('#dlg')).toBeVisible();
    await page.getByRole('button', { name: 'Desfazer', exact: true }).last().click();
    await expect(page.locator('#aviso')).toContainText('Desfeito');
    expect(calls.find((x) => x.rpc === 'unif_desfazer').body).toEqual({ p_log_id: 31 });
  });

  test('par marcado como "outra pessoa" não volta a ser sugerido', async ({ page }) => {
    await abrir(page, { log: [{ id: 40, at: '2026-12-09T12:00:00Z', acao: 'nao_e_a_mesma', detalhes: { nome: 'Gui', nome_norm: 'gui', roster_id: 2 }, desfeita_em: null }] });
    await page.locator('summary', { hasText: 'Avulsos sem sugestão' }).click();
    await expect(card(page, 'Gui')).toContainText('Sem sugestão automática');
  });
});

test.describe('admin-qualidade: relatório de qualidade', () => {
  test('aponta duplicado no jogo, gols x placar, posições e permite soltar o vínculo', async ({ page }) => {
    const fichas = [...FICHAS(), F(2, 'Gustavo', { roster_id: 5, shirt_number: 11 }), F(2, 'Gustavo Tonato', { roster_id: 5, shirt_number: 2 })];
    const calls = await abrir(page, { fichas });
    await page.getByRole('tab', { name: /Qualidade/ }).click();
    const q = page.locator('#qualList');
    await expect(q).toContainText('Mesmo jogador duas vezes no mesmo jogo (2)'); // Gabriel e Gustavo Tonato
    await expect(q).toContainText('Gols da ficha diferentes do placar (1)');
    await expect(q).toContainText('Posições escritas de jeitos diferentes');
    await expect(q).toContainText('Jogadores do elenco sem nenhuma ficha');

    const dup = q.locator('.item-q').filter({ hasText: 'Gustavo Tonato' }).filter({ has: page.getByRole('button', { name: 'Soltar vínculo' }) }).first();
    await dup.getByRole('button', { name: 'Soltar vínculo' }).first().click();
    await page.getByRole('button', { name: 'Soltar', exact: true }).click();
    await expect(page.locator('#aviso')).toContainText('Ficha solta');
    const c = calls.find((x) => x.rpc === 'unif_vincular_ficha');
    expect(c.body.p_roster_id).toBeNull();
    expect(typeof c.body.p_lineup_id).toBe('number');
  });
});

test.describe('admin-qualidade: compatibilidade e acessibilidade', () => {
  test('sem a migração no banco: avisa, mostra o relatório e não tenta unificar', async ({ page }) => {
    const calls = await abrir(page, { semMigracao: true });
    await expect(page.locator('#aviso')).toContainText('ainda não estão instaladas');
    await card(page, 'Gui').getByRole('button', { name: 'Unificar', exact: true }).click();
    await expect(card(page, 'Gui')).toContainText('ainda não instaladas');
    expect(calls.filter((x) => x.rpc)).toEqual([]);
    await page.getByRole('tab', { name: /Qualidade/ }).click();
    await expect(page.locator('#qualList')).toContainText('Gols da ficha');
  });

  test('sem sessão de admin mostra o login', async ({ page }) => {
    await mockSupabase(page, { admin: false });
    await page.goto('/admin-qualidade.html');
    await expect(page.locator('#loginScreen')).toBeVisible();
    await expect(page.locator('#mainScreen')).toBeHidden();
  });

  test('sem violações de acessibilidade (axe) nas três abas', async ({ page }) => {
    await abrir(page);
    for (const aba of ['Pendências', 'Feitas', 'Qualidade']) {
      await page.getByRole('tab', { name: new RegExp(aba) }).click();
      const r = await new AxeBuilder({ page }).analyze();
      expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((nd) => nd.target.join(' ')).slice(0, 3).join(' | ')}`), aba).toEqual([]);
    }
  });
});
