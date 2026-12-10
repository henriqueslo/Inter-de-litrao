let ROSTER_CACHE = [];

async function onAdminReady(){
  await loadRoster();
  await loadLineupNames();
}

/* ---------- NOMES DAS FICHAS TÉCNICAS (unificação) ---------- */
let NAMES_CACHE = [];
let NAMES_FLASH = null; // { name, ok, text }: resultado da última unificação, mostrado após recarregar

const normName = s => String(s ?? '').trim().toLowerCase();

/** Busca todas as escalações em páginas de 1000 (limite do PostgREST). */
async function fetchAllLineupRows(){
  const rows = [];
  for(let off = 0; ; off += 1000){
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/lineup_entries?select=match_id,player_name,roster_id,gols,assistencias&order=id.asc&limit=1000&offset=${off}`,
      { headers: authHeaders() }
    );
    if(res.status === 401) return null;
    const page = await okJson(res);
    rows.push(...page);
    if(page.length < 1000) return rows;
  }
}

/** Situação de um nome em relação ao elenco:
 *  linked  = todas as fichas ligadas a um jogador
 *  partial = só parte das fichas ligada
 *  same    = o nome é igual ao de alguém do elenco, mas as fichas NÃO estão ligadas (o ranking soma separado)
 *  free    = jogador avulso (fora do elenco) */
function nameStatus(entry){
  if(entry.linkedRows === entry.rows && entry.rosterIds.size === 1) return 'linked';
  if(entry.linkedRows > 0) return 'partial';
  return rosterMatchByName(entry.name) ? 'same' : 'free';
}

/** Jogador do elenco com o mesmo nome (ignora maiúsculas e espaços); só vale se for único. */
function rosterMatchByName(name){
  const found = ROSTER_CACHE.filter(r => normName(r.name) === normName(name));
  return found.length === 1 ? found[0] : null;
}

async function loadLineupNames(){
  const el = document.getElementById('namesList');
  el.innerHTML = '<p class="loading">Carregando...</p>';
  try{
    const rows = await fetchAllLineupRows();
    if(rows === null){ doLogout(); return; }

    const agg = new Map();
    for(const r of rows){
      const n = r.player_name;
      const e = agg.get(n) ?? { name:n, partidas:new Set(), gols:0, assist:0, rows:0, linkedRows:0, rosterIds:new Set() };
      e.rows++;
      if(r.roster_id != null){ e.linkedRows++; e.rosterIds.add(r.roster_id); }
      e.partidas.add(r.match_id);
      e.gols += r.gols || 0;
      e.assist += r.assistencias || 0;
      agg.set(n, e);
    }

    NAMES_CACHE = [...agg.values()]
      .map(e => {
        const status = nameStatus(e);
        const rosterId = e.rosterIds.size === 1 ? [...e.rosterIds][0] : null;
        return { name:e.name, jogos:e.partidas.size, gols:e.gols, assist:e.assist,
                 rows:e.rows, linkedRows:e.linkedRows, status, rosterId };
      })
      .sort((a,b) => a.name.localeCompare(b.name, 'pt-BR'));

    renderNamesList();
  }catch(e){
    el.innerHTML = '<p class="error-msg">Erro ao carregar os nomes das fichas.</p>';
  }
}

function nameTagHtml(n){
  const base = 'margin-left:6px;';
  if(n.status === 'linked'){
    const r = ROSTER_CACHE.find(x => x.id === n.rosterId);
    const label = r && normName(r.name) !== normName(n.name) ? `vinculado a ${esc(r.name)}` : 'no elenco';
    return `<span class="link-tag linked" style="${base}">${label}</span>`;
  }
  if(n.status === 'partial'){
    return `<span class="link-tag" style="${base} background:#fff3cd; color:#664d03;">só ${n.linkedRows} de ${n.rows} fichas vinculadas</span>`;
  }
  if(n.status === 'same'){
    return `<span class="link-tag" style="${base} background:#fff3cd; color:#664d03;">igual ao elenco, mas não vinculado</span>`;
  }
  return `<span class="link-tag" style="${base} background:#fdece9; color:#7a1f1f;">fora do elenco</span>`;
}

function renderNamesList(){
  const el = document.getElementById('namesList');
  if(NAMES_CACHE.length === 0){
    el.innerHTML = '<p class="loading">Nenhuma ficha técnica lançada ainda.</p>';
    return;
  }
  const precisaVincular = NAMES_CACHE.filter(n => n.status === 'same' || n.status === 'partial').length;
  const avulsos = NAMES_CACHE.filter(n => n.status === 'free').length;
  const avisos = [];
  if(precisaVincular > 0){
    avisos.push(`${precisaVincular} nome${precisaVincular===1?'':'s'} do elenco com fichas <b>sem vínculo</b>: o ranking soma essas fichas à parte (pode aparecer o mesmo jogador duas vezes). Clique em <b>Unificar</b> para ligar.`);
  }
  if(avulsos > 0){
    avisos.push(`${avulsos} nome${avulsos===1?'':'s'} fora do elenco. Pode ser jogador avulso (tudo certo) ou grafia diferente de alguém do elenco (aí vale unificar).`);
  }
  const aviso = avisos.length
    ? `<p style="font-size:12.5px; color:#7a1f1f; background:#fdece9; border:1px dashed var(--vermelho); border-radius:8px; padding:9px 11px; margin-bottom:12px;">${avisos.join('<br>')}</p>`
    : '';

  el.innerHTML = aviso + NAMES_CACHE.map((n, i) => {
    // já sugere o jogador certo: o ligado hoje ou o de nome igual
    const sugerido = n.rosterId ?? rosterMatchByName(n.name)?.id ?? '';
    const opcoes = ROSTER_CACHE.map(r =>
      `<option value="${r.id}" ${r.id === sugerido ? 'selected' : ''}>${esc(r.name)}</option>`).join('');
    const flash = NAMES_FLASH && NAMES_FLASH.name === n.name
      ? `<p class="${NAMES_FLASH.ok ? 'success-msg' : 'error-msg'}">${esc(NAMES_FLASH.text)}</p>` : '';
    return `
    <div class="player-item" id="name-${i}">
      <div class="info">
        <div style="font-weight:700; font-size:14px;">
          ${esc(n.name)}
          ${nameTagHtml(n)}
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
        <div id="nameMsg-${i}" aria-live="polite">${flash}</div>
      </div>
    </div>`;
  }).join('');
  NAMES_FLASH = null;
}

async function mergeName(i){
  const item = NAMES_CACHE[i];
  const destinoId = Number(document.getElementById(`mergeTo-${i}`).value);
  const msgEl = document.getElementById(`nameMsg-${i}`);
  if(!destinoId){ msgEl.innerHTML = '<p class="error-msg">Escolha o jogador de destino.</p>'; return; }

  const alvo = ROSTER_CACHE.find(r => r.id === destinoId);
  if(!alvo){ msgEl.innerHTML = '<p class="error-msg">Jogador de destino não encontrado no elenco.</p>'; return; }
  // só bloqueia se já está 100% ligado a esse mesmo jogador
  if(item.status === 'linked' && item.rosterId === alvo.id){
    msgEl.innerHTML = '<p class="error-msg">Essas fichas já estão vinculadas a esse jogador.</p>';
    return;
  }

  const jaTem = NAMES_CACHE.filter(n => n.rosterId === alvo.id && n.name !== item.name);
  const gols = jaTem.reduce((s,n) => s + n.gols, 0) + item.gols;
  const assist = jaTem.reduce((s,n) => s + n.assist, 0) + item.assist;
  const resumo = `\n\nDepois disso, "${alvo.name}" soma ${gols} gol${gols===1?'':'s'} e ${assist} assistência${assist===1?'':'s'} nas fichas ligadas.`;

  if(!confirm(`Vincular as fichas de "${item.name}" ao jogador "${alvo.name}" do elenco?${resumo}\n\nO nome original continua guardado nas fichas (${item.jogos} jogo(s)); só passa a contar como "${alvo.name}" nos números.`)) return;

  msgEl.innerHTML = '<p class="loading" style="padding:4px;">Vinculando...</p>';
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/vincular_nome_ao_elenco`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ p_nome: item.name, p_roster_id: alvo.id })
    });
    if(res.status === 401){ doLogout(); return; }
    if(!res.ok){ msgEl.innerHTML = '<p class="error-msg">Erro ao vincular. Veja se o SQL da fase 3b foi rodado no Supabase.</p>'; return; }
    // a função devolve quantas fichas mudaram; 0 = o banco (RLS) não deixou alterar nada
    const n = await res.json().catch(() => null);
    if(typeof n === 'number' && n === 0){
      msgEl.innerHTML = '<p class="error-msg">Nenhuma ficha foi alterada. Sua conta tem permissão de admin para editar escalações?</p>';
      return;
    }
    NAMES_FLASH = { name: item.name, ok: true,
      text: typeof n === 'number' ? `${n} ficha${n===1?'':'s'} vinculada${n===1?'':'s'} a ${alvo.name}.` : `Vinculado a ${alvo.name}.` };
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
