// Dados de teste e "Supabase de mentira": nenhum teste fala com o banco de verdade.
const { test: base, expect } = require('@playwright/test');

const MATCHES = [
  { id: 1, date: '2026-11-18', opponent: 'Time <b>X</b>', home_score: 3, away_score: 1, is_open: false, is_folga: false, note: '' },
  { id: 2, date: '2026-11-25', opponent: 'Bar do Zé', home_score: 2, away_score: 2, is_open: false, is_folga: false, note: '' },
  { id: 3, date: '2026-12-09', opponent: null, home_score: null, away_score: null, is_open: true, is_folga: false, note: '' },
];
const LINEUP = [
  { id: 11, match_id: 1, player_name: 'Fulano', position: 'GOL', shirt_number: 1, gols: 0, assistencias: 0, mvp: false },
  { id: 12, match_id: 1, player_name: 'Beltrano', position: 'ATA', shirt_number: 9, gols: 2, assistencias: 1, mvp: true },
  { id: 13, match_id: 1, player_name: 'Ciclano', position: 'MEI', shirt_number: 8, gols: 1, assistencias: 2, mvp: false },
  { id: 14, match_id: 1, player_name: 'Reserva', position: 'Reserva', shirt_number: 12, gols: 0, assistencias: 0, mvp: false },
];
// o que a view player_stats devolveria (números propositalmente diferentes da escalação de teste)
const STATS = [
  { name: 'Beltrano', jogos: 4, gols: 7, assist: 3 },
  { name: 'Ciclano', jogos: 4, gols: 5, assist: 6 },
];
const USER = { id: 'user-1', email: 'jogador@teste.com' };
const MY_ROSTER = { id: 2, name: 'Beltrano Silva', position: 'ATA', user_id: USER.id };

const json = (route, body, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

/**
 * Liga o Supabase de mentira.
 * opções: loggedIn (jogador com sessão), linked (conta vinculada ao elenco), fail (todas as chamadas dão erro 500),
 * claim (último pedido de vínculo do jogador), pendingClaims (fila que o admin vê)
 * devolve { calls } com as chamadas de escrita (POST/PATCH) para os testes conferirem.
 */
async function mockSupabase(page, { loggedIn = false, linked = true, fail = false, admin = false, statsView = true, claim = null, pendingClaims = [] } = {}) {
  const calls = [];
  await page.route('**/*.supabase.co/**', async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();
    if (fail) return json(route, { message: 'erro' }, 500);

    if (url.includes('/auth/v1/token')) {
      const { password } = JSON.parse(req.postData() || '{}');
      return password === 'senha-certa' ? json(route, { access_token: 'token-admin' }) : json(route, { error: 'invalid' }, 400);
    }
    if (url.includes('/rest/v1/admins')) return json(route, admin ? [{ user_id: 'admin-1' }] : []);
    if (url.includes('/auth/v1/user')) return loggedIn ? json(route, USER) : json(route, {}, 401);
    if (method !== 'GET') {
      calls.push({ method, url, body: req.postData() ? JSON.parse(req.postData()) : null });
      return json(route, [{ id: 99 }], method === 'POST' ? 201 : 200);
    }
    if (url.includes('/rest/v1/matches')) {
      const m = url.match(/id=eq\.(\d+)/);
      if (m) return json(route, MATCHES.filter((x) => String(x.id) === m[1]));
      if (url.includes('home_score=not.is.null')) return json(route, MATCHES.filter((x) => x.home_score !== null));
      return json(route, MATCHES);
    }
    if (url.includes('/rest/v1/player_stats')) return statsView ? json(route, STATS) : json(route, { message: 'relation does not exist' }, 404);
    if (url.includes('/rest/v1/lineup_entries')) return json(route, LINEUP);
    // pedidos de vínculo: o do próprio jogador (user_id=eq.) ou a fila de pendentes do admin
    if (url.includes('/rest/v1/roster_claims')) return json(route, url.includes('user_id=eq.') ? (claim ? [claim] : []) : pendingClaims);
    if (url.includes('/rest/v1/roster_public')) return json(route, [{ id: 1, name: 'Fulano <i>teste</i>', position: 'GOL', vinculado: false }, { id: 2, name: 'Beltrano Silva', position: 'ATA', vinculado: false }]);
    if (url.includes('/rest/v1/roster')) {
      if (url.includes('user_id=eq.')) return json(route, linked ? [MY_ROSTER] : []);
      return json(route, [{ id: 1, name: 'Fulano <i>teste</i>', position: 'GOL', user_id: null }, { id: 2, name: 'Beltrano Silva', position: 'ATA', user_id: null }]);
    }
    if (url.includes('mvp_vote_counts')) return json(route, [{ voted_for_lineup_entry_id: 12, votes: 3 }, { voted_for_lineup_entry_id: 13, votes: 1 }]);
    if (url.includes('mvp_votes')) return json(route, []);
    return json(route, []);
  });
  return { calls };
}

// Qualquer erro de JavaScript ou bloqueio da política de segurança reprova o teste.
const test = base.extend({
  guard: [async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', (e) => problems.push('erro de JS: ' + e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' && /Content Security Policy|Refused to/.test(m.text())) problems.push('CSP: ' + m.text());
    });
    await use(problems);
    expect(problems, 'erros no navegador').toEqual([]);
  }, { auto: true }],
});

// hora do "agora" do navegador (horário de Brasília)
const at = (page, iso) => page.clock.setFixedTime(new Date(iso));
const adminSession = (page) => page.addInitScript(() => sessionStorage.setItem('ilb_admin_token', 'token-admin'));
const login = (page) => page.addInitScript(() => sessionStorage.setItem('ilb_player_token', 'token-de-teste'));

module.exports = { test, expect, mockSupabase, at, login, adminSession, STATS, MATCHES, LINEUP, USER };
