/* Admin: jogos e ficha técnica. Requer config.js, admin-common.js e admin-api.js. Sem handlers inline (delegação em data-act). */
let PLAYER_ROSTER = []; // vem da tabela 'roster' no Supabase
let MATCHES_CACHE = [];
const expandedMatches = {}; // match_id -> bool
const $ = (id) => document.getElementById(id);

async function onAdminReady(){
  await Promise.all([loadMatches(), loadPlayerRoster()]);
}

/* ---------- JOGOS ---------- */
async function loadMatches(){
  const el = $('matchesList');
  el.innerHTML = '<p class="loading">Carregando...</p>';
  try{
    MATCHES_CACHE = await api('matches?select=*&order=date.desc');
    if(MATCHES_CACHE.length === 0){ el.innerHTML = '<p class="loading">Nenhum jogo cadastrado.</p>'; return; }
    el.innerHTML = MATCHES_CACHE.map(m => matchCardHtml(m)).join('');
    runAudit();
  }catch(e){
    if(!e.expirada) el.innerHTML = `<p class="error-msg">${esc(erroTexto(e, 'Erro ao carregar jogos'))}</p>`;
  }
}

async function runAudit(){
  const banner = $('auditBanner');
  try{
    const rows = await restAll('lineup_entries?select=match_id,gols&order=id.asc');
    const golsPorJogo = {};
    rows.forEach(r => { golsPorJogo[r.match_id] = (golsPorJogo[r.match_id] || 0) + (r.gols || 0); });

    const divergencias = [];
    MATCHES_CACHE.forEach(m => {
      if(m.home_score === null || m.home_score === undefined) return; // jogo ainda sem placar, não audita
      const golsFicha = golsPorJogo[m.id] || 0;
      if(golsFicha !== m.home_score){
        divergencias.push({ id: m.id, date: m.date, opponent: m.opponent, home_score: m.home_score, golsFicha });
      }
    });

    if(divergencias.length === 0){
      banner.innerHTML = '<div class="audit-ok">✅ Todos os placares batem com os gols lançados na ficha técnica.</div>';
      return;
    }

    const itemsHtml = divergencias.map(d => {
      const dt = new Date(d.date + 'T12:00:00');
      const label = dt.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
      return `<div class="audit-item" role="button" tabindex="0" data-act="go-audit" data-id="${d.id}">
        <span>${label} · vs ${esc(d.opponent || 'Adversário')}</span>
        <span><b>Placar: ${d.home_score}</b> · Ficha: ${d.golsFicha}</span>
      </div>`;
    }).join('');

    banner.innerHTML = `<div class="audit-banner">
      <div class="audit-title">⚠️ ${divergencias.length} jogo(s) com gols da ficha técnica diferentes do placar:</div>
      ${itemsHtml}
    </div>`;
  }catch(e){
    banner.innerHTML = '';
  }
}

async function goToMatchAudit(matchId){
  if(!expandedMatches[matchId]) await toggleMatch(matchId);
  const card = $(`match-card-${matchId}`);
  if(card) card.scrollIntoView({behavior:'smooth', block:'start'});
}

function matchCardHtml(m){
  const dt = new Date(m.date + 'T12:00:00');
  const dateLabel = dt.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
  const status = m.is_folga ? 'Folga' : m.is_open ? 'Data disponível' : (m.opponent || 'Sem adversário');
  const scoreLabel = (m.home_score !== null && m.away_score !== null) ? ` · ${m.home_score}x${m.away_score}` : '';
  const isOpen = !!expandedMatches[m.id];
  return `<div class="match-card" id="match-card-${m.id}">
    <div class="match-header" id="mh-${m.id}" role="button" tabindex="0" aria-expanded="${isOpen}" aria-controls="body-${m.id}" data-act="toggle" data-id="${m.id}">
      <span class="date-box">${dateLabel}</span>
      <div class="info">
        <div class="opp">${esc(status)}${scoreLabel}</div>
        <div class="status">Toque para editar e ver a ficha técnica</div>
      </div>
      <span class="chev ${isOpen?'open':''}" id="chev-${m.id}">▾</span>
    </div>
    <div class="match-body ${isOpen?'open':''}" id="body-${m.id}">
      ${isOpen ? matchEditPanelHtml(m) : ''}
    </div>
  </div>`;
}

function matchEditPanelHtml(m){
  return `
    <div data-sujo id="medit-${m.id}">
    <label for="opp-${m.id}">Adversário</label>
    <input type="text" id="opp-${m.id}" maxlength="80" value="${esc(m.opponent||'')}">
    <div class="score-inline score-gap">
      <div><label for="home-${m.id}" class="label-tight">Gols Inter</label><input type="number" id="home-${m.id}" min="0" max="99" value="${m.home_score ?? ''}"></div>
      <div><label for="away-${m.id}" class="label-tight">Gols advers.</label><input type="number" id="away-${m.id}" min="0" max="99" value="${m.away_score ?? ''}"></div>
    </div>
    <div class="checkbox-row"><input type="checkbox" id="open-${m.id}" ${m.is_open?'checked':''}> <label for="open-${m.id}" class="label-inline">Disponível pra marcar</label></div>
    <div class="checkbox-row"><input type="checkbox" id="folga-${m.id}" ${m.is_folga?'checked':''}> <label for="folga-${m.id}" class="label-inline">Folga</label></div>
    <label for="note-${m.id}">Observação</label>
    <input type="text" id="note-${m.id}" maxlength="200" value="${esc(m.note||'')}">
    <div class="row-actions">
      <button class="btn btn-ouro btn-sm" data-act="save-match" data-id="${m.id}">Salvar jogo</button>
      <button class="btn btn-vermelho btn-sm" data-act="delete-match" data-id="${m.id}">Excluir jogo</button>
    </div>
    <div id="matchMsg-${m.id}" aria-live="polite"></div>
    </div>

    <div class="lineup-block">
      <div class="lineup-block-title">⚽ Ficha técnica (escalação)</div>
      <div id="lineupList-${m.id}" class="loading">Carregando escalação...</div>
    </div>
  `;
}

async function toggleMatch(id){
  const wasOpen = !!expandedMatches[id];
  expandedMatches[id] = !wasOpen;
  $(`chev-${id}`).classList.toggle('open', !wasOpen);
  const header = $(`mh-${id}`);
  if(header) header.setAttribute('aria-expanded', String(!wasOpen));
  const body = $(`body-${id}`);
  body.classList.toggle('open', !wasOpen);

  if(!wasOpen){
    const m = MATCHES_CACHE.find(x => x.id === id);
    body.innerHTML = matchEditPanelHtml(m);
    await loadLineup(id);
  } else {
    body.innerHTML = '';
  }
}

/* Lê e valida os campos do jogo; prefixo '' = formulário de novo jogo, senão o id do jogo */
function lerJogo(ids){
  return {
    opponent: lerTexto(ids.opp, 'Adversário', 80) || null,
    home_score: lerInt(ids.home, 'Gols Inter', { max: 99 }),
    away_score: lerInt(ids.away, 'Gols do adversário', { max: 99 }),
    is_open: $(ids.open).checked,
    is_folga: $(ids.folga).checked,
    note: lerTexto(ids.note, 'Observação', 200) || null,
  };
}

async function addMatch(btn){
  const msgEl = $('matchAddMsg');
  const r = await runAction(btn, msgEl, async () => {
    const date = $('newDate').value;
    if(!date) throw validacao('Escolha uma data.');
    const body = { date, ...lerJogo({ opp:'newOpp', home:'newHome', away:'newAway', open:'newOpen', folga:'newFolga', note:'newNote' }) };
    await api('matches', { method: 'POST', body, headers: { Prefer: 'return=representation' } });
  }, { erro: 'Erro ao adicionar. Confira se você está logado' });
  if(!r.ok) return;
  msgEl.innerHTML = '<p class="success-msg">Jogo adicionado!</p>';
  ['newDate','newOpp','newHome','newAway','newNote'].forEach(id => { $(id).value = ''; });
  $('newOpen').checked = false;
  $('newFolga').checked = false;
  loadMatches();
}

async function saveMatch(id, btn){
  const msgEl = $(`matchMsg-${id}`);
  const r = await runAction(btn, msgEl, async () => {
    const body = lerJogo({ opp:`opp-${id}`, home:`home-${id}`, away:`away-${id}`, open:`open-${id}`, folga:`folga-${id}`, note:`note-${id}` });
    await api(`matches?id=eq.${Number(id)}`, { method: 'PATCH', body, headers: { Prefer: 'return=representation' } });
  }, { ok: 'Salvo!', erro: 'Erro ao salvar' });
  if(r.ok) limparAlterado($(`medit-${id}`));
}

async function deleteMatch(id){
  if(!await confirmar('Excluir jogo?', '<p>Excluir este jogo <b>e toda a ficha técnica dele</b> da agenda?</p><p>Essa ação não pode ser desfeita.</p>', 'Excluir')) return;
  try{
    await api(`matches?id=eq.${Number(id)}`, { method: 'DELETE' });
    loadMatches();
  }catch(e){
    if(!e.expirada) avisar('Não foi possível excluir', erroTexto(e, 'Erro ao excluir'));
  }
}

/* ---------- FICHA TÉCNICA (escalação por jogo) ---------- */
async function loadLineup(matchId){
  const el = $(`lineupList-${matchId}`);
  if(!el) return;
  el.innerHTML = '<p class="loading">Carregando escalação...</p>';
  try{
    const rows = await restAll(`lineup_entries?match_id=eq.${Number(matchId)}&select=*&order=shirt_number.asc,id.asc`);
    el.innerHTML = rows.map(p => lineupRowHtml(matchId, p)).join('') + lineupAddRowHtml(matchId);
  }catch(e){
    if(!e.expirada) el.innerHTML = `<p class="error-msg">${esc(erroTexto(e, 'Erro ao carregar escalação'))}</p>`;
  }
}

function lineupRowHtml(matchId, p){
  return `<div class="lineup-row" id="lineup-${p.id}" data-sujo>
    <input type="number" id="lnum-${p.id}" min="0" max="999" value="${p.shirt_number ?? ''}" placeholder="Nº" aria-label="Número da camisa">
    <input type="text" id="lpos-${p.id}" maxlength="20" value="${esc(p.position||'')}" placeholder="Posição" aria-label="Posição">
    <input type="text" class="grid-full" id="lname-${p.id}" list="playerRosterList" maxlength="60" value="${esc(p.player_name||'')}" placeholder="Nome do jogador" aria-label="Nome do jogador" data-autofill>
    <div class="stat-inputs">
      <div><label for="lgols-${p.id}">Gols</label><input type="number" id="lgols-${p.id}" min="0" max="50" value="${p.gols ?? 0}"></div>
      <div><label for="lassist-${p.id}">Assist.</label><input type="number" id="lassist-${p.id}" min="0" max="50" value="${p.assistencias ?? 0}"></div>
      <div><label for="lam-${p.id}">Amarelo</label><input type="number" id="lam-${p.id}" min="0" max="10" value="${p.amarelo ?? 0}"></div>
      <div><label for="lve-${p.id}">Vermelho</label><input type="number" id="lve-${p.id}" min="0" max="10" value="${p.vermelho ?? 0}"></div>
    </div>
    <div class="mvp-row"><input type="checkbox" id="lmvp-${p.id}" ${p.mvp?'checked':''}> <label for="lmvp-${p.id}" class="label-inline">MVP da partida</label></div>
    <div class="row-actions">
      <button class="btn btn-ouro btn-sm" data-act="save-lineup" data-match="${matchId}" data-row="${p.id}">Salvar</button>
      <button class="btn btn-vermelho btn-sm" data-act="delete-lineup" data-match="${matchId}" data-row="${p.id}">Remover</button>
    </div>
    <div id="lineupMsg-${p.id}" aria-live="polite"></div>
  </div>`;
}

function lineupAddRowHtml(matchId){
  return `<div class="lineup-row lineup-add" id="lineup-new-${matchId}" data-sujo>
    <input type="number" id="newlnum-${matchId}" min="0" max="999" placeholder="Nº" aria-label="Número da camisa">
    <input type="text" id="newlpos-${matchId}" maxlength="20" placeholder="Posição" aria-label="Posição">
    <input type="text" class="grid-full" id="newlname-${matchId}" list="playerRosterList" maxlength="60" placeholder="Nome do jogador" aria-label="Nome do jogador" data-autofill>
    <div class="stat-inputs">
      <div><label for="newlgols-${matchId}">Gols</label><input type="number" id="newlgols-${matchId}" min="0" max="50" value="0"></div>
      <div><label for="newlassist-${matchId}">Assist.</label><input type="number" id="newlassist-${matchId}" min="0" max="50" value="0"></div>
      <div><label for="newlam-${matchId}">Amarelo</label><input type="number" id="newlam-${matchId}" min="0" max="10" value="0"></div>
      <div><label for="newlve-${matchId}">Vermelho</label><input type="number" id="newlve-${matchId}" min="0" max="10" value="0"></div>
    </div>
    <div class="mvp-row"><input type="checkbox" id="newlmvp-${matchId}"> <label for="newlmvp-${matchId}" class="label-inline">MVP da partida</label></div>
    <div class="row-actions">
      <button class="btn btn-ouro btn-sm" data-act="add-lineup" data-match="${matchId}">+ Adicionar jogador a esta ficha</button>
    </div>
    <div id="lineupAddMsg-${matchId}" aria-live="polite"></div>
  </div>`;
}

/* Lê e valida uma linha da ficha. p = prefixo dos ids ('l' com sufixo -ID, 'newl' com -MATCH) */
function lerFicha(p, sufixo){
  const nomeDigitado = lerTexto(`${p}name-${sufixo}`, 'Nome do jogador', 60);
  const achado = findRosterByName(nomeDigitado);
  return {
    shirt_number: lerInt(`${p}num-${sufixo}`, 'Camisa', { max: 999 }),
    position: lerTexto(`${p}pos-${sufixo}`, 'Posição', 20) || null,
    player_name: (achado || {}).name || nomeDigitado,
    roster_id: (achado || {}).id ?? null,
    gols: lerInt(`${p}gols-${sufixo}`, 'Gols', { max: 50, vazio: 0 }),
    assistencias: lerInt(`${p}assist-${sufixo}`, 'Assistências', { max: 50, vazio: 0 }),
    amarelo: lerInt(`${p}am-${sufixo}`, 'Amarelos', { max: 10, vazio: 0 }),
    vermelho: lerInt(`${p}ve-${sufixo}`, 'Vermelhos', { max: 10, vazio: 0 }),
    mvp: $(`${p}mvp-${sufixo}`).checked,
  };
}

async function addLineupRow(matchId, btn){
  const msgEl = $(`lineupAddMsg-${matchId}`);
  const r = await runAction(btn, msgEl, async () => {
    const body = { match_id: Number(matchId), ...lerFicha('newl', matchId) };
    if(!body.player_name) throw validacao('Digite o nome do jogador.');
    await api('lineup_entries', { method: 'POST', body, headers: { Prefer: 'return=representation' } });
  }, { erro: 'Erro ao adicionar' });
  if(r.ok) loadLineup(matchId);
}

async function saveLineupRow(matchId, rowId, btn){
  const msgEl = $(`lineupMsg-${rowId}`);
  const r = await runAction(btn, msgEl, async () => {
    const body = lerFicha('l', rowId);
    if(!body.player_name) throw validacao('Digite o nome do jogador.');
    await api(`lineup_entries?id=eq.${Number(rowId)}`, { method: 'PATCH', body, headers: { Prefer: 'return=representation' } });
  }, { ok: 'Salvo!', erro: 'Erro ao salvar' });
  if(r.ok) limparAlterado($(`lineup-${rowId}`));
}

async function deleteLineupRow(matchId, rowId){
  if(!await confirmar('Remover da ficha?', '<p>Remover este jogador da ficha técnica deste jogo?</p>', 'Remover')) return;
  try{
    await api(`lineup_entries?id=eq.${Number(rowId)}`, { method: 'DELETE' });
    loadLineup(matchId);
  }catch(e){
    if(!e.expirada) avisar('Não foi possível remover', erroTexto(e, 'Erro ao excluir'));
  }
}

/* Acha o jogador do elenco pelo nome digitado (ignora maiúsculas e espaços nas pontas).
   Só devolve se houver exatamente um; nome ambíguo ou inexistente = sem vínculo. */
function findRosterByName(name){
  const k = String(name || '').trim().toLowerCase();
  if(!k) return null;
  const hits = PLAYER_ROSTER.filter(p => String(p.name || '').trim().toLowerCase() === k);
  return hits.length === 1 ? hits[0] : null;
}

function autofillPosition(nameInput){
  const posInput = nameInput.previousElementSibling;
  const found = PLAYER_ROSTER.find(p => p.name === nameInput.value);
  if(found && posInput && !posInput.value) posInput.value = found.position || '';
}

async function loadPlayerRoster(){
  try{ PLAYER_ROSTER = await api('roster?select=id,name,position&order=name.asc'); }
  catch(e){ PLAYER_ROSTER = []; }
  $('playerRosterList').innerHTML = PLAYER_ROSTER.map(p => `<option value="${esc(p.name)}">`).join('');
}

/* ---------- eventos ---------- */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if(!b) return;
  const act = b.dataset.act;
  if(act === 'toggle') toggleMatch(Number(b.dataset.id));
  else if(act === 'go-audit') goToMatchAudit(Number(b.dataset.id));
  else if(act === 'add-match') addMatch(b);
  else if(act === 'save-match') saveMatch(Number(b.dataset.id), b);
  else if(act === 'delete-match') deleteMatch(Number(b.dataset.id));
  else if(act === 'save-lineup') saveLineupRow(Number(b.dataset.match), Number(b.dataset.row), b);
  else if(act === 'delete-lineup') deleteLineupRow(Number(b.dataset.match), Number(b.dataset.row));
  else if(act === 'add-lineup') addLineupRow(Number(b.dataset.match), b);
});
document.addEventListener('change', (e) => {
  if(e.target.matches('input[data-autofill]')) autofillPosition(e.target);
});

/* ---------- INIT ---------- */
if(accessToken) showMain();
