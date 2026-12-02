let ROSTER_CACHE = [];

async function onAdminReady(){
  await loadRoster();
  await loadLineupNames();
}

/* ---------- NOMES DAS FICHAS TÉCNICAS (unificação) ---------- */
let NAMES_CACHE = [];

async function loadLineupNames(){
  const el = document.getElementById('namesList');
  el.innerHTML = '<p class="loading">Carregando...</p>';
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/lineup_entries?select=match_id,player_name,roster_id,gols,assistencias`, { headers: authHeaders() });
    if(res.status === 401){ doLogout(); return; }
    const rows = await okJson(res);

    const agg = {};
    rows.forEach(r=>{
      const n = r.player_name;
      if(!agg[n]) agg[n] = { name:n, jogos:new Set(), gols:0, assist:0, rosterId:null };
      if(r.roster_id != null) agg[n].rosterId = r.roster_id;
      agg[n].jogos.add(r.match_id);
      agg[n].gols += r.gols || 0;
      agg[n].assist += r.assistencias || 0;
    });

    const rosterNames = new Set(ROSTER_CACHE.map(r => r.name));
    NAMES_CACHE = Object.values(agg)
      .map(a => ({ name:a.name, jogos:a.jogos.size, gols:a.gols, assist:a.assist, noElenco: rosterNames.has(a.name) || a.rosterId != null }))
      .sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));

    renderNamesList();
  }catch(e){
    el.innerHTML = '<p class="error-msg">Erro ao carregar os nomes das fichas.</p>';
  }
}

function renderNamesList(){
  const el = document.getElementById('namesList');
  if(NAMES_CACHE.length === 0){
    el.innerHTML = '<p class="loading">Nenhuma ficha técnica lançada ainda.</p>';
    return;
  }
  const foraDoElenco = NAMES_CACHE.filter(n => !n.noElenco).length;
  const aviso = foraDoElenco > 0
    ? `<p style="font-size:12.5px; color:#7a1f1f; background:#fdece9; border:1px dashed var(--vermelho); border-radius:8px; padding:9px 11px; margin-bottom:12px;">
         ⚠️ ${foraDoElenco} nome${foraDoElenco===1?'':'s'} não confere${foraDoElenco===1?'':'m'} com o elenco cadastrado.
         Pode ser jogador avulso (tudo certo) ou grafia diferente do mesmo jogador (aí vale unificar).
       </p>`
    : '';

  const opcoes = ROSTER_CACHE.map(r => `<option value="${esc(r.name||'')}">${esc(r.name)}</option>`).join('');

  el.innerHTML = aviso + NAMES_CACHE.map((n, i) => `
    <div class="player-item" id="name-${i}">
      <div class="info">
        <div style="font-weight:700; font-size:14px;">
          ${esc(n.name)}
          ${n.noElenco ? '<span class="link-tag linked" style="margin-left:6px;">no elenco</span>'
                       : '<span class="link-tag" style="margin-left:6px; background:#fdece9; color:#7a1f1f;">fora do elenco</span>'}
        </div>
        <div style="font-size:12px; color:#5c5646; margin:4px 0 8px;">
          ${n.jogos} jogo${n.jogos===1?'':'s'} · ${n.gols} gol${n.gols===1?'':'s'} · ${n.assist} assistência${n.assist===1?'':'s'}
        </div>
        <div style="display:flex; gap:6px; align-items:center; flex-wrap:wrap;">
          <select id="mergeTo-${i}" aria-label="Unificar ${esc(n.name)} com o jogador" style="flex:1; min-width:150px;">
            <option value="">Unificar com...</option>
            ${opcoes}
          </select>
          <button class="btn btn-ouro btn-sm" onclick="mergeName(${i})">Unificar</button>
        </div>
        <div id="nameMsg-${i}" aria-live="polite"></div>
      </div>
    </div>
  `).join('');
}

async function mergeName(i){
  const item = NAMES_CACHE[i];
  const destino = document.getElementById(`mergeTo-${i}`).value;
  const msgEl = document.getElementById(`nameMsg-${i}`);
  if(!destino){ msgEl.innerHTML = '<p class="error-msg">Escolha o jogador de destino.</p>'; return; }
  if(destino === item.name){ msgEl.innerHTML = '<p class="error-msg">Escolha um nome diferente.</p>'; return; }

  const destinoAtual = NAMES_CACHE.find(n => n.name === destino);
  const resumo = destinoAtual
    ? `\n\nDepois da unificação, "${destino}" fica com aproximadamente ${destinoAtual.gols + item.gols} gols e ${destinoAtual.assist + item.assist} assistências.`
    : `\n\n"${destino}" ainda não tem fichas — vai passar a ter ${item.gols} gols e ${item.assist} assistências.`;

  const alvo = ROSTER_CACHE.find(r => r.name === destino);
  if(!alvo){ msgEl.innerHTML = '<p class="error-msg">Jogador de destino não encontrado no elenco.</p>'; return; }

  if(!confirm(`Vincular as fichas de "${item.name}" ao jogador "${destino}" do elenco?${resumo}\n\nO nome original continua guardado nas fichas (${item.jogos} jogo(s)); só passa a contar como "${destino}" nos números.`)) return;

  msgEl.innerHTML = '<p class="loading" style="padding:4px;">Vinculando...</p>';
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/vincular_nome_ao_elenco`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ p_nome: item.name, p_roster_id: alvo.id })
    });
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao vincular.</p>'; return; }
    await loadLineupNames();
  }catch(e){
    msgEl.innerHTML = '<p class="error-msg">Erro de conexão.</p>';
  }
}

async function loadRoster(){
  const el = document.getElementById('rosterList');
  el.innerHTML = '<p class="loading">Carregando...</p>';
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/roster?select=*&order=name.asc`, { headers: authHeaders() });
    if(res.status === 401){ doLogout(); return; }
    ROSTER_CACHE = await okJson(res);
    renderRoster();
    // se a seção de nomes já foi carregada, revalida as marcações "no elenco / fora"
    if(NAMES_CACHE.length) loadLineupNames();
  }catch(e){
    el.innerHTML = '<p class="error-msg">Erro ao carregar o elenco.</p>';
  }
}

function renderRoster(){
  const el = document.getElementById('rosterList');
  const term = document.getElementById('searchBox').value.trim().toLowerCase();
  const filtered = term ? ROSTER_CACHE.filter(p => p.name.toLowerCase().includes(term)) : ROSTER_CACHE;
  document.getElementById('rosterCount').textContent = ROSTER_CACHE.length;
  if(filtered.length === 0){
    el.innerHTML = '<p class="loading">Nenhum jogador encontrado.</p>';
    return;
  }
  el.innerHTML = filtered.map(p => playerItemHtml(p)).join('');
}

function playerItemHtml(p){
  const vinculado = !!p.user_id;
  return `<div class="player-item" id="player-${p.id}">
    <div class="info">
      <input type="text" id="pname-${p.id}" aria-label="Nome do jogador" value="${esc(p.name||'')}">
      <input type="text" id="ppos-${p.id}" aria-label="Posição do jogador" value="${esc(p.position||'')}" placeholder="Posição">
      <div class="row-actions" style="margin-top:8px;">
        <button class="btn btn-ouro btn-sm" onclick="savePlayer(${p.id})">Salvar</button>
        <button class="btn btn-vermelho btn-sm" onclick="deletePlayer(${p.id})">Remover</button>
        ${p.status ? `<span class="status-tag">${esc(p.status)}</span>` : ''}
      </div>
      <div class="link-row">
        ${vinculado
          ? `<span class="link-tag linked">🔗 Conta vinculada</span>
             <button class="btn btn-outline btn-sm" onclick="unlinkAccount(${p.id})">Desvincular</button>`
          : `<span class="link-tag free">Sem conta vinculada</span>`}
      </div>
      <div id="msg-${p.id}"></div>
    </div>
  </div>`;
}

async function unlinkAccount(id){
  const p = ROSTER_CACHE.find(r => r.id === id);
  const nome = p ? p.name : 'esse jogador';
  if(!confirm(`Desvincular a conta de login de "${nome}"?\n\nUse isso quando alguém se cadastrou no nome errado. Depois de desvincular:\n• o nome fica livre pra pessoa certa escolher\n• quem estava vinculado volta a escolher o nome dele\n\nOs votos já dados não são apagados.`)) return;
  const msgEl = document.getElementById(`msg-${id}`);
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/roster?id=eq.${id}`, {
      method: 'PATCH',
      headers: { ...authHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify({ user_id: null })
    });
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao desvincular.</p>'; return; }
    loadRoster();
  }catch(e){
    msgEl.innerHTML = '<p class="error-msg">Erro de conexão.</p>';
  }
}

async function addPlayer(){
  const msgEl = document.getElementById('addMsg');
  const name = document.getElementById('newName').value.trim();
  if(!name){ msgEl.innerHTML = '<p class="error-msg">Digite o nome do jogador.</p>'; return; }
  const body = {
    name,
    position: document.getElementById('newPosition').value.trim() || null,
    status: document.getElementById('newStatus').value || null
  };
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/roster`, {
      method: 'POST',
      headers: { ...authHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(body)
    });
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao adicionar.</p>'; return; }
    msgEl.innerHTML = '<p class="success-msg">Jogador adicionado ao elenco!</p>';
    document.getElementById('newName').value = '';
    document.getElementById('newPosition').value = '';
    document.getElementById('newStatus').value = '';
    loadRoster();
  }catch(e){
    msgEl.innerHTML = '<p class="error-msg">Erro de conexão.</p>';
  }
}

async function savePlayer(id){
  const msgEl = document.getElementById(`msg-${id}`);
  const body = {
    name: document.getElementById(`pname-${id}`).value.trim(),
    position: document.getElementById(`ppos-${id}`).value.trim() || null
  };
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/roster?id=eq.${id}`, {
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

async function deletePlayer(id){
  if(!confirm('Remover este jogador do elenco? (Isso não apaga o histórico de fichas técnicas já lançadas.)')) return;
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/roster?id=eq.${id}`, {
      method: 'DELETE',
      headers: authHeaders()
    });
    if(res.ok) loadRoster();
    else alert('Erro ao excluir.');
  }catch(e){
    alert('Erro de conexão.');
  }
}

/* ---------- INIT ---------- */
if(accessToken){
  showMain();
}
