/* Admin: jogos e ficha técnica. Requer config.js, admin-common.js, admin-api.js, qualidade-logic.js e campo-logic.js. Sem handlers inline (delegação em data-act). */
let PLAYER_ROSTER = []; // vem da tabela 'roster' no Supabase
let MATCHES_CACHE = [];
let LINEUP_HIST = null; // todas as fichas (para sugerir camisa e repetir a escalação anterior)
let novoSeq = 0;        // ids provisórios das linhas ainda não salvas
const FICHAS = {};      // match_id -> estado da ficha em edição (formação, jogadores, removidos)
let PICK = null;        // alvo do seletor de jogador aberto
let STAT = null;        // jogador do pop-up de estatísticas aberto
const expandedMatches = {}; // match_id -> bool
const $ = (id) => document.getElementById(id);

async function onAdminReady(){
  await Promise.all([loadMatches(), loadPlayerRoster(), carregarPedidos()]);
}

/* ---------- JOGOS ---------- */
let FILTRO = 'todos';   // filtro ativo da lista
let BUSCA = '';         // texto da busca (já normalizado)
let PEDIDOS = null;     // pedidos de vínculo pendentes (null = ainda não sei)
const INFO = {};        // match_id -> { fichas, interOk }

const hojeISO = () => new Date().toLocaleDateString('sv-SE'); // AAAA-MM-DD no fuso do aparelho
const tipoDe = (m) => m.is_folga ? 'folga' : (m.is_open ? 'livre' : 'jogo');
const TIPO_NOME = { jogo: 'Jogo marcado', livre: 'Data livre', folga: 'Folga' };
const dataCurta = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });

/* O que falta fazer neste jogo? */
function statusDe(m){
  const tipo = tipoDe(m);
  const passado = m.date < hojeISO();
  const temPlacar = m.home_score !== null && m.home_score !== undefined && m.away_score !== null && m.away_score !== undefined;
  const info = INFO[m.id];
  const tags = [];
  if(tipo === 'jogo'){
    if(!passado) tags.push('proximos');
    else{
      if(!temPlacar) tags.push('sem-placar');
      if(info && info.fichas === 0) tags.push('sem-ficha');
      if(info && info.interOk === false) tags.push('nao-bate');
    }
  }
  return { tipo, passado, temPlacar, tags };
}

const PILULAS = {
  'sem-placar': ['aviso', 'sem placar'],
  'sem-ficha': ['aviso', 'sem ficha'],
  'nao-bate': ['erro', 'placar não bate'],
};

function cabecalhoInner(m){
  const st = statusDe(m);
  const isOpen = !!expandedMatches[m.id];
  const titulo = st.tipo === 'folga' ? 'Folga' : st.tipo === 'livre' ? 'Data disponível' : (m.opponent || 'Sem adversário');
  const placar = st.temPlacar ? ` · ${m.home_score}x${m.away_score}` : '';
  const resultado = st.temPlacar && st.tipo === 'jogo'
    ? (m.home_score > m.away_score ? ['v', 'V', 'Vitória'] : m.home_score === m.away_score ? ['e', 'E', 'Empate'] : ['d', 'D', 'Derrota'])
    : null;
  const pilulas = st.tags.filter(t => PILULAS[t]).map(t => `<span class="pilula ${PILULAS[t][0]}">${PILULAS[t][1]}</span>`).join('');
  const sub = pilulas || (st.tipo === 'jogo' ? (st.passado ? 'Toque para editar e ver a ficha técnica' : 'Próximo jogo · toque para editar') : TIPO_NOME[st.tipo] + ' · toque para editar');
  return `<span class="date-box">${dataCurta(m.date)}</span>
      <div class="info">
        <div class="opp">${esc(titulo)}${placar}</div>
        <div class="status">${pilulas ? pilulas : esc(sub)}</div>
      </div>
      ${resultado ? `<span class="res res-${resultado[0]}" title="${resultado[2]}"><span aria-hidden="true">${resultado[1]}</span><span class="sr-only">${resultado[2]}</span></span>` : ''}
      <span class="chev ${isOpen ? 'open' : ''}" id="chev-${m.id}">▾</span>`;
}

function buscaDe(m){
  const st = statusDe(m);
  return QL.norm([m.opponent, m.note, dataCurta(m.date), m.date, TIPO_NOME[st.tipo]].filter(Boolean).join(' '));
}

function matchCardHtml(m){
  const isOpen = !!expandedMatches[m.id];
  const st = statusDe(m);
  return `<div class="match-card" id="match-card-${m.id}" data-id="${m.id}" data-date="${esc(m.date)}" data-tags="${st.tags.join(' ')}" data-busca="${esc(buscaDe(m))}">
    <div class="match-header" id="mh-${m.id}" role="button" tabindex="0" aria-expanded="${isOpen}" aria-controls="body-${m.id}" data-act="toggle" data-id="${m.id}">
      ${cabecalhoInner(m)}
    </div>
    <div class="match-body ${isOpen ? 'open' : ''}" id="body-${m.id}">
      ${isOpen ? matchEditPanelHtml(m) : ''}
    </div>
  </div>`;
}

/* Atualiza só os cabeçalhos (sem mexer nos cartões abertos), os selos, os filtros e o painel "Hoje" */
function atualizarCabecalhos(){
  MATCHES_CACHE.forEach(m => {
    const card = $(`match-card-${m.id}`); if(!card) return;
    const st = statusDe(m);
    const h = $(`mh-${m.id}`);
    if(h) h.innerHTML = cabecalhoInner(m);
    card.dataset.tags = st.tags.join(' ');
    card.dataset.busca = buscaDe(m);
    card.dataset.date = m.date;
  });
  ordenarEMesear();
  aplicarFiltro();
  atualizarHoje();
}

/* Ordena por data (mais novo primeiro) e põe um título por mês. Só move os cartões: nada do que está aberto se perde. */
function ordenarEMesear(){
  const lista = $('matchesList');
  lista.querySelectorAll('.mes-head').forEach(h => h.remove());
  const cards = [...lista.querySelectorAll('.match-card')]
    .sort((a, b) => b.dataset.date.localeCompare(a.dataset.date) || Number(b.dataset.id) - Number(a.dataset.id));
  cards.forEach(c => lista.appendChild(c));
  let mes = '';
  cards.forEach(c => {
    const m = c.dataset.date.slice(0, 7);
    if(m === mes) return;
    mes = m;
    const h = document.createElement('h3');
    h.className = 'mes-head';
    h.textContent = new Date(c.dataset.date + 'T12:00:00').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    lista.insertBefore(h, c);
  });
}

const FILTROS = [
  ['todos', 'Todos'], ['proximos', 'Próximos'], ['sem-placar', 'Sem placar'], ['sem-ficha', 'Sem ficha'], ['nao-bate', 'Placar não bate'],
];

function aplicarFiltro(){
  const lista = $('matchesList');
  const cards = [...lista.querySelectorAll('.match-card')];
  const conta = { todos: cards.length };
  cards.forEach(c => (c.dataset.tags || '').split(' ').filter(Boolean).forEach(t => { conta[t] = (conta[t] || 0) + 1; }));
  const barra = $('filtros');
  if(barra.children.length !== FILTROS.length){
    barra.innerHTML = FILTROS.map(([k, nome]) => `<button type="button" class="chip" data-act="filtro" data-filtro="${k}">${nome} <b></b></button>`).join('');
  }
  [...barra.children].forEach(b => { b.setAttribute('aria-pressed', String(b.dataset.filtro === FILTRO)); b.querySelector('b').textContent = conta[b.dataset.filtro] || 0; });
  let visiveis = 0;
  cards.forEach(c => {
    const tags = (c.dataset.tags || '').split(' ');
    const ok = (FILTRO === 'todos' || tags.includes(FILTRO)) && (!BUSCA || c.dataset.busca.includes(BUSCA));
    c.hidden = !ok;
    if(ok) visiveis++;
  });
  lista.querySelectorAll('.mes-head').forEach(h => {
    let n = h.nextElementSibling, algum = false;
    while(n && !n.classList.contains('mes-head')){ if(n.classList.contains('match-card') && !n.hidden) algum = true; n = n.nextElementSibling; }
    h.hidden = !algum;
  });
  const vazio = $('listaVazia');
  if(vazio) vazio.hidden = visiveis > 0 || cards.length === 0;
}

/* ---------- painel "Hoje" ---------- */
async function carregarPedidos(){
  try{ PEDIDOS = (await api('roster_claims?status=eq.pendente&select=id')).length; }
  catch(e){ PEDIDOS = null; }
  atualizarHoje();
}

function atualizarHoje(){
  const el = $('hojePainel'); if(!el) return;
  const cards = [...document.querySelectorAll('#matchesList .match-card')];
  const n = (tag) => cards.filter(c => (c.dataset.tags || '').split(' ').includes(tag)).length;
  const prox = MATCHES_CACHE.filter(m => statusDe(m).tags.includes('proximos')).sort((a, b) => a.date.localeCompare(b.date))[0];
  const item = (tag, qtd, texto, textoZero) => qtd > 0
    ? `<button type="button" class="hoje-item pede" data-act="filtro" data-filtro="${tag}"><b>${qtd}</b><span>${texto}</span></button>`
    : `<div class="hoje-item ok"><b>✓</b><span>${textoZero}</span></div>`;
  const pedidos = PEDIDOS === null ? '' : PEDIDOS > 0
    ? `<a class="hoje-item pede" href="admin-elenco.html"><b>${PEDIDOS}</b><span>pedido${PEDIDOS === 1 ? '' : 's'} de vínculo esperando você</span></a>`
    : '<div class="hoje-item ok"><b>✓</b><span>Nenhum pedido de vínculo pendente</span></div>';
  const itens = [
    pedidos,
    item('sem-placar', n('sem-placar'), `jogo${n('sem-placar') === 1 ? '' : 's'} passado${n('sem-placar') === 1 ? '' : 's'} sem placar`, 'Nenhum jogo passado sem placar'),
    item('sem-ficha', n('sem-ficha'), `jogo${n('sem-ficha') === 1 ? '' : 's'} sem ficha técnica`, 'Nenhum jogo sem ficha técnica'),
    item('nao-bate', n('nao-bate'), `placar${n('nao-bate') === 1 ? '' : 'es'} que não bate${n('nao-bate') === 1 ? '' : 'm'} com a ficha`, 'Todos os placares batem com a ficha'),
  ].join('');
  const proximo = prox
    ? `<p class="hoje-prox">Próximo jogo: <b>${dataCurta(prox.date)}</b>${prox.opponent ? ' · ' + esc(prox.opponent) : ''}</p>`
    : '<p class="hoje-prox">Nenhum jogo marcado pela frente.</p>';
  el.innerHTML = proximo + `<div class="hoje-grid">${itens}</div>`;
}

/* ---------- carregar ---------- */
async function carregarFichas(){
  try{ return await restAll('lineup_entries?select=*&order=id.asc'); }
  catch(e){ if(e.expirada) throw e; return null; }
}

/* Soma as fichas por jogo e devolve os jogos em que o placar não bate */
function aplicarFichas(rows){
  Object.keys(INFO).forEach(k => delete INFO[k]);
  if(!rows) return null;
  const porJogo = {};
  rows.forEach(r => { (porJogo[r.match_id] = porJogo[r.match_id] || []).push(r); });
  const divergencias = [];
  MATCHES_CACHE.forEach(m => {
    const lista = porJogo[m.id] || [];
    const c = QL.conferirPlacar(m, porJogo[m.id]);
    INFO[m.id] = { fichas: lista.length, interOk: c.interOk };
    if(c.interOk === false) divergencias.push({ id: m.id, date: m.date, opponent: m.opponent, home_score: m.home_score, golsJogadores: c.golsJogadores, contra: c.golsContraAdv });
  });
  return divergencias;
}

function renderBanner(divergencias){
  const banner = $('auditBanner');
  if(divergencias === null){ banner.innerHTML = ''; return; }
  if(divergencias.length === 0){
    banner.innerHTML = '<div class="audit-ok">✅ Todos os placares batem com os gols lançados na ficha técnica.</div>';
    return;
  }
  const itemsHtml = divergencias.map(d => {
    const ficha = d.contra ? `${d.golsJogadores} + ${d.contra} contra` : String(d.golsJogadores);
    return `<div class="audit-item" role="button" tabindex="0" data-act="go-audit" data-id="${d.id}">
      <span>${dataCurta(d.date)} · vs ${esc(d.opponent || 'Adversário')}</span>
      <span><b>Placar: ${d.home_score}</b> · Ficha: ${ficha}</span>
    </div>`;
  }).join('');
  banner.innerHTML = `<div class="audit-banner">
    <div class="audit-title">⚠️ ${divergencias.length} jogo(s) com gols da ficha técnica diferentes do placar:</div>
    ${itemsHtml}
  </div>`;
}

async function loadMatches(){
  const el = $('matchesList');
  el.innerHTML = '<p class="loading">Carregando...</p>';
  try{
    const [jogos, rows] = await Promise.all([api('matches?select=*&order=date.desc'), carregarFichas()]);
    MATCHES_CACHE = jogos;
    const divs = aplicarFichas(rows);
    el.classList.remove('loading');
    if(MATCHES_CACHE.length === 0){ el.innerHTML = '<p class="loading">Nenhum jogo cadastrado.</p>'; atualizarHoje(); return; }
    el.innerHTML = MATCHES_CACHE.map(m => matchCardHtml(m)).join('') + '<p id="listaVazia" class="loading" hidden>Nenhum jogo com esse filtro. Toque em “Todos” para ver a lista inteira.</p>';
    renderBanner(divs);
    atualizarCabecalhos();
  }catch(e){
    if(!e.expirada) el.innerHTML = `<p class="error-msg">${esc(erroTexto(e, 'Erro ao carregar jogos'))}</p>`;
  }
}

/* Depois de salvar ficha ou jogo: reconta tudo sem recarregar a lista */
async function runAudit(){
  const rows = await carregarFichas().catch(() => null);
  const divs = aplicarFichas(rows);
  renderBanner(divs);
  atualizarCabecalhos();
}

async function goToMatchAudit(matchId){
  if(!expandedMatches[matchId]) await toggleMatch(matchId);
  const card = $(`match-card-${matchId}`);
  if(card){ card.hidden = false; card.scrollIntoView({behavior:'smooth', block:'start'}); }
}

/* Campo numérico com botões − e + (bom para o celular). O número continua digitável. */
function stepperHtml(id, rotulo, min, max, valor){
  return `<div class="stepper">
    <button type="button" class="step-btn" data-act="step" data-target="${id}" data-delta="-1" aria-label="Diminuir ${esc(rotulo)}">−</button>
    <input type="number" id="${id}" min="${min}" max="${max}" value="${valor}" inputmode="numeric">
    <button type="button" class="step-btn" data-act="step" data-target="${id}" data-delta="1" aria-label="Aumentar ${esc(rotulo)}">+</button>
  </div>`;
}

function tipoSelectHtml(id, atual){
  return `<label for="${id}">Tipo do jogo</label>
    <select id="${id}">
      <option value="jogo" ${atual === 'jogo' ? 'selected' : ''}>Jogo marcado</option>
      <option value="livre" ${atual === 'livre' ? 'selected' : ''}>Data livre (disponível pra marcar)</option>
      <option value="folga" ${atual === 'folga' ? 'selected' : ''}>Folga (sem jogo)</option>
    </select>`;
}

function matchEditPanelHtml(m){
  return `
    <div data-sujo id="medit-${m.id}">
    ${tipoSelectHtml(`tipo-${m.id}`, tipoDe(m))}
    <label for="opp-${m.id}">Adversário</label>
    <input type="text" id="opp-${m.id}" maxlength="80" value="${esc(m.opponent||'')}">
    <div class="score-inline score-gap">
      <div><label for="home-${m.id}" class="label-tight">Gols Inter</label><input type="number" id="home-${m.id}" min="0" max="99" value="${m.home_score ?? ''}"></div>
      <div><label for="away-${m.id}" class="label-tight">Gols advers.</label><input type="number" id="away-${m.id}" min="0" max="99" value="${m.away_score ?? ''}"></div>
    </div>
    <div class="gc-field">
      <label for="gc-${m.id}" class="label-tight">Gol contra do adversário</label>
      ${stepperHtml(`gc-${m.id}`, 'gol contra do adversário', 0, 30, m.gols_contra_adv ?? 0)}
      <p class="field-hint">Gol que o adversário fez contra si mesmo: conta no placar do Inter, mas não é de nenhum jogador.</p>
    </div>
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

/* Lê e valida os campos do jogo; ids = { tipo, opp, home, away, note, gc? } (gc só existe ao editar) */
function lerJogo(ids){
  const tipo = $(ids.tipo).value;
  const dados = {
    opponent: lerTexto(ids.opp, 'Adversário', 80) || null,
    home_score: lerInt(ids.home, 'Gols Inter', { max: 99 }),
    away_score: lerInt(ids.away, 'Gols do adversário', { max: 99 }),
    is_open: tipo === 'livre',
    is_folga: tipo === 'folga',
    note: lerTexto(ids.note, 'Observação', 200) || null,
  };
  if(ids.gc) dados.gols_contra_adv = lerInt(ids.gc, 'Gol contra do adversário', { max: 30, vazio: 0 });
  return dados;
}

async function addMatch(btn){
  const msgEl = $('matchAddMsg');
  let body;
  const r = await runAction(btn, msgEl, async () => {
    const date = $('newDate').value;
    if(!date) throw validacao('Escolha uma data.');
    body = { date, ...lerJogo({ tipo:'newTipo', opp:'newOpp', home:'newHome', away:'newAway', note:'newNote' }) };
    return await api('matches', { method: 'POST', body, headers: { Prefer: 'return=representation' } });
  }, { erro: 'Erro ao adicionar. Confira se você está logado' });
  if(!r.ok) return;
  msgEl.innerHTML = '<p class="success-msg">Jogo adicionado!</p>';
  ['newDate','newOpp','newHome','newAway','newNote'].forEach(id => { $(id).value = ''; });
  $('newTipo').value = 'jogo';
  // entra na lista sem recarregar (não fecha nem perde o que está aberto)
  const criado = Object.assign({ gols_contra_adv: 0 }, body, Array.isArray(r.valor) ? r.valor[0] : r.valor);
  const lista = $('matchesList');
  lista.classList.remove('loading');
  if(!lista.querySelector('.match-card')) lista.innerHTML = '<p id="listaVazia" class="loading" hidden>Nenhum jogo com esse filtro. Toque em “Todos” para ver a lista inteira.</p>';
  MATCHES_CACHE.push(criado);
  INFO[criado.id] = { fichas: 0, interOk: null };
  lista.insertAdjacentHTML('afterbegin', matchCardHtml(criado));
  atualizarCabecalhos();
  const card = $(`match-card-${criado.id}`);
  if(card){ card.hidden = false; card.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
}

async function saveMatch(id, btn){
  const msgEl = $(`matchMsg-${id}`);
  const r = await runAction(btn, msgEl, async () => {
    const body = lerJogo({ tipo:`tipo-${id}`, opp:`opp-${id}`, home:`home-${id}`, away:`away-${id}`, note:`note-${id}`, gc:`gc-${id}` });
    await api(`matches?id=eq.${Number(id)}`, { method: 'PATCH', body, headers: { Prefer: 'return=representation' } });
    const m = MATCHES_CACHE.find(x => x.id === id);
    if(m) Object.assign(m, body);
  }, { ok: 'Salvo!', erro: 'Erro ao salvar' });
  if(r.ok){ limparAlterado($(`medit-${id}`)); runAudit(); }
}

async function deleteMatch(id){
  if(!await confirmar('Excluir jogo?', '<p>Excluir este jogo <b>e toda a ficha técnica dele</b> da agenda?</p><p>Essa ação não pode ser desfeita.</p>', 'Excluir')) return;
  try{
    await api(`matches?id=eq.${Number(id)}`, { method: 'DELETE' });
    const card = $(`match-card-${id}`); if(card) card.remove();
    MATCHES_CACHE = MATCHES_CACHE.filter(m => m.id !== id);
    delete expandedMatches[id]; delete FICHAS[id]; delete INFO[id];
    LINEUP_HIST = null;
    if(!MATCHES_CACHE.length) $('matchesList').innerHTML = '<p class="loading">Nenhum jogo cadastrado.</p>';
    runAudit();
  }catch(e){
    if(!e.expirada) avisar('Não foi possível excluir', erroTexto(e, 'Erro ao excluir'));
  }
}

/* ---------- FICHA TÉCNICA: campo, banco, seletor de jogador e pop-up de estatísticas ---------- */
const canonDe = (l) => QL.posicaoCanonica(l.position);
const porId = (f, id) => f.linhas.find(l => String(l.id) === String(id));
const SEM_EST = { gols: 0, assistencias: 0, amarelo: 0, vermelho: 0, gols_contra: 0, mvp: false };

async function carregarHistorico(){
  if(LINEUP_HIST) return LINEUP_HIST;
  try{ LINEUP_HIST = await restAll('lineup_entries?select=*&order=id.desc'); }
  catch(e){ if(e.expirada) throw e; LINEUP_HIST = []; }
  return LINEUP_HIST;
}

/* camisa que o jogador usou da última vez */
function ultimoDoJogador(rosterId){
  if(rosterId == null || !LINEUP_HIST) return null;
  return LINEUP_HIST.find(f => f.roster_id === rosterId) || null;
}

/* escalação do jogo anterior mais recente que tenha ficha */
function escalacaoAnterior(matchId){
  const atual = MATCHES_CACHE.find(m => m.id === matchId);
  if(!atual || !LINEUP_HIST) return null;
  const comFicha = new Set(LINEUP_HIST.map(f => f.match_id));
  const anterior = MATCHES_CACHE
    .filter(m => m.id !== matchId && m.date < atual.date && comFicha.has(m.id))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  if(!anterior) return null;
  return { jogo: anterior, linhas: LINEUP_HIST.filter(f => f.match_id === anterior.id) };
}

function linhaDeBanco(r){
  return {
    id: r.id, novo: false, alterado: false,
    player_name: r.player_name || '', roster_id: r.roster_id ?? null,
    shirt_number: r.shirt_number ?? null, position: r.position || '',
    gols: r.gols ?? 0, assistencias: r.assistencias ?? 0, amarelo: r.amarelo ?? 0, vermelho: r.vermelho ?? 0,
    gols_contra: r.gols_contra ?? 0, mvp: !!r.mvp,
    slot: r.slot || null, banco: false, pos: null,
  };
}

/* Distribui as linhas nos lugares da formação. Quem não cabe vai para o banco. */
function encaixarFicha(f){
  const r = CAMPO.encaixar(f.linhas.map(l => ({ id: l.id, slot: l.slot, pos: l.pos || canonDe(l), banco: l.banco })), f.formacao);
  const lugarDe = {};
  Object.entries(r.porSlot).forEach(([slot, id]) => { lugarDe[String(id)] = slot; });
  f.linhas.forEach(l => {
    const novoSlot = lugarDe[String(l.id)] || null;
    if(novoSlot !== l.slot && !f.carregando) l.alterado = true;
    l.slot = novoSlot; l.banco = !novoSlot; l.pos = null;
  });
}

function montarFicha(matchId, rows){
  const m = MATCHES_CACHE.find(x => x.id === matchId) || {};
  const linhas = rows.map(linhaDeBanco);
  const f = { matchId, linhas, removidos: [], formacao: CAMPO.FORMACOES.includes(m.formation) ? m.formation : null, legado: false, carregando: true, formacaoMudou: false };
  if(f.formacao){
    linhas.forEach(l => { l.banco = !l.slot; });
  }else{
    f.legado = true; // ficha antiga: o site encaixa pela posição, e só grava se você mexer
    linhas.forEach(l => { l.pos = canonDe(l); l.banco = l.pos === 'SUB' || !l.pos; l.slot = null; });
    f.formacao = CAMPO.melhorFormacao(linhas.map(l => ({ id: l.id, pos: l.pos, banco: l.banco })));
  }
  encaixarFicha(f);
  f.carregando = false;
  return f;
}

/* Qualquer alteração do usuário passa por aqui */
function mudou(f, linha){
  if(f.legado){ f.legado = false; f.formacaoMudou = true; f.linhas.forEach(l => { l.alterado = true; }); }
  if(linha) linha.alterado = true;
}

function totalPendencias(f){
  const m = MATCHES_CACHE.find(x => x.id === f.matchId) || {};
  return f.linhas.filter(l => l.alterado || l.novo).length + f.removidos.length + ((f.formacaoMudou || f.formacao !== m.formation) && !f.legado ? 1 : 0);
}

async function loadLineup(matchId){
  const el = $(`lineupList-${matchId}`);
  if(!el) return;
  el.innerHTML = '<p class="loading">Carregando escalação...</p>';
  try{
    const [rows] = await Promise.all([
      restAll(`lineup_entries?match_id=eq.${Number(matchId)}&select=*&order=shirt_number.asc,id.asc`),
      carregarHistorico(),
    ]);
    const f = montarFicha(matchId, rows);
    FICHAS[matchId] = f;
    el.classList.remove('loading');
    el.innerHTML = `
      <div class="conta-placar" id="conta-${matchId}" role="status" aria-live="polite"></div>
      <div class="formacao-row">
        <label for="formacao-${matchId}">Formação</label>
        <select id="formacao-${matchId}" data-formacao="${matchId}">${CAMPO.FORMACOES.map(x => `<option value="${x}" ${x === f.formacao ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <button type="button" class="btn btn-outline btn-sm" data-act="repeat-last" data-match="${matchId}">Repetir último jogo</button>
      </div>
      <p class="campo-dica">Toque num lugar do campo para escolher quem joga ali. Toque num jogador para lançar gols, cartões e MVP.</p>
      <div class="campo-wrap" id="campoWrap-${matchId}"></div>
      <div class="save-bar">
        <span class="save-status" id="fichaStatus-${matchId}" aria-live="polite">Sem alterações</span>
        <button class="btn btn-ouro" data-act="save-ficha" data-match="${matchId}">Salvar ficha</button>
      </div>
      <div id="lineupMsg-${matchId}" aria-live="polite"></div>`;
    renderFicha(matchId);
  }catch(e){
    if(!e.expirada) el.innerHTML = `<p class="error-msg">${esc(erroTexto(e, 'Erro ao carregar escalação'))}</p>`;
  }
}

function renderFicha(matchId){
  const f = FICHAS[matchId];
  const wrap = $(`campoWrap-${matchId}`);
  if(!f || !wrap) return;
  const porSlot = {};
  f.linhas.forEach(l => { if(l.slot) porSlot[l.slot] = l; });
  const banco = f.linhas.filter(l => !l.slot);
  wrap.innerHTML = CAMPO.campoHtml(f.formacao, porSlot, { interativo: true, matchId }) + CAMPO.bancoHtml(banco, { interativo: true, matchId });
  const sel = $(`formacao-${matchId}`); if(sel) sel.value = f.formacao;
  atualizarConta(matchId);
  atualizarStatusFicha(matchId);
}

function trocarFormacao(matchId, nova){
  const f = FICHAS[matchId]; if(!f || !CAMPO.FORMACOES.includes(nova) || nova === f.formacao) return;
  mudou(f);
  // quem perde o lugar tenta a mesma posição na nova formação
  f.linhas.forEach(l => { if(l.slot){ l.pos = CAMPO.posDoSlot(l.slot); } });
  f.formacao = nova;
  f.formacaoMudou = true;
  encaixarFicha(f);
  renderFicha(matchId);
}

/* ---------- colocar jogadores ---------- */
function novaLinhaDe(f, info){
  const ult = info.roster_id != null ? ultimoDoJogador(info.roster_id) : null;
  return Object.assign({
    id: 'n' + (++novoSeq), novo: true, alterado: true,
    player_name: info.player_name, roster_id: info.roster_id ?? null,
    shirt_number: info.shirt_number ?? (ult ? ult.shirt_number : null), position: '',
    slot: null, banco: true, pos: null,
  }, SEM_EST);
}

function colocarNoLugar(f, linha, slot){
  const ocupante = f.linhas.find(l => l.slot === slot && l !== linha);
  if(ocupante){ ocupante.slot = null; ocupante.banco = true; ocupante.alterado = true; }
  linha.slot = slot; linha.banco = false; linha.alterado = true;
}

function escolherJogador(matchId, info, linhaExistente){
  const f = FICHAS[matchId]; if(!f || !PICK) return;
  const dup = f.linhas.find(l => (info.roster_id != null && l.roster_id === info.roster_id) || QL.norm(l.player_name) === QL.norm(info.player_name));
  const linha = linhaExistente || dup;
  if(dup && !linhaExistente) { return 'Esse jogador já está na ficha. Toque nele para editar, ou escolha o banco dele.'; }
  mudou(f);
  const alvo = linha || novaLinhaDe(f, info);
  if(!linha) f.linhas.push(alvo);
  if(PICK.alvo.tipo === 'slot') colocarNoLugar(f, alvo, PICK.alvo.slot);
  else { alvo.slot = null; alvo.banco = true; alvo.alterado = true; }
  renderFicha(matchId);
  return null;
}

function garantirSheet(id){
  let d = $(id);
  if(d) return d;
  d = document.createElement('dialog');
  d.id = id; d.className = 'sheet';
  d.setAttribute('aria-labelledby', id + 'Titulo');
  document.body.appendChild(d);
  return d;
}

function abrirPicker(matchId, alvo){
  const f = FICHAS[matchId]; if(!f) return;
  PICK = { matchId, alvo };
  const naFicha = new Set(f.linhas.map(l => l.roster_id).filter(x => x != null));
  const nomes = new Set(f.linhas.map(l => QL.norm(l.player_name)));
  const dePos = alvo.tipo === 'slot' ? CAMPO.posDoSlot(alvo.slot) : null;
  const livres = PLAYER_ROSTER.filter(p => !naFicha.has(p.id) && !nomes.has(QL.norm(p.name)))
    .sort((a, b) => ((QL.posicaoCanonica(b.position) === dePos) - (QL.posicaoCanonica(a.position) === dePos)) || String(a.name).localeCompare(String(b.name), 'pt-BR'));
  const bancoLinhas = alvo.tipo === 'slot' ? f.linhas.filter(l => !l.slot) : [];
  const titulo = alvo.tipo === 'slot' ? `Quem joga de ${CAMPO.POS_NOME[dePos] || dePos}?` : 'Quem fica no banco?';
  const item = (attrs, num, nome, pos) => `<button type="button" class="pick-item" ${attrs}><span class="cam">${esc(num || String(nome).trim().charAt(0).toUpperCase() || '–')}</span><span class="pick-nome">${esc(nome)}</span><small>${esc(pos || '')}</small></button>`;
  const d = garantirSheet('pickDlg');
  d.innerHTML = `<form method="dialog">
    <h2 id="pickDlgTitulo">${esc(titulo)}</h2>
    <label for="pickBusca">Buscar no elenco</label>
    <input type="text" id="pickBusca" data-pick-filter="1" placeholder="Digite parte do nome" autocomplete="off">
    <div class="pick-list" id="pickList">
      ${bancoLinhas.length ? `<div class="pick-grupo">Do banco desta ficha</div>${bancoLinhas.map(l => item(`data-act="pick-linha" data-row="${esc(l.id)}"`, l.shirt_number, l.player_name, 'banco')).join('')}` : ''}
      <div class="pick-grupo">Elenco</div>
      ${livres.map(p => item(`data-act="pick-roster" data-rid="${p.id}"`, '', p.name, p.position)).join('') || '<p class="loading loading-sm">Todos do elenco já estão na ficha.</p>'}
    </div>
    <div class="avulso">
      <label for="pickAvulso">Jogador avulso (fora do elenco)</label>
      <div class="avulso-row">
        <input type="text" id="pickAvulso" list="playerRosterList" maxlength="60" placeholder="Nome do jogador" autocomplete="off">
        <button type="button" class="btn btn-outline btn-sm" data-act="pick-avulso">Adicionar</button>
      </div>
    </div>
    <div id="pickErro" aria-live="polite"></div>
    <div class="row-actions"><button class="btn btn-outline-dark" value="cancel">Cancelar</button></div>
  </form>`;
  d.showModal();
}

function pickRoster(rid){
  const r = PLAYER_ROSTER.find(p => String(p.id) === String(rid)); if(!r || !PICK) return;
  const erro = escolherJogador(PICK.matchId, { player_name: r.name, roster_id: r.id });
  if(erro){ $('pickErro').innerHTML = `<p class="error-msg">${esc(erro)}</p>`; return; }
  $('pickDlg').close();
}

function pickAvulso(){
  const campo = $('pickAvulso'); const nome = campo.value.trim().replace(/\s+/g, ' ');
  if(!nome){ $('pickErro').innerHTML = '<p class="error-msg">Digite o nome do jogador.</p>'; return; }
  const achado = findRosterByName(nome); // se o nome já existe no elenco, usa o do elenco (evita grafia diferente)
  const erro = escolherJogador(PICK.matchId, { player_name: achado ? achado.name : nome, roster_id: achado ? achado.id : null });
  if(erro){ $('pickErro').innerHTML = `<p class="error-msg">${esc(erro)}</p>`; return; }
  $('pickDlg').close();
}

function pickLinha(rowId){
  const f = FICHAS[PICK.matchId]; const l = porId(f, rowId); if(!l) return;
  escolherJogador(PICK.matchId, l, l);
  $('pickDlg').close();
}

/* ---------- pop-up de estatísticas ---------- */
function abrirStat(matchId, rowId){
  const f = FICHAS[matchId]; const l = f && porId(f, rowId); if(!l) return;
  STAT = { matchId, rowId: l.id };
  const onde = l.slot ? `${CAMPO.POS_NOME[CAMPO.posDoSlot(l.slot)] || ''} (${l.slot})` : 'Banco de reservas';
  const d = garantirSheet('statDlg');
  const cel = (id, rot, min, max, v) => `<div class="stat-cell"><label for="${id}">${rot}</label>${stepperHtml(id, rot.toLowerCase(), min, max, v)}</div>`;
  d.innerHTML = `<form method="dialog">
    <h2 id="statDlgTitulo">${esc(l.player_name)}</h2>
    <p class="stat-onde">${esc(onde)}${l.roster_id == null ? ' · avulso' : ''}</p>
    <div class="stat-num"><label for="sg-num">Camisa</label><input type="number" id="sg-num" min="0" max="999" value="${l.shirt_number ?? ''}" inputmode="numeric"></div>
    <div class="stat-inputs">
      ${cel('sg-gols', 'Gols', 0, 50, l.gols)}${cel('sg-ast', 'Assistências', 0, 50, l.assistencias)}
      ${cel('sg-am', 'Amarelo', 0, 10, l.amarelo)}${cel('sg-ve', 'Vermelho', 0, 10, l.vermelho)}
      ${cel('sg-gc', 'Gol contra', 0, 10, l.gols_contra)}
    </div>
    <label class="mvp-label"><input type="checkbox" id="sg-mvp" class="mvp-box" ${l.mvp ? 'checked' : ''}> Craque da partida (MVP)</label>
    <div id="statErro" aria-live="polite"></div>
    <div class="row-actions">
      <button type="button" class="btn btn-ouro" data-act="stat-ok">Pronto</button>
      <button class="btn btn-outline-dark" value="cancel">Cancelar</button>
    </div>
    <div class="stat-mais">
      ${l.slot ? '<button type="button" class="link-btn" data-act="stat-trocar">Trocar jogador</button><button type="button" class="link-btn" data-act="stat-banco">Mandar pro banco</button>' : ''}
      <button type="button" class="link-btn perigo" data-act="stat-tirar">Tirar da ficha</button>
    </div>
  </form>`;
  d.showModal();
}

function statOk(){
  const f = FICHAS[STAT.matchId]; const l = porId(f, STAT.rowId); if(!l) return;
  try{
    const novo = {
      shirt_number: lerInt('sg-num', 'Camisa', { max: 999 }),
      gols: lerInt('sg-gols', 'Gols', { max: 50, vazio: 0 }),
      assistencias: lerInt('sg-ast', 'Assistências', { max: 50, vazio: 0 }),
      amarelo: lerInt('sg-am', 'Amarelos', { max: 10, vazio: 0 }),
      vermelho: lerInt('sg-ve', 'Vermelhos', { max: 10, vazio: 0 }),
      gols_contra: lerInt('sg-gc', 'Gols contra', { max: 10, vazio: 0 }),
      mvp: $('sg-mvp').checked,
    };
    const igual = Object.keys(novo).every(k => novo[k] === l[k]);
    if(!igual){
      mudou(f, l);
      Object.assign(l, novo);
      if(l.mvp) f.linhas.forEach(o => { if(o !== l && o.mvp){ o.mvp = false; o.alterado = true; } }); // MVP é um só
    }
    $('statDlg').close();
    renderFicha(STAT.matchId);
  }catch(e){
    if(e.validacao) $('statErro').innerHTML = `<p class="error-msg">${esc(e.message)}</p>`;
    else throw e;
  }
}

function statBanco(){
  const f = FICHAS[STAT.matchId]; const l = porId(f, STAT.rowId); if(!l) return;
  mudou(f, l); l.slot = null; l.banco = true;
  $('statDlg').close(); renderFicha(STAT.matchId);
}

function statTrocar(){
  const f = FICHAS[STAT.matchId]; const l = porId(f, STAT.rowId); if(!l || !l.slot) return;
  const matchId = STAT.matchId, slot = l.slot;
  $('statDlg').close();
  abrirPicker(matchId, { tipo: 'slot', slot });
}

async function statTirar(){
  const matchId = STAT.matchId;
  const f = FICHAS[matchId]; const l = porId(f, STAT.rowId); if(!l) return;
  $('statDlg').close();
  if(!l.novo){
    const ok = await confirmar('Tirar da ficha?', `<p>Tirar <b>${esc(l.player_name)}</b> da ficha deste jogo?</p><p>Os votos de craque que ele recebeu <b>neste jogo</b> também serão apagados quando você salvar a ficha.</p>`, 'Tirar');
    if(!ok) return;
    f.removidos.push(l.id);
  }
  mudou(f);
  f.linhas = f.linhas.filter(x => x !== l);
  renderFicha(matchId);
}

/* ---------- repetir o último jogo ---------- */
function repetirUltima(matchId){
  const f = FICHAS[matchId]; const msgEl = $(`lineupMsg-${matchId}`);
  if(f.linhas.length){ msgEl.innerHTML = '<p class="error-msg">A ficha já tem jogadores. Tire-os antes de copiar a escalação anterior.</p>'; return; }
  const ant = escalacaoAnterior(matchId);
  if(!ant){ msgEl.innerHTML = '<p class="error-msg">Não há ficha de jogo anterior para copiar.</p>'; return; }
  mudou(f);
  f.formacao = CAMPO.FORMACOES.includes(ant.jogo.formation) ? ant.jogo.formation : null;
  const copiadas = ant.linhas.map(r => Object.assign(linhaDeBanco(r), SEM_EST, { id: 'n' + (++novoSeq), novo: true, alterado: true }));
  if(f.formacao){
    copiadas.forEach(l => { l.banco = !l.slot; });
  }else{
    copiadas.forEach(l => { l.pos = canonDe(l); l.banco = l.pos === 'SUB' || !l.pos; l.slot = null; });
    f.formacao = CAMPO.melhorFormacao(copiadas.map(l => ({ id: l.id, pos: l.pos, banco: l.banco })));
  }
  f.linhas = copiadas; f.formacaoMudou = true; f.carregando = true;
  encaixarFicha(f); f.carregando = false;
  renderFicha(matchId);
  msgEl.innerHTML = `<p class="success-msg">${copiadas.length} jogador(es) copiados do jogo anterior, com gols e cartões zerados. Toque em Salvar ficha.</p>`;
}

/* ---------- salvar ---------- */
function corpoDaLinha(l){
  return {
    shirt_number: l.shirt_number, position: l.slot ? CAMPO.posDoSlot(l.slot) : 'SUB',
    player_name: l.player_name, roster_id: l.roster_id,
    gols: l.gols, assistencias: l.assistencias, amarelo: l.amarelo, vermelho: l.vermelho, gols_contra: l.gols_contra,
    mvp: l.mvp, slot: l.slot,
  };
}

/* Salva a ficha inteira. Primeiro o que é seguro repetir (formação, remoções, alterações); por último os novos num
   único envio: se algo falhar, nada fica pela metade e dá para tentar de novo. */
async function saveFicha(matchId, btn){
  const f = FICHAS[matchId];
  const msgEl = $(`lineupMsg-${matchId}`);
  const m = MATCHES_CACHE.find(x => x.id === matchId) || {};
  let nSalvos = 0;
  const r = await runAction(btn, msgEl, async () => {
    const alteradas = f.linhas.filter(l => l.alterado && !l.novo);
    const novas = f.linhas.filter(l => l.novo);
    const formacaoMuda = !f.legado && f.formacao !== m.formation;
    if(!alteradas.length && !novas.length && !f.removidos.length && !formacaoMuda) throw validacao('Nada para salvar: a ficha não tem alterações.');
    if(formacaoMuda) await api(`matches?id=eq.${Number(matchId)}`, { method: 'PATCH', body: { formation: f.formacao }, headers: { Prefer: 'return=minimal' } });
    for(const id of f.removidos) await api(`lineup_entries?id=eq.${Number(id)}`, { method: 'DELETE' });
    // trocas de lugar entre jogadores: grava quem sai de campo antes de quem entra
    alteradas.sort((a, b) => (a.slot ? 1 : 0) - (b.slot ? 1 : 0));
    for(const l of alteradas) await api(`lineup_entries?id=eq.${Number(l.id)}`, { method: 'PATCH', body: corpoDaLinha(l), headers: { Prefer: 'return=minimal' } });
    if(novas.length) await api('lineup_entries', { method: 'POST', body: novas.map(l => Object.assign({ match_id: Number(matchId) }, corpoDaLinha(l))), headers: { Prefer: 'return=minimal' } });
    nSalvos = alteradas.length + novas.length + f.removidos.length;
    m.formation = f.formacao;
  }, { erro: 'Erro ao salvar a ficha' });
  if(!r.ok) return;
  LINEUP_HIST = null;
  await loadLineup(matchId);
  runAudit();
  const novoMsg = $(`lineupMsg-${matchId}`);
  if(novoMsg){
    novoMsg.innerHTML = '<p class="success-msg">Ficha salva!</p>';
    setTimeout(() => { if(novoMsg.isConnected) novoMsg.innerHTML = ''; }, 3000);
  }
}

/* ---------- conta do placar (sempre à vista) ---------- */
function numDe(id){ const el = $(id); const v = el ? el.value.trim() : ''; return v === '' ? null : Number(v); }

function atualizarConta(matchId){
  const el = $(`conta-${matchId}`);
  const f = FICHAS[matchId];
  if(!el || !f) return;
  const jogadores = f.linhas.reduce((s, l) => s + (l.gols || 0), 0);
  const contraInter = f.linhas.reduce((s, l) => s + (l.gols_contra || 0), 0);
  const contraAdv = numDe(`gc-${matchId}`) || 0;
  const total = jogadores + contraAdv;
  const home = numDe(`home-${matchId}`);
  const away = numDe(`away-${matchId}`);
  const partes = contraAdv ? `${jogadores} gol(s) dos jogadores + ${contraAdv} gol(s) contra do adversário = <b>${total}</b>` : `${jogadores} gol(s) dos jogadores = <b>${total}</b>`;
  let inter, classe = 'ok';
  if(home === null){
    classe = 'aviso';
    inter = `Placar do Inter ainda em branco. <button type="button" class="btn btn-outline btn-sm" data-act="use-score" data-match="${matchId}" data-value="${total}">Usar ${total} como placar do Inter</button>`;
  }else if(home === total){
    inter = `Placar do Inter <b>${home}</b> ✓ bate com a ficha.`;
  }else{
    classe = 'erro';
    inter = `Placar do Inter está em <b>${home}</b> e não bate. <button type="button" class="btn btn-outline btn-sm" data-act="use-score" data-match="${matchId}" data-value="${total}">Usar ${total} como placar do Inter</button>`;
  }
  let adv = '';
  if(contraInter > 0){
    if(away !== null && away < contraInter){
      classe = 'erro';
      adv = `<div>Gol contra de jogadores do Inter: <b>${contraInter}</b> (contam para o adversário). O placar do adversário está em <b>${away}</b>, menor que isso: corrija.</div>`;
    }else{
      adv = `<div>Gol contra de jogadores do Inter: <b>${contraInter}</b> (já contam no placar do adversário${away !== null ? `, que está em ${away}` : ''}).</div>`;
    }
  }
  el.className = `conta-placar ${classe}`;
  el.innerHTML = `<div class="conta-titulo">Conta do placar</div><div>${partes}</div><div>${inter}</div>${adv}`;
}

function atualizarStatusFicha(matchId){
  const st = $(`fichaStatus-${matchId}`);
  const f = FICHAS[matchId];
  if(!st || !f) return;
  const n = totalPendencias(f);
  st.textContent = n ? `${n} alteraç${n === 1 ? 'ão' : 'ões'} não salva${n === 1 ? '' : 's'}` : 'Sem alterações';
  st.classList.toggle('sujo', n > 0);
}

/* Acha o jogador do elenco pelo nome digitado (ignora maiúsculas e espaços nas pontas).
   Só devolve se houver exatamente um; nome ambíguo ou inexistente = sem vínculo. */
function findRosterByName(name){
  const k = String(name || '').trim().toLowerCase();
  if(!k) return null;
  const hits = PLAYER_ROSTER.filter(p => String(p.name || '').trim().toLowerCase() === k);
  return hits.length === 1 ? hits[0] : null;
}

async function loadPlayerRoster(){
  try{ PLAYER_ROSTER = await api('roster?select=id,name,position&order=name.asc'); }
  catch(e){ PLAYER_ROSTER = []; }
  $('playerRosterList').innerHTML = PLAYER_ROSTER.map(p => `<option value="${esc(p.name)}">`).join('');
}

/* ---------- eventos ---------- */
function idDoJogoDe(el){
  const corpo = el.closest && el.closest('.match-body');
  return corpo ? Number(corpo.id.replace('body-', '')) : null;
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]'); if(!b) return;
  const act = b.dataset.act;
  if(act === 'toggle') toggleMatch(Number(b.dataset.id));
  else if(act === 'go-audit') goToMatchAudit(Number(b.dataset.id));
  else if(act === 'filtro'){
    FILTRO = b.dataset.filtro; aplicarFiltro();
    if(b.closest('.hoje-grid')) $('listaTopo').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  else if(act === 'add-match') addMatch(b);
  else if(act === 'save-match') saveMatch(Number(b.dataset.id), b);
  else if(act === 'delete-match') deleteMatch(Number(b.dataset.id));
  else if(act === 'save-ficha') saveFicha(Number(b.dataset.match), b);
  else if(act === 'repeat-last') repetirUltima(Number(b.dataset.match));
  else if(act === 'pick-slot') abrirPicker(Number(b.dataset.match), { tipo: 'slot', slot: b.dataset.slot });
  else if(act === 'pick-banco') abrirPicker(Number(b.dataset.match), { tipo: 'banco' });
  else if(act === 'pick-roster') pickRoster(b.dataset.rid);
  else if(act === 'pick-linha') pickLinha(b.dataset.row);
  else if(act === 'pick-avulso') pickAvulso();
  else if(act === 'open-stat') abrirStat(Number(b.dataset.match), b.dataset.row);
  else if(act === 'stat-ok') statOk();
  else if(act === 'stat-banco') statBanco();
  else if(act === 'stat-trocar') statTrocar();
  else if(act === 'stat-tirar') statTirar();
  else if(act === 'step'){
    const campo = $(b.dataset.target); if(!campo) return;
    const min = campo.min === '' ? 0 : Number(campo.min), max = campo.max === '' ? 999 : Number(campo.max);
    const novo = Math.min(max, Math.max(min, (Number(campo.value) || 0) + Number(b.dataset.delta)));
    campo.value = String(novo);
    campo.dispatchEvent(new Event('input', { bubbles: true }));
  }
  else if(act === 'use-score'){
    const id = Number(b.dataset.match);
    const home = $(`home-${id}`);
    if(home){
      home.value = b.dataset.value;
      home.dispatchEvent(new Event('input', { bubbles: true }));
      const msg = $(`matchMsg-${id}`);
      if(msg) msg.innerHTML = '<p class="success-msg">Placar do Inter ajustado na tela. Toque em “Salvar jogo” para gravar.</p>';
    }
  }
});

document.addEventListener('input', (e) => {
  if(e.target.id === 'busca'){ BUSCA = QL.norm(e.target.value); aplicarFiltro(); return; }
  const id = idDoJogoDe(e.target);
  if(id !== null && FICHAS[id]) atualizarConta(id);
  if(e.target.dataset && e.target.dataset.pickFilter){
    const q = QL.norm(e.target.value);
    document.querySelectorAll('#pickList .pick-item').forEach(it => { it.hidden = !!q && !QL.norm(it.textContent).includes(q); });
  }
});

document.addEventListener('change', (e) => {
  if(e.target.dataset && e.target.dataset.formacao) trocarFormacao(Number(e.target.dataset.formacao), e.target.value);
});

/* ---------- INIT ---------- */
if(accessToken) showMain();
