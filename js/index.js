/* ---------- SUPABASE (backoffice) ---------- */

async function supaGet(table, query){
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`
    }
  });
  if(!res.ok) throw new Error('Falha ao buscar ' + table);
  return res.json();
}

let MATCHES = [];
let SQUAD = [];

/* Estatísticas por jogador: vêm prontas da view player_stats (soma feita no banco).
   Se a view não existir/falhar, cai para o cálculo antigo a partir das escalações. */
async function loadSquad(){
  try{
    const rows = await supaGet('player_stats', 'select=name,jogos,gols,assist');
    return rows.map(p => ({ name: p.name, jogos: p.jogos, gols: p.gols, assist: p.assist }));
  }catch(e){
    const lineupRaw = await supaGet('lineup_entries', 'select=match_id,player_name,gols,assistencias');
    const agg = {};
    lineupRaw.forEach(row=>{
      const name = row.player_name;
      if(!agg[name]) agg[name] = { name, jogos: new Set(), gols: 0, assist: 0 };
      agg[name].jogos.add(row.match_id);
      agg[name].gols += row.gols || 0;
      agg[name].assist += row.assistencias || 0;
    });
    return Object.values(agg).map(p => ({ name: p.name, jogos: p.jogos.size, gols: p.gols, assist: p.assist }));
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
    score: (m.home_score !== null && m.away_score !== null) ? {home: m.home_score, away: m.away_score} : null
  }));

  SQUAD = squad;
}

function rankTop5(list, key){
  const sorted = [...list].sort((a,b)=>b[key]-a[key]);
  const top5 = [];
  let pos = 1;
  for(let i=0; i<sorted.length && pos<=5; ){
    const val = sorted[i][key];
    const tiedGroup = sorted.filter(p=>p[key]===val).filter(p=>!top5.includes(p));
    tiedGroup.forEach(p=> top5.push(p));
    i += tiedGroup.length;
    pos++;
  }
  return top5.map(p=>({...p, value:p[key]}));
}

function renderRankList(elId, list, key, label){
  const el = document.getElementById(elId);
  let html = '';
  let lastVal = null, pos = 0;
  list.forEach(p=>{
    if(p[key] !== lastVal){ pos++; lastVal = p[key]; }
    const tied = list.filter(x=>x[key]===p[key]).length > 1;
    html += `<div class="rank-row ${pos===1?'p1':''} ${tied?'tied':''}">
      <div class="rank-pos">${pos}º</div>
      <div class="rank-name">${esc(p.name)}<small>${p.jogos} jogos</small></div>
      <div class="rank-num">${p[key]}<span>${label}</span></div>
    </div>`;
  });
  el.innerHTML = html;
}

/* ---------- NÚMEROS DO TIME (calculado a partir dos resultados reais) ---------- */
function computeTeamStats(){
  const played = MATCHES.filter(m => m.score && m.opp);
  let vitorias = 0, empates = 0, derrotas = 0, golsPro = 0, golsContra = 0;
  played.forEach(m=>{
    golsPro += m.score.home;
    golsContra += m.score.away;
    if(m.score.home > m.score.away) vitorias++;
    else if(m.score.home < m.score.away) derrotas++;
    else empates++;
  });
  const jogos = played.length;
  const saldo = golsPro - golsContra;
  const aproveitamento = jogos > 0 ? ((vitorias*3 + empates) / (jogos*3) * 100) : 0;
  return { jogos, vitorias, empates, derrotas, golsPro, golsContra, saldo, aproveitamento };
}

function renderTeamStats(){
  const s = computeTeamStats();
  const aprovLabel = s.aproveitamento.toFixed(2).replace('.', ',') + '%';
  const saldoLabel = (s.saldo > 0 ? '+' : '') + s.saldo;
  const saldoClass = s.saldo > 0 ? 'win' : (s.saldo < 0 ? 'loss' : 'draw');
  document.getElementById('statsGrid').innerHTML = `
    <div class="stat-card"><div class="stat-num">${s.jogos}</div><div class="stat-label">Jogos</div></div>
    <div class="stat-card win"><div class="stat-num">${s.vitorias}</div><div class="stat-label">Vitórias</div></div>
    <div class="stat-card draw"><div class="stat-num">${s.empates}</div><div class="stat-label">Empates</div></div>
    <div class="stat-card loss"><div class="stat-num">${s.derrotas}</div><div class="stat-label">Derrotas</div></div>
    <div class="stat-card"><div class="stat-num">${s.golsPro}</div><div class="stat-label">Gols feitos</div></div>
    <div class="stat-card"><div class="stat-num">${s.golsContra}</div><div class="stat-label">Gols sofridos</div></div>
    <div class="stat-card ${saldoClass}"><div class="stat-num">${saldoLabel}</div><div class="stat-label">Saldo de gols</div></div>
    <div class="stat-card wide"><div class="stat-num">${aprovLabel}</div><div class="stat-label">Aproveitamento</div></div>
  `;
}

const WHATSAPP_NUMBER = '5511981096179';
const VENUE = 'Rua dos Italianos, 1261 – Bom Retiro';
const HORA = '21h';
const HORA_INICIO = 21; // hora (0-23) em que a bola rola — usada pra ligar o "AO VIVO"

const MESES = ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'];
const MESES_LONG = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
const DIAS_SEMANA = ['dom','seg','ter','qua','qui','sex','sáb'];

function parseDate(str){
  const [y,m,d] = str.split('-').map(Number);
  return new Date(y, m-1, d);
}
function todayMidnight(){
  const t = new Date();
  return new Date(t.getFullYear(), t.getMonth(), t.getDate());
}
function fmtLong(dt){
  return `${dt.getDate()} de ${MESES_LONG[dt.getMonth()]}`;
}

let today = todayMidnight();

/* placar agora vem direto do Supabase, sem cache local */


/* ---------- HERO: PRÓXIMO JOGO ---------- */
function renderNextMatch(){
  const el = document.getElementById('nextMatchCard');
  const next = MATCHES.find(m => parseDate(m.date) >= today && m.opp);
  if(!next){
    el.innerHTML = `<div class="eyebrow">Próximo jogo</div>
      <div class="body"><div class="info"><b>A definir</b><span>Fique de olho na agenda — novas datas em breve.</span></div></div>`;
    return;
  }
  const dt = parseDate(next.date);
  const now = new Date();

  // AO VIVO: no dia do jogo, a partir das 21h, até a virada do dia
  const isToday = dt.getTime() === today.getTime();
  const isLive = isToday && now.getHours() >= HORA_INICIO;

  if(isLive){
    el.classList.add('live');
    el.innerHTML = `
      <a href="partida.html?id=${next.id}" style="text-decoration:none; color:inherit; display:block;">
        <div class="eyebrow eyebrow-live"><span class="live-dot"></span>AO VIVO — BOLA ROLANDO</div>
        <div class="body">
          <div class="datebox"><div class="d">${String(dt.getDate()).padStart(2,'0')}</div><div class="m">${MESES[dt.getMonth()]}</div></div>
          <div class="info">
            <b>vs ${esc(next.opp)}</b>
            <span>${HORA} · ${VENUE} · Toque pra acompanhar a ficha técnica →</span>
          </div>
        </div>
      </a>`;
    return;
  }

  el.classList.remove('live');
  el.innerHTML = `
    <div class="eyebrow">${isToday ? 'Hoje tem jogo! 🍺⚽' : 'Próximo jogo'}</div>
    <div class="body">
      <div class="datebox"><div class="d">${String(dt.getDate()).padStart(2,'0')}</div><div class="m">${MESES[dt.getMonth()]}</div></div>
      <div class="info">
        <b>vs ${esc(next.opp)}</b>
        <span>${HORA} · ${VENUE}</span>
      </div>
    </div>`;
}

/* ---------- AGENDA (jogos futuros, agrupada por mês, colapsável) ---------- */
function renderAgenda(){
  const list = document.getElementById('agendaList');
  const upcoming = MATCHES.filter(m => parseDate(m.date) >= today);
  if(upcoming.length === 0){
    list.innerHTML = '<p class="no-slots">Novos jogos em breve. Volte em instantes!</p>';
    return;
  }

  // agrupar por mês/ano
  const groups = [];
  upcoming.forEach(m=>{
    const dt = parseDate(m.date);
    const key = dt.getFullYear() + '-' + dt.getMonth();
    let group = groups.find(g => g.key === key);
    if(!group){
      group = { key, year: dt.getFullYear(), month: dt.getMonth(), items: [] };
      groups.push(group);
    }
    group.items.push(m);
  });

  let html = '';
  groups.forEach((g, idx)=>{
    const bodyId = `month-body-${idx}`;
    let itemsHtml = '';
    g.items.forEach(m=>{
      const dt = parseDate(m.date);
      const dayNum = String(dt.getDate()).padStart(2,'0');
      const mon = MESES[dt.getMonth()];
      const wd = DIAS_SEMANA[dt.getDay()];
      if(m.folga){
        itemsHtml += `<a class="ticket folga" href="#marcar" onclick="goToMarcar('${esc(m.date)}')">
          <div class="stub"><div class="d">${dayNum}</div><div class="m">${mon}</div><div class="wd">${wd}</div></div>
          <div class="divider"></div>
          <div class="content"><div><div class="opp">Sem jogo</div><div class="meta">${esc(m.note||'')}</div></div></div>
        </a>`;
      } else if(m.open){
        itemsHtml += `<a class="ticket open" href="#marcar" onclick="goToMarcar('${esc(m.date)}')">
          <div class="stub"><div class="d">${dayNum}</div><div class="m">${mon}</div><div class="wd">${wd}</div></div>
          <div class="divider"></div>
          <div class="content"><div><div class="opp">Data disponível</div><div class="meta">${HORA} · ${VENUE}</div></div>
            <span class="badge badge-open">Marque já</span>
          </div>
        </a>`;
      } else {
        itemsHtml += `<a class="ticket" href="#marcar" onclick="goToMarcar('${esc(m.date)}')">
          <div class="stub"><div class="d">${dayNum}</div><div class="m">${mon}</div><div class="wd">${wd}</div></div>
          <div class="divider"></div>
          <div class="content"><div><div class="opp">vs ${esc(m.opp)}</div><div class="meta">${HORA} · ${VENUE}</div></div>
            <span class="badge badge-agendado">Confirmado</span>
          </div>
        </a>`;
      }
    });

    html += `<div class="month-group">
      <button type="button" class="month-toggle collapsed" onclick="toggleMonth('${bodyId}', this)">
        <span>${MESES_LONG[g.month]} ${g.year}</span>
        <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="month-body collapsed" id="${bodyId}">${itemsHtml}</div>
    </div>`;
  });

  list.innerHTML = html;
}

function toggleMonth(bodyId, btn){
  const body = document.getElementById(bodyId);
  const collapsed = body.classList.toggle('collapsed');
  btn.classList.toggle('collapsed', collapsed);
}

function goToMarcar(date){
  const select = document.getElementById('slotSelect');
  if(select && date){
    for(const opt of select.options){
      if(opt.value === date){ select.value = date; break; }
    }
  }
}

/* ---------- RESULTADOS (jogos passados, placar editável) ---------- */
function resultTag(home, away){
  if(home === '' || away === '' || home === null || away === null) return '';
  const h = Number(home), a = Number(away);
  if(h > a) return '<span class="result-tag tag-v">V</span>';
  if(h < a) return '<span class="result-tag tag-d">D</span>';
  return '<span class="result-tag tag-e">E</span>';
}

function renderResults(){
  const list = document.getElementById('resultsList');
  const past = MATCHES.filter(m => parseDate(m.date) < today && m.opp);

  if(past.length === 0){
    list.innerHTML = '<p class="no-slots">Ainda não há jogos finalizados.</p>';
    return;
  }

  const nowRef = new Date();
  const currentKey = nowRef.getFullYear() + '-' + nowRef.getMonth();

  // agrupar por mês/ano, do mais recente pro mais antigo
  const groups = [];
  past.slice().reverse().forEach(m=>{
    const dt = parseDate(m.date);
    const key = dt.getFullYear() + '-' + dt.getMonth();
    let group = groups.find(g => g.key === key);
    if(!group){
      group = { key, year: dt.getFullYear(), month: dt.getMonth(), items: [] };
      groups.push(group);
    }
    group.items.push(m);
  });

  let html = '';
  groups.forEach((g, idx)=>{
    const bodyId = `results-month-body-${idx}`;
    const isCurrent = g.key === currentKey;
    let itemsHtml = '';
    g.items.forEach(m=>{
      const dt = parseDate(m.date);
      const dayNum = String(dt.getDate()).padStart(2,'0');
      const mon = MESES[dt.getMonth()];
      const wd = DIAS_SEMANA[dt.getDay()];
      const home = m.score ? m.score.home : '';
      const away = m.score ? m.score.away : '';
      itemsHtml += `<a class="ticket" href="partida.html?id=${m.id}">
        <div class="stub"><div class="d">${dayNum}</div><div class="m">${mon}</div><div class="wd">${wd}</div></div>
        <div class="divider"></div>
        <div class="content">
          <div><div class="opp">vs ${esc(m.opp)}</div><div class="meta">Ver ficha técnica →</div></div>
          <div class="score-area">
            <div class="score">
              ${resultTag(home,away)}
              <span class="num">${home===''?'–':home}</span><span class="vs">x</span><span class="num">${away===''?'–':away}</span>
            </div>
          </div>
        </div>
      </a>`;
    });

    html += `<div class="month-group">
      <button type="button" class="month-toggle ${isCurrent ? '' : 'collapsed'}" onclick="toggleMonth('${bodyId}', this)">
        <span>${MESES_LONG[g.month]} ${g.year}</span>
        <svg class="chev" width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
      </button>
      <div class="month-body ${isCurrent ? '' : 'collapsed'}" id="${bodyId}">${itemsHtml}</div>
    </div>`;
  });

  list.innerHTML = html;
}

/* edição de placares/dados agora é feita pelo admin.html, com login de verdade */

/* ---------- FORMULÁRIO DE MARCAÇÃO ---------- */
function renderSlots(){
  const select = document.getElementById('slotSelect');
  const openSlots = MATCHES.filter(m => m.open && parseDate(m.date) >= today);
  if(openSlots.length === 0){
    document.getElementById('slotField').innerHTML = '<p class="no-slots">Sem datas livres no momento — fale com a gente pelo WhatsApp para ver a próxima abertura.</p>';
    document.getElementById('sendBtn').textContent = 'Falar no WhatsApp →';
    return;
  }
  select.innerHTML = openSlots.map(m=>{
    const dt = parseDate(m.date);
    return `<option value="${m.date}">${fmtLong(dt)} (quarta), ${HORA}</option>`;
  }).join('');
}

document.getElementById('bookingForm').addEventListener('submit', function(e){
  e.preventDefault();
  const team = document.getElementById('teamName').value.trim();
  const contact = document.getElementById('contactName').value.trim();
  const kitColor = document.getElementById('kitColor').value.trim();
  const select = document.getElementById('slotSelect');
  let dateLabel = 'uma das datas disponíveis';
  if(select && select.value){
    dateLabel = fmtLong(parseDate(select.value)) + ' (quarta-feira)';
  }
  const msg = `Olá! Aqui é ${contact}, do time ${team}. Nosso uniforme é na cor ${kitColor}. Gostaríamos de marcar um jogo contra o Inter de Litrão no dia ${dateLabel}, ${HORA}, na quadra da A.A. Anhangüera (${VENUE}). Aguardamos a confirmação! ⚽🍺`;
  const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(msg)}`;
  window.open(url, '_blank');
  document.getElementById('confirmMsg').style.display = 'block';
});

/* ---------- INIT ---------- */
async function init(){
  today = todayMidnight();
  const loadingIds = ['agendaList','resultsList','statsGrid','scorersList','assistsList'];
  loadingIds.forEach(id=>{
    document.getElementById(id).innerHTML = '<p class="no-slots">Carregando dados...</p>';
  });

  try{
    await Promise.all([loadData(), fetchPlayerSession()]);
  }catch(e){
    console.error(e);
    loadingIds.forEach(id=>{
      document.getElementById(id).innerHTML = '<p class="no-slots">Não foi possível carregar os dados agora. Puxe a tela pra atualizar ou tente novamente em instantes.</p>';
    });
    return;
  }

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

// Revisa o card a cada minuto: vira AO VIVO às 21h e trata a virada do dia,
// tudo sem a pessoa precisar recarregar a página.
setInterval(() => {
  if(!MATCHES.length) return;
  const novoHoje = todayMidnight();
  if(novoHoje.getTime() !== today.getTime()){
    // virou o dia (ex: quinta de madrugada): o jogo de ontem sai e entra o próximo
    today = novoHoje;
    renderNextMatch();
    renderAgenda();
    renderResults();
    renderSlots();
  } else {
    renderNextMatch();
  }
}, 60*1000);

// Atualiza os dados sozinho quando a pessoa volta pra aba depois de 10+ minutos
let lastLoad = Date.now();
document.addEventListener('visibilitychange', () => {
  if(document.visibilityState === 'visible' && Date.now() - lastLoad > 10*60*1000){
    lastLoad = Date.now();
    init();
  }
});
