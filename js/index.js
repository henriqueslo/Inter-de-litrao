/* Home (index.html): agenda, resultados, números do time, artilharia e marcação de jogo.
   Depende de config.js (SUPABASE_*) e conta.js (esc, sessão do jogador). */

/* ---------- SUPABASE (leitura pública) ---------- */

const FETCH_TIMEOUT_MS = 10000;

/** GET no PostgREST com tempo limite, para a página nunca ficar "carregando" para sempre. */
async function supaGet(table, query){
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
      signal: ctrl.signal
    });
    if(!res.ok) throw new Error(`Falha ao buscar ${table} (HTTP ${res.status})`);
    return await res.json();
  }finally{
    clearTimeout(timer);
  }
}

let MATCHES = [];
let SQUAD = [];

/* Estatísticas por jogador: vêm prontas da view player_stats (soma feita no banco).
   Se a view não existir/falhar, cai para o cálculo a partir das escalações. */
async function loadSquad(){
  try{
    const rows = await supaGet('player_stats', 'select=name,jogos,gols,assist');
    return rows.map(({ name, jogos, gols, assist }) => ({ name, jogos, gols, assist }));
  }catch(e){
    const lineupRaw = await supaGet('lineup_entries', 'select=match_id,player_name,gols,assistencias');
    const agg = new Map();
    for(const row of lineupRaw){
      const p = agg.get(row.player_name) ?? { name: row.player_name, partidas: new Set(), gols: 0, assist: 0 };
      p.partidas.add(row.match_id);
      p.gols += row.gols ?? 0;
      p.assist += row.assistencias ?? 0;
      agg.set(row.player_name, p);
    }
    return [...agg.values()].map(p => ({ name: p.name, jogos: p.partidas.size, gols: p.gols, assist: p.assist }));
  }
}

async function loadData(){
  const [matchesRaw, squad] = await Promise.all([
    supaGet('matches', 'select=*&order=date.asc'),
    loadSquad()
  ]);

  MATCHES = matchesRaw.map(m => ({
    id: m.id,
    date: m.date,
    opp: m.opponent,
    open: m.is_open,
    folga: m.is_folga,
    note: m.note,
    score: (m.home_score !== null && m.away_score !== null) ? { home: m.home_score, away: m.away_score } : null
  }));
  SQUAD = squad;
}

/* ---------- CONSTANTES E DATAS ---------- */
const WHATSAPP_NUMBER = '5511981096179';
const VENUE = 'Rua dos Italianos, 1261 – Bom Retiro';
const HORA = '21h';
const HORA_INICIO = 21; // hora (0-23) em que a bola rola — liga o "AO VIVO"

const MESES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const MESES_LONG = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const DIAS_SEMANA = ['dom','seg','ter','qua','qui','sex','sáb'];

function parseDate(str){
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}
function todayMidnight(){
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}
function fmtLong(dt){
  return `${dt.getDate()} de ${MESES_LONG[dt.getMonth()]}`;
}
const pad2 = n => String(n).padStart(2, '0');

let today = todayMidnight();

/* ---------- RANKING ---------- */

/** Top 5 por posição: jogadores empatados dividem a posição e todos entram. */
function rankTop5(list, key){
  const sorted = [...list].sort((a, b) => b[key] - a[key]);
  const out = [];
  let pos = 0, last = null;
  for(const p of sorted){
    if(p[key] !== last){ pos++; last = p[key]; }
    if(pos > 5) break;
    out.push({ ...p, pos, tied: false });
  }
  const count = new Map();
  out.forEach(p => count.set(p[key], (count.get(p[key]) ?? 0) + 1));
  out.forEach(p => { p.tied = count.get(p[key]) > 1; });
  return out;
}

function renderRankList(elId, list, key, label){
  const el = document.getElementById(elId);
  if(!list.length){
    el.innerHTML = '<p class="no-slots">Ainda sem números por aqui.</p>';
    return;
  }
  el.innerHTML = list.map(p => `
    <div class="rank-row ${p.pos === 1 ? 'p1' : ''} ${p.tied ? 'tied' : ''}">
      <div class="rank-pos" aria-label="${p.pos}º lugar">${p.pos}º</div>
      <div class="rank-name">${esc(p.name)}<small>${p.jogos} jogo${p.jogos === 1 ? '' : 's'}</small></div>
      <div class="rank-num">${p[key]}<span>${label}</span></div>
    </div>`).join('');
}

/* ---------- NÚMEROS DO TIME ---------- */
function computeTeamStats(){
  const played = MATCHES.filter(m => m.score && m.opp);
  let vitorias = 0, empates = 0, derrotas = 0, golsPro = 0, golsContra = 0;
  for(const m of played){
    golsPro += m.score.home;
    golsContra += m.score.away;
    if(m.score.home > m.score.away) vitorias++;
    else if(m.score.home < m.score.away) derrotas++;
    else empates++;
  }
  const jogos = played.length;
  const aproveitamento = jogos > 0 ? (vitorias * 3 + empates) / (jogos * 3) * 100 : 0;
  return { jogos, vitorias, empates, derrotas, golsPro, golsContra, saldo: golsPro - golsContra, aproveitamento };
}

function renderTeamStats(){
  const s = computeTeamStats();
  const aprov = s.aproveitamento.toFixed(0) + '%';
  const saldo = (s.saldo > 0 ? '+' : '') + s.saldo;
  const saldoClass = s.saldo > 0 ? 'win' : (s.saldo < 0 ? 'loss' : 'draw');
  const card = (num, label, cls = '') =>
    `<div class="stat-card ${cls}"><div class="stat-num">${num}</div><div class="stat-label">${label}</div></div>`;
  document.getElementById('statsGrid').innerHTML = [
    card(s.jogos, 'Jogos'),
    card(s.vitorias, 'Vitórias', 'win'),
    card(s.empates, 'Empates', 'draw'),
    card(s.derrotas, 'Derrotas', 'loss'),
    card(s.golsPro, 'Gols feitos'),
    card(s.golsContra, 'Gols sofridos'),
    card(saldo, 'Saldo de gols', saldoClass),
    card(aprov, 'Aproveitamento')
  ].join('');
}

/* ---------- HERO: PRÓXIMO JOGO ---------- */
function renderNextMatch(){
  const wrap = document.getElementById('nextMatchCard');
  const next = MATCHES.find(m => parseDate(m.date) >= today && m.opp);
  if(!next){
    wrap.classList.remove('live');
    wrap.innerHTML = `<div class="nm">
      <div class="nm-label">Próximo jogo</div>
      <div class="nm-info"><b>A definir</b><span>Fique de olho na agenda — novas datas em breve.</span></div>
    </div>`;
    return;
  }
  const dt = parseDate(next.date);
  const isToday = dt.getTime() === today.getTime();
  // AO VIVO: no dia do jogo, a partir das 21h, até a virada do dia
  const isLive = isToday && new Date().getHours() >= HORA_INICIO;

  const body = `
    <div class="nm-body">
      <div class="nm-date"><div class="d">${pad2(dt.getDate())}</div><div class="m">${MESES[dt.getMonth()]}</div></div>
      <div class="nm-info">
        <b>vs ${esc(next.opp)}</b>
        <span>${DIAS_SEMANA[dt.getDay()]} · ${HORA} · ${VENUE}</span>
        ${isLive ? '<span class="nm-more">Acompanhar a ficha técnica →</span>' : ''}
      </div>
    </div>`;

  wrap.classList.toggle('live', isLive);
  wrap.innerHTML = isLive
    ? `<a class="nm" href="partida.html?id=${next.id}"><div class="nm-label"><span class="live-dot" aria-hidden="true"></span>Ao vivo — bola rolando</div>${body}</a>`
    : `<div class="nm"><div class="nm-label">${isToday ? 'Hoje tem jogo' : 'Próximo jogo'}</div>${body}</div>`;
}

/* ---------- AGRUPAMENTO POR MÊS (agenda e resultados) ---------- */
function groupByMonth(matches){
  const groups = new Map();
  for(const m of matches){
    const dt = parseDate(m.date);
    const key = `${dt.getFullYear()}-${dt.getMonth()}`;
    if(!groups.has(key)) groups.set(key, { key, year: dt.getFullYear(), month: dt.getMonth(), items: [] });
    groups.get(key).items.push(m);
  }
  return [...groups.values()];
}

function monthGroupHtml(group, bodyId, expanded, rowsHtml){
  const n = group.items.length;
  return `<div class="month-group">
    <button type="button" class="month-toggle ${expanded ? '' : 'collapsed'}" data-toggle="${bodyId}" aria-expanded="${expanded}" aria-controls="${bodyId}">
      <span>${MESES_LONG[group.month]} ${group.year}<span class="count">· ${n} jogo${n === 1 ? '' : 's'}</span></span>
      <svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="month-body ${expanded ? '' : 'collapsed'}" id="${bodyId}"><div class="month-inner">${rowsHtml}</div></div>
  </div>`;
}

function dateCell(dt){
  return `<div class="mr-date"><span class="d">${pad2(dt.getDate())}</span><span class="m">${MESES[dt.getMonth()]} · ${DIAS_SEMANA[dt.getDay()]}</span></div>`;
}

/* ---------- AGENDA (jogos futuros) ---------- */
function agendaRowHtml(m){
  const dt = parseDate(m.date);
  const date = dateCell(dt);
  const href = `href="#marcar" data-date="${esc(m.date)}"`;
  if(m.folga){
    return `<a class="match-row folga" ${href}>${date}
      <div class="mr-main"><div class="opp">Sem jogo</div><div class="meta">${esc(m.note || '')}</div></div></a>`;
  }
  if(m.open){
    return `<a class="match-row open" ${href}>${date}
      <div class="mr-main"><div class="opp">Data disponível</div><div class="meta">${HORA} · ${VENUE}</div></div>
      <div class="mr-side"><span class="chip chip-open">Marque já</span></div></a>`;
  }
  return `<a class="match-row" ${href}>${date}
    <div class="mr-main"><div class="opp">vs ${esc(m.opp)}</div><div class="meta">${HORA} · ${VENUE}</div></div>
    <div class="mr-side"><span class="chip chip-ok">Confirmado</span></div></a>`;
}

function renderAgenda(){
  const list = document.getElementById('agendaList');
  const upcoming = MATCHES.filter(m => parseDate(m.date) >= today);
  if(!upcoming.length){
    list.innerHTML = '<p class="no-slots">Novos jogos em breve. Volte em instantes!</p>';
    return;
  }
  list.innerHTML = groupByMonth(upcoming)
    .map((g, i) => monthGroupHtml(g, `month-body-${i}`, i === 0, g.items.map(agendaRowHtml).join('')))
    .join('');
}

/* ---------- RESULTADOS (jogos passados) ---------- */
function resultTag(score){
  if(!score) return '';
  if(score.home > score.away) return '<span class="result-tag tag-v">V</span>';
  if(score.home < score.away) return '<span class="result-tag tag-d">D</span>';
  return '<span class="result-tag tag-e">E</span>';
}

function resultRowHtml(m){
  const dt = parseDate(m.date);
  const h = m.score ? m.score.home : '–';
  const a = m.score ? m.score.away : '–';
  return `<a class="match-row" href="partida.html?id=${m.id}">${dateCell(dt)}
    <div class="mr-main"><div class="opp">vs ${esc(m.opp)}</div><div class="meta">Ver ficha técnica</div></div>
    <div class="mr-side">${resultTag(m.score)}<div class="score"><span class="num">${h}</span><span class="vs">x</span><span class="num">${a}</span></div></div></a>`;
}

function renderResults(){
  const list = document.getElementById('resultsList');
  const past = MATCHES.filter(m => parseDate(m.date) < today && m.opp);
  if(!past.length){
    list.innerHTML = '<p class="no-slots">Ainda não há jogos finalizados.</p>';
    return;
  }
  const ref = new Date();
  const currentKey = `${ref.getFullYear()}-${ref.getMonth()}`;
  // do mais recente para o mais antigo; só o mês atual (ou o mais recente) abre sozinho
  const groups = groupByMonth(past.slice().reverse());
  const openKey = groups.some(g => g.key === currentKey) ? currentKey : groups[0].key;
  list.innerHTML = groups
    .map((g, i) => monthGroupHtml(g, `results-month-body-${i}`, g.key === openKey, g.items.map(resultRowHtml).join('')))
    .join('');
}

/* ---------- INTERAÇÕES (delegação: sem onclick inline no HTML) ---------- */
function toggleMonth(btn){
  const body = document.getElementById(btn.dataset.toggle);
  const collapsed = body.classList.toggle('collapsed');
  btn.classList.toggle('collapsed', collapsed);
  btn.setAttribute('aria-expanded', String(!collapsed));
}

function goToMarcar(date){
  const select = document.getElementById('slotSelect');
  if(select && date && [...select.options].some(o => o.value === date)) select.value = date;
}

document.addEventListener('click', e => {
  const toggle = e.target.closest('[data-toggle]');
  if(toggle){ toggleMonth(toggle); return; }
  const row = e.target.closest('a[data-date]');
  if(row) goToMarcar(row.dataset.date);
});

/* ---------- FORMULÁRIO DE MARCAÇÃO ---------- */
function renderSlots(){
  const select = document.getElementById('slotSelect');
  const openSlots = MATCHES.filter(m => m.open && parseDate(m.date) >= today);
  if(!openSlots.length){
    document.getElementById('slotField').innerHTML = '<p class="no-slots">Sem datas livres no momento — fale com a gente pelo WhatsApp para ver a próxima abertura.</p>';
    document.getElementById('sendBtn').textContent = 'Falar no WhatsApp →';
    return;
  }
  select.innerHTML = openSlots.map(m => {
    const dt = parseDate(m.date);
    return `<option value="${esc(m.date)}">${fmtLong(dt)} (${DIAS_SEMANA[dt.getDay()]}), ${HORA}</option>`;
  }).join('');
}

document.getElementById('bookingForm').addEventListener('submit', e => {
  e.preventDefault();
  const team = document.getElementById('teamName').value.trim();
  const contact = document.getElementById('contactName').value.trim();
  const kitColor = document.getElementById('kitColor').value.trim();
  const select = document.getElementById('slotSelect');
  let dateLabel = 'uma das datas disponíveis';
  if(select?.value){
    const dt = parseDate(select.value);
    dateLabel = `${fmtLong(dt)} (${DIAS_SEMANA[dt.getDay()]})`;
  }
  const msg = `Olá! Aqui é ${contact}, do time ${team}. Nosso uniforme é na cor ${kitColor}. Gostaríamos de marcar um jogo contra o Inter de Litrão no dia ${dateLabel}, ${HORA}, na quadra da A.A. Anhangüera (${VENUE}). Aguardamos a confirmação! ⚽🍺`;
  window.open(`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
  document.getElementById('confirmMsg').style.display = 'block';
});

/* ---------- INIT ---------- */
const LOADING_IDS = ['agendaList', 'resultsList', 'statsGrid', 'scorersList', 'assistsList'];
let lastLoad = Date.now();

async function init(){
  today = todayMidnight();
  LOADING_IDS.forEach(id => {
    document.getElementById(id).innerHTML = '<p class="no-slots" role="status">Carregando dados...</p>';
  });

  try{
    await Promise.all([loadData(), fetchPlayerSession()]);
  }catch(e){
    console.error(e);
    LOADING_IDS.forEach(id => {
      document.getElementById(id).innerHTML = '<p class="no-slots">Não foi possível carregar os dados agora. Puxe a tela pra atualizar ou tente novamente em instantes.</p>';
    });
    return;
  }

  lastLoad = Date.now();
  renderNextMatch();
  renderTeamStats();
  renderAgenda();
  renderResults();
  renderSlots();
  renderRankList('scorersList', rankTop5(SQUAD, 'gols'), 'gols', 'gols');
  renderRankList('assistsList', rankTop5(SQUAD, 'assist'), 'assist', 'assist.');
  renderAccountLink();
}

init();

// Revisa o card a cada minuto: vira AO VIVO às 21h e trata a virada do dia sem recarregar.
setInterval(() => {
  if(!MATCHES.length) return;
  const novoHoje = todayMidnight();
  if(novoHoje.getTime() !== today.getTime()){
    today = novoHoje;
    renderNextMatch();
    renderAgenda();
    renderResults();
    renderSlots();
  }else{
    renderNextMatch();
  }
}, 60 * 1000);

// Atualiza os dados quando a pessoa volta para a aba depois de 10+ minutos
document.addEventListener('visibilitychange', () => {
  if(document.visibilityState === 'visible' && Date.now() - lastLoad > 10 * 60 * 1000) init();
});
