/* Admin: elenco e nomes das fichas. Requer config.js, admin-common.js e admin-api.js. Sem handlers inline (data-act). */
let ROSTER_CACHE = [];
const $ = (id) => document.getElementById(id);

async function onAdminReady(){
  await loadClaims();
  await loadRoster();
  await loadLineupNames();
}

/* ---------- PEDIDOS DE VÍNCULO (jogador pede, admin aprova) ---------- */
let CLAIMS = [];
async function loadClaims(){
  const el = $('claimsList');
  try{
    CLAIMS = await api('roster_claims?status=eq.pendente&select=id,email,created_at,roster_id,roster(name)&order=created_at.asc');
    $('claimsCount').textContent = CLAIMS.length;
    if(!CLAIMS.length){ el.className = ''; el.innerHTML = '<p class="muted-note">Nenhum pedido aguardando.</p>'; return; }
    el.className = '';
    el.innerHTML = CLAIMS.map(c => `<div class="player-item" id="claim-${c.id}">
      <div class="info">
        <div><b>${esc(c.roster ? c.roster.name : '?')}</b> <span style="color:#5c5646; font-size:12.5px;">pedido por ${esc(c.email || 'e-mail não informado')} em ${esc(new Date(c.created_at).toLocaleString('pt-BR'))}</span></div>
        <div class="row-actions" style="margin-top:8px;">
          <button class="btn btn-ouro btn-sm" data-act="claim-ok" data-id="${c.id}">Aprovar</button>
          <button class="btn btn-outline-dark btn-sm" data-act="claim-no" data-id="${c.id}">Recusar</button>
        </div>
        <div id="claimmsg-${c.id}"></div>
      </div>
    </div>`).join('');
  }catch(e){
    if(e.expirada) return;
    $('claimsCount').textContent = '?';
    el.className = '';
    el.innerHTML = (e.status === 404 || e.status === 400)
      ? '<p class="muted-note">A migração do vínculo com aprovação ainda não foi aplicada no banco (supabase/v2/003-vinculo-aprovado.sql).</p>'
      : '<p class="error-msg">Erro ao carregar os pedidos.</p>';
  }
}

async function decidirPedido(id, aprovar){
  const c = CLAIMS.find(x => x.id === id);
  const nome = c && c.roster ? c.roster.name : 'esse nome';
  const quem = c && c.email ? c.email : 'essa conta';
  const corpo = aprovar
    ? `<p>Vincular <b>${esc(quem)}</b> ao nome <b>${esc(nome)}</b>?</p><p>Essa pessoa passa a poder votar no craque das partidas. Outros pedidos pelo mesmo nome serão recusados. Dá para desvincular depois.</p>`
    : `<p>Recusar o pedido de <b>${esc(quem)}</b> para o nome <b>${esc(nome)}</b>?</p><p>A pessoa vê que não foi aprovado e pode pedir de novo.</p>`;
  if(!await confirmar(aprovar ? 'Aprovar vínculo?' : 'Recusar pedido?', corpo, aprovar ? 'Aprovar' : 'Recusar')) return;
  const r = await runAction(null, $(`claimmsg-${id}`), () => rpc(aprovar ? 'aprovar_vinculo' : 'recusar_vinculo', { p_claim_id: id }),
    { erro: aprovar ? 'Erro ao aprovar' : 'Erro ao recusar' });
  if(r.ok){ await loadClaims(); await loadRoster(); }
}

/* ---------- NOMES DAS FICHAS TÉCNICAS (unificação) ---------- */
let NAMES_CACHE = [];
let NAMES_FLASH = null; // { name, ok, text }: resultado da última unificação, mostrado após recarregar

const normName = s => String(s ?? '').trim().toLowerCase();

/** Busca todas as escalações em páginas de 1000 (limite do PostgREST). */
const fetchAllLineupRows = () => restAll('lineup_entries?select=match_id,player_name,roster_id,gols,assistencias&order=id.asc');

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
    if(!e.expirada) el.innerHTML = '<p class="error-msg">Erro ao carregar os nomes das fichas.</p>';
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
          <button class="btn btn-ouro btn-sm" data-act="merge" data-i="${i}">Unificar</button>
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

  const corpo = `<p>Vincular as fichas de "<b>${esc(item.name)}</b>" ao jogador "<b>${esc(alvo.name)}</b>" do elenco?</p>
    <p>Depois disso, "${esc(alvo.name)}" soma ${gols} gol${gols===1?'':'s'} e ${assist} assistência${assist===1?'':'s'} nas fichas ligadas.</p>
    <p>O nome original continua guardado nas fichas (${item.jogos} jogo(s)); só passa a contar como "${esc(alvo.name)}" nos números.</p>`;
  if(!await confirmar('Unificar nomes?', corpo, 'Unificar')) return;

  msgEl.innerHTML = '<p class="loading loading-sm">Vinculando...</p>';
  try{
    const n = await rpc('vincular_nome_ao_elenco', { p_nome: item.name, p_roster_id: alvo.id });
    // a função devolve quantas fichas mudaram; 0 = o banco (RLS) não deixou alterar nada
    if(typeof n === 'number' && n === 0){
      msgEl.innerHTML = '<p class="error-msg">Nenhuma ficha foi alterada. Sua conta tem permissão de admin para editar escalações?</p>';
      return;
    }
    NAMES_FLASH = { name: item.name, ok: true,
      text: typeof n === 'number' ? `${n} ficha${n===1?'':'s'} vinculada${n===1?'':'s'} a ${alvo.name}.` : `Vinculado a ${alvo.name}.` };
    await loadLineupNames();
  }catch(e){
    if(e.expirada) return;
    msgEl.innerHTML = `<p class="error-msg">${esc(e.rede ? e.message : 'Erro ao vincular. Veja se o SQL da fase 3b foi rodado no Supabase.')}</p>`;
  }
}

async function loadRoster(){
  const el = document.getElementById('rosterList');
  el.innerHTML = '<p class="loading">Carregando...</p>';
  try{
    ROSTER_CACHE = await api('roster?select=id,name,position,status,user_id&order=name.asc');
    renderRoster();
    // se a seção de nomes já foi carregada, revalida as marcações "no elenco / fora"
    if(NAMES_CACHE.length) loadLineupNames();
  }catch(e){
    if(!e.expirada) el.innerHTML = '<p class="error-msg">Erro ao carregar o elenco.</p>';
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
  return `<div class="player-item" id="player-${p.id}" data-sujo>
    <div class="info">
      <input type="text" id="pname-${p.id}" aria-label="Nome do jogador" maxlength="60" value="${esc(p.name||'')}">
      <input type="text" id="ppos-${p.id}" aria-label="Posição do jogador" maxlength="20" value="${esc(p.position||'')}" placeholder="Posição">
      <div class="row-actions" style="margin-top:8px;">
        <button class="btn btn-ouro btn-sm" data-act="save-player" data-id="${p.id}">Salvar</button>
        <button class="btn btn-vermelho btn-sm" data-act="delete-player" data-id="${p.id}">Remover</button>
        ${p.status ? `<span class="status-tag">${esc(p.status)}</span>` : ''}
      </div>
      <div class="link-row">
        ${vinculado
          ? `<span class="link-tag linked">🔗 Conta vinculada</span>
             <button class="btn btn-outline-dark btn-sm" data-act="unlink" data-id="${p.id}">Desvincular</button>`
          : `<span class="link-tag free">Sem conta vinculada</span>`}
      </div>
      <div id="msg-${p.id}"></div>
    </div>
  </div>`;
}

async function unlinkAccount(id){
  const p = ROSTER_CACHE.find(r => r.id === id);
  const nome = p ? p.name : 'esse jogador';
  const corpo = `<p>Desvincular a conta de login de "<b>${esc(nome)}</b>"?</p>
    <p>Use isso quando alguém se cadastrou no nome errado. Depois de desvincular:</p>
    <ul><li>o nome fica livre pra pessoa certa escolher;</li><li>quem estava vinculado volta a escolher o nome dele.</li></ul>
    <p>Os votos já dados não são apagados.</p>`;
  if(!await confirmar('Desvincular conta?', corpo, 'Desvincular')) return;
  const r = await runAction(null, document.getElementById(`msg-${id}`), () =>
    api(`roster?id=eq.${Number(id)}`, { method: 'PATCH', body: { user_id: null }, headers: { Prefer: 'return=representation' } }), { erro: 'Erro ao desvincular' });
  if(r.ok) loadRoster();
}

async function addPlayer(btn){
  const msgEl = document.getElementById('addMsg');
  const r = await runAction(btn, msgEl, async () => {
    const name = lerTexto('newName', 'Nome', 60);
    if(!name) throw validacao('Digite o nome do jogador.');
    const body = { name, position: lerTexto('newPosition', 'Posição', 20) || null, status: document.getElementById('newStatus').value || null };
    await api('roster', { method: 'POST', body, headers: { Prefer: 'return=representation' } });
  }, { ok: 'Jogador adicionado ao elenco!', erro: 'Erro ao adicionar' });
  if(!r.ok) return;
  document.getElementById('newName').value = '';
  document.getElementById('newPosition').value = '';
  document.getElementById('newStatus').value = '';
  limparAlterado(document.getElementById('addCard'));
  loadRoster();
}

async function savePlayer(id, btn){
  const msgEl = document.getElementById(`msg-${id}`);
  const r = await runAction(btn, msgEl, async () => {
    const name = lerTexto(`pname-${id}`, 'Nome', 60);
    if(!name) throw validacao('O nome não pode ficar vazio.');
    const body = { name, position: lerTexto(`ppos-${id}`, 'Posição', 20) || null };
    await api(`roster?id=eq.${Number(id)}`, { method: 'PATCH', body, headers: { Prefer: 'return=representation' } });
  }, { ok: 'Salvo!', erro: 'Erro ao salvar' });
  if(r.ok) limparAlterado(document.getElementById(`player-${id}`));
}

async function deletePlayer(id){
  if(!await confirmar('Remover do elenco?', '<p>Remover este jogador do elenco?</p><p>Isso não apaga o histórico de fichas técnicas já lançadas.</p>', 'Remover')) return;
  try{
    await api(`roster?id=eq.${Number(id)}`, { method: 'DELETE' });
    loadRoster();
  }catch(e){
    if(!e.expirada) avisar('Não foi possível remover', erroTexto(e, 'Erro ao excluir'));
  }
}

/* ---------- eventos ---------- */
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if(!b) return;
  const act = b.dataset.act;
  if(act === 'merge') mergeName(Number(b.dataset.i));
  else if(act === 'save-player') savePlayer(Number(b.dataset.id), b);
  else if(act === 'delete-player') deletePlayer(Number(b.dataset.id));
  else if(act === 'unlink') unlinkAccount(Number(b.dataset.id));
  else if(act === 'claim-ok') decidirPedido(Number(b.dataset.id), true);
  else if(act === 'claim-no') decidirPedido(Number(b.dataset.id), false);
  else if(act === 'add-player') addPlayer(b);
});
document.getElementById('searchBox').addEventListener('input', renderRoster);

/* ---------- INIT ---------- */
if(accessToken){
  showMain();
}
