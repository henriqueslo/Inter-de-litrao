let PLAYER_ROSTER = []; // vem da tabela 'roster' no Supabase
let MATCHES_CACHE = [];
const expandedMatches = {}; // match_id -> bool

async function onAdminReady(){
  await loadMatches();
}

/* ---------- JOGOS ---------- */
async function loadMatches(){
  const el = document.getElementById('matchesList');
  el.innerHTML = '<p class="loading">Carregando...</p>';
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/matches?select=*&order=date.desc`, { headers: authHeaders() });
    if(res.status === 401){ doLogout(); return; }
    MATCHES_CACHE = await okJson(res);
    if(MATCHES_CACHE.length === 0){ el.innerHTML = '<p class="loading">Nenhum jogo cadastrado.</p>'; return; }
    el.innerHTML = MATCHES_CACHE.map(m => matchCardHtml(m)).join('');
    runAudit();
  }catch(e){
    el.innerHTML = '<p class="error-msg">Erro ao carregar jogos.</p>';
  }
}

async function runAudit(){
  const banner = document.getElementById('auditBanner');
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lineup_entries?select=match_id,gols`, { headers: authHeaders() });
    const rows = await okJson(res);
    const golsPorJogo = {};
    rows.forEach(r=>{
      golsPorJogo[r.match_id] = (golsPorJogo[r.match_id] || 0) + (r.gols || 0);
    });

    const divergencias = [];
    MATCHES_CACHE.forEach(m=>{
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

    const itemsHtml = divergencias.map(d=>{
      const dt = new Date(d.date + 'T12:00:00');
      const label = dt.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
      return `<div class="audit-item" role="button" tabindex="0" onclick="goToMatchAudit(${d.id})">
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
  if(!expandedMatches[matchId]){
    await toggleMatch(matchId);
  }
  const card = document.getElementById(`match-card-${matchId}`);
  if(card) card.scrollIntoView({behavior:'smooth', block:'start'});
}

function matchCardHtml(m){
  const dt = new Date(m.date + 'T12:00:00');
  const dateLabel = dt.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
  const status = m.is_folga ? 'Folga' : m.is_open ? 'Data disponível' : (m.opponent || 'Sem adversário');
  const scoreLabel = (m.home_score !== null && m.away_score !== null) ? ` · ${m.home_score}x${m.away_score}` : '';
  const isOpen = !!expandedMatches[m.id];
  return `<div class="match-card" id="match-card-${m.id}">
    <div class="match-header" id="mh-${m.id}" role="button" tabindex="0" aria-expanded="${isOpen}" aria-controls="body-${m.id}" onclick="toggleMatch(${m.id})">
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
    <label for="opp-${m.id}">Adversário</label>
    <input type="text" id="opp-${m.id}" value="${esc(m.opponent||'')}">
    <div class="score-inline" style="margin-top:10px;">
      <div><label for="home-${m.id}" style="margin:0 0 4px;">Gols Inter</label><input type="number" id="home-${m.id}" value="${m.home_score ?? ''}"></div>
      <div><label for="away-${m.id}" style="margin:0 0 4px;">Gols advers.</label><input type="number" id="away-${m.id}" value="${m.away_score ?? ''}"></div>
    </div>
    <div class="checkbox-row"><input type="checkbox" id="open-${m.id}" ${m.is_open?'checked':''}> <label for="open-${m.id}" style="margin:0;">Disponível pra marcar</label></div>
    <div class="checkbox-row"><input type="checkbox" id="folga-${m.id}" ${m.is_folga?'checked':''}> <label for="folga-${m.id}" style="margin:0;">Folga</label></div>
    <label for="note-${m.id}">Observação</label>
    <input type="text" id="note-${m.id}" value="${esc(m.note||'')}">
    <div class="row-actions">
      <button class="btn btn-ouro btn-sm" onclick="saveMatch(${m.id})">Salvar jogo</button>
      <button class="btn btn-vermelho btn-sm" onclick="deleteMatch(${m.id})">Excluir jogo</button>
    </div>
    <div id="matchMsg-${m.id}" aria-live="polite"></div>

    <div class="lineup-block">
      <div class="lineup-block-title">⚽ Ficha técnica (escalação)</div>
      <div id="lineupList-${m.id}" class="loading">Carregando escalação...</div>
    </div>
  `;
}

async function toggleMatch(id){
  const wasOpen = !!expandedMatches[id];
  expandedMatches[id] = !wasOpen;
  const chev = document.getElementById(`chev-${id}`);
  const body = document.getElementById(`body-${id}`);
  chev.classList.toggle('open', !wasOpen);
  const header = document.getElementById(`mh-${id}`);
  if(header) header.setAttribute('aria-expanded', String(!wasOpen));
  body.classList.toggle('open', !wasOpen);

  if(!wasOpen){
    const m = MATCHES_CACHE.find(x => x.id === id);
    body.innerHTML = matchEditPanelHtml(m);
    await loadLineup(id);
  } else {
    body.innerHTML = '';
  }
}

async function addMatch(){
  const msgEl = document.getElementById('matchAddMsg');
  const date = document.getElementById('newDate').value;
  if(!date){ msgEl.innerHTML = '<p class="error-msg">Escolha uma data.</p>'; return; }
  const body = {
    date,
    opponent: document.getElementById('newOpp').value.trim() || null,
    home_score: document.getElementById('newHome').value === '' ? null : Number(document.getElementById('newHome').value),
    away_score: document.getElementById('newAway').value === '' ? null : Number(document.getElementById('newAway').value),
    is_open: document.getElementById('newOpen').checked,
    is_folga: document.getElementById('newFolga').checked,
    note: document.getElementById('newNote').value.trim() || null
  };
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/matches`, {
      method: 'POST',
      headers: { ...authHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(body)
    });
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao adicionar. Confira se você está logado.</p>'; return; }
    msgEl.innerHTML = '<p class="success-msg">Jogo adicionado!</p>';
    ['newDate','newOpp','newHome','newAway','newNote'].forEach(id=>document.getElementById(id).value='');
    document.getElementById('newOpen').checked = false;
    document.getElementById('newFolga').checked = false;
    loadMatches();
  }catch(e){
    msgEl.innerHTML = '<p class="error-msg">Erro de conexão.</p>';
  }
}

async function saveMatch(id){
  const msgEl = document.getElementById(`matchMsg-${id}`);
  const body = {
    opponent: document.getElementById(`opp-${id}`).value.trim() || null,
    home_score: document.getElementById(`home-${id}`).value === '' ? null : Number(document.getElementById(`home-${id}`).value),
    away_score: document.getElementById(`away-${id}`).value === '' ? null : Number(document.getElementById(`away-${id}`).value),
    is_open: document.getElementById(`open-${id}`).checked,
    is_folga: document.getElementById(`folga-${id}`).checked,
    note: document.getElementById(`note-${id}`).value.trim() || null
  };
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/matches?id=eq.${id}`, {
      method: 'PATCH',
      headers: { ...authHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(body)
    });
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao salvar.</p>'; return; }
    msgEl.innerHTML = '<p class="success-msg">Salvo!</p>';
    setTimeout(()=>{ if(msgEl) msgEl.innerHTML=''; }, 2000);
  }catch(e){
    msgEl.innerHTML = '<p class="error-msg">Erro de conexão.</p>';
  }
}

async function deleteMatch(id){
  if(!confirm('Excluir este jogo (e toda a ficha técnica dele) da agenda?')) return;
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/matches?id=eq.${id}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    if(res.ok) loadMatches();
    else alert('Erro ao excluir.');
  }catch(e){
    alert('Erro de conexão.');
  }
}

/* ---------- FICHA TÉCNICA (escalação por jogo) ---------- */
async function loadLineup(matchId){
  const el = document.getElementById(`lineupList-${matchId}`);
  if(!el) return;
  el.innerHTML = '<p class="loading">Carregando escalação...</p>';
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lineup_entries?match_id=eq.${matchId}&select=*&order=shirt_number.asc`, { headers: authHeaders() });
    const rows = await okJson(res);
    el.innerHTML = rows.map(p => lineupRowHtml(matchId, p)).join('') + lineupAddRowHtml(matchId);
  }catch(e){
    el.innerHTML = '<p class="error-msg">Erro ao carregar escalação.</p>';
  }
}

function lineupRowHtml(matchId, p){
  return `<div class="lineup-row" id="lineup-${p.id}">
    <input type="number" id="lnum-${p.id}" value="${p.shirt_number ?? ''}" placeholder="Nº" aria-label="Número da camisa">
    <input type="text" id="lpos-${p.id}" value="${esc(p.position||'')}" placeholder="Posição" aria-label="Posição">
    <input type="text" class="grid-full" id="lname-${p.id}" list="playerRosterList" value="${esc(p.player_name||'')}" placeholder="Nome do jogador" aria-label="Nome do jogador" onchange="autofillPosition(this)">
    <div class="stat-inputs">
      <div><label for="lgols-${p.id}">Gols</label><input type="number" id="lgols-${p.id}" value="${p.gols ?? 0}"></div>
      <div><label for="lassist-${p.id}">Assist.</label><input type="number" id="lassist-${p.id}" value="${p.assistencias ?? 0}"></div>
      <div><label for="lam-${p.id}">Amarelo</label><input type="number" id="lam-${p.id}" value="${p.amarelo ?? 0}"></div>
      <div><label for="lve-${p.id}">Vermelho</label><input type="number" id="lve-${p.id}" value="${p.vermelho ?? 0}"></div>
    </div>
    <div class="mvp-row"><input type="checkbox" id="lmvp-${p.id}" ${p.mvp?'checked':''}> <label for="lmvp-${p.id}" style="margin:0;">MVP da partida</label></div>
    <div class="row-actions">
      <button class="btn btn-ouro btn-sm" onclick="saveLineupRow(${matchId}, ${p.id})">Salvar</button>
      <button class="btn btn-vermelho btn-sm" onclick="deleteLineupRow(${matchId}, ${p.id})">Remover</button>
    </div>
    <div id="lineupMsg-${p.id}" aria-live="polite"></div>
  </div>`;
}

function lineupAddRowHtml(matchId){
  return `<div class="lineup-row lineup-add" id="lineup-new-${matchId}">
    <input type="number" id="newlnum-${matchId}" placeholder="Nº" aria-label="Número da camisa">
    <input type="text" id="newlpos-${matchId}" placeholder="Posição" aria-label="Posição">
    <input type="text" class="grid-full" id="newlname-${matchId}" list="playerRosterList" placeholder="Nome do jogador" aria-label="Nome do jogador" onchange="autofillPosition(this)">
    <div class="stat-inputs">
      <div><label for="newlgols-${matchId}">Gols</label><input type="number" id="newlgols-${matchId}" value="0"></div>
      <div><label for="newlassist-${matchId}">Assist.</label><input type="number" id="newlassist-${matchId}" value="0"></div>
      <div><label for="newlam-${matchId}">Amarelo</label><input type="number" id="newlam-${matchId}" value="0"></div>
      <div><label for="newlve-${matchId}">Vermelho</label><input type="number" id="newlve-${matchId}" value="0"></div>
    </div>
    <div class="mvp-row"><input type="checkbox" id="newlmvp-${matchId}"> <label for="newlmvp-${matchId}" style="margin:0;">MVP da partida</label></div>
    <div class="row-actions">
      <button class="btn btn-ouro btn-sm" onclick="addLineupRow(${matchId})">+ Adicionar jogador a esta ficha</button>
    </div>
    <div id="lineupAddMsg-${matchId}" aria-live="polite"></div>
  </div>`;
}

async function addLineupRow(matchId){
  const msgEl = document.getElementById(`lineupAddMsg-${matchId}`);
  const name = document.getElementById(`newlname-${matchId}`).value.trim();
  if(!name){ msgEl.innerHTML = '<p class="error-msg">Digite o nome do jogador.</p>'; return; }
  const body = {
    match_id: matchId,
    shirt_number: document.getElementById(`newlnum-${matchId}`).value === '' ? null : Number(document.getElementById(`newlnum-${matchId}`).value),
    position: document.getElementById(`newlpos-${matchId}`).value.trim() || null,
    player_name: (findRosterByName(name) || {}).name || name,
    roster_id: (findRosterByName(name) || {}).id ?? null,
    gols: Number(document.getElementById(`newlgols-${matchId}`).value || 0),
    assistencias: Number(document.getElementById(`newlassist-${matchId}`).value || 0),
    amarelo: Number(document.getElementById(`newlam-${matchId}`).value || 0),
    vermelho: Number(document.getElementById(`newlve-${matchId}`).value || 0),
    mvp: document.getElementById(`newlmvp-${matchId}`).checked
  };
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lineup_entries`, {
      method: 'POST',
      headers: { ...authHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(body)
    });
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao adicionar.</p>'; return; }
    loadLineup(matchId);
  }catch(e){
    msgEl.innerHTML = '<p class="error-msg">Erro de conexão.</p>';
  }
}

async function saveLineupRow(matchId, rowId){
  const msgEl = document.getElementById(`lineupMsg-${rowId}`);
  const body = {
    shirt_number: document.getElementById(`lnum-${rowId}`).value === '' ? null : Number(document.getElementById(`lnum-${rowId}`).value),
    position: document.getElementById(`lpos-${rowId}`).value.trim() || null,
    player_name: (findRosterByName(document.getElementById(`lname-${rowId}`).value) || {}).name || document.getElementById(`lname-${rowId}`).value.trim(),
    roster_id: (findRosterByName(document.getElementById(`lname-${rowId}`).value) || {}).id ?? null,
    gols: Number(document.getElementById(`lgols-${rowId}`).value || 0),
    assistencias: Number(document.getElementById(`lassist-${rowId}`).value || 0),
    amarelo: Number(document.getElementById(`lam-${rowId}`).value || 0),
    vermelho: Number(document.getElementById(`lve-${rowId}`).value || 0),
    mvp: document.getElementById(`lmvp-${rowId}`).checked
  };
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lineup_entries?id=eq.${rowId}`, {
      method: 'PATCH',
      headers: { ...authHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(body)
    });
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao salvar.</p>'; return; }
    msgEl.innerHTML = '<p class="success-msg">Salvo!</p>';
    setTimeout(()=>{ if(msgEl) msgEl.innerHTML=''; }, 2000);
  }catch(e){
    msgEl.innerHTML = '<p class="error-msg">Erro de conexão.</p>';
  }
}

async function deleteLineupRow(matchId, rowId){
  if(!confirm('Remover este jogador da ficha técnica deste jogo?')) return;
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lineup_entries?id=eq.${rowId}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    if(res.ok) loadLineup(matchId);
    else alert('Erro ao excluir.');
  }catch(e){
    alert('Erro de conexão.');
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
  if(found && posInput && !posInput.value){
    posInput.value = found.position;
  }
}

async function loadPlayerRoster(){
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/roster?select=id,name,position&order=name.asc`, { headers: authHeaders() });
    PLAYER_ROSTER = await okJson(res);
  }catch(e){
    PLAYER_ROSTER = [];
  }
  populatePlayerRoster();
}

function populatePlayerRoster(){
  const list = document.getElementById('playerRosterList');
  list.innerHTML = PLAYER_ROSTER.map(p => `<option value="${esc(p.name)}">`).join('');
}

/* ---------- INIT ---------- */
loadPlayerRoster();
if(accessToken){
  showMain();
}
