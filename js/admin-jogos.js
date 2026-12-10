/* Admin: jogos e ficha técnica. Requer config.js, admin-common.js, admin-api.js e qualidade-logic.js. Sem handlers inline (delegação em data-act). */
let PLAYER_ROSTER = []; // vem da tabela 'roster' no Supabase
let MATCHES_CACHE = [];
let LINEUP_HIST = null; // todas as fichas (para sugerir camisa/posição e repetir a escalação anterior)
let novoSeq = 0;        // ids provisórios das linhas ainda não salvas
const expandedMatches = {}; // match_id -> bool
const $ = (id) => document.getElementById(id);

async function onAdminReady(){
  garantirListaPosicoes();
  await Promise.all([loadMatches(), loadPlayerRoster()]);
}

function garantirListaPosicoes(){
  if($('posList')) return;
  const dl = document.createElement('datalist');
  dl.id = 'posList';
  dl.innerHTML = Object.keys(QL.POSICOES).map(p => `<option value="${esc(p)}">`).join('');
  document.body.appendChild(dl);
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
    const rows = await restAll('lineup_entries?select=*&order=id.asc');
    const fichasPorJogo = {};
    rows.forEach(r => { (fichasPorJogo[r.match_id] = fichasPorJogo[r.match_id] || []).push(r); });

    const divergencias = [];
    MATCHES_CACHE.forEach(m => {
      const c = QL.conferirPlacar(m, fichasPorJogo[m.id]);
      if(c.interOk === false) divergencias.push({ id: m.id, date: m.date, opponent: m.opponent, home_score: m.home_score, golsJogadores: c.golsJogadores, contra: c.golsContraAdv });
    });

    if(divergencias.length === 0){
      banner.innerHTML = '<div class="audit-ok">✅ Todos os placares batem com os gols lançados na ficha técnica.</div>';
      return;
    }

    const itemsHtml = divergencias.map(d => {
      const dt = new Date(d.date + 'T12:00:00');
      const label = dt.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
      const ficha = d.contra ? `${d.golsJogadores} + ${d.contra} contra` : String(d.golsJogadores);
      return `<div class="audit-item" role="button" tabindex="0" data-act="go-audit" data-id="${d.id}">
        <span>${label} · vs ${esc(d.opponent || 'Adversário')}</span>
        <span><b>Placar: ${d.home_score}</b> · Ficha: ${ficha}</span>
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

/* Campo numérico com botões − e + (bom para o celular). O número continua digitável. */
function stepperHtml(id, rotulo, min, max, valor){
  return `<div class="stepper">
    <button type="button" class="step-btn" data-act="step" data-target="${id}" data-delta="-1" aria-label="Diminuir ${esc(rotulo)}">−</button>
    <input type="number" id="${id}" min="${min}" max="${max}" value="${valor}" inputmode="numeric">
    <button type="button" class="step-btn" data-act="step" data-target="${id}" data-delta="1" aria-label="Aumentar ${esc(rotulo)}">+</button>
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
    <div class="gc-field">
      <label for="gc-${m.id}" class="label-tight">Gol contra do adversário</label>
      ${stepperHtml(`gc-${m.id}`, 'gol contra do adversário', 0, 30, m.gols_contra_adv ?? 0)}
      <p class="field-hint">Gol que o adversário fez contra si mesmo: conta no placar do Inter, mas não é de nenhum jogador.</p>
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

/* Lê e valida os campos do jogo; ids = { opp, home, away, open, folga, note, gc? } (gc só existe ao editar) */
function lerJogo(ids){
  const dados = {
    opponent: lerTexto(ids.opp, 'Adversário', 80) || null,
    home_score: lerInt(ids.home, 'Gols Inter', { max: 99 }),
    away_score: lerInt(ids.away, 'Gols do adversário', { max: 99 }),
    is_open: $(ids.open).checked,
    is_folga: $(ids.folga).checked,
    note: lerTexto(ids.note, 'Observação', 200) || null,
  };
  if(ids.gc) dados.gols_contra_adv = lerInt(ids.gc, 'Gol contra do adversário', { max: 30, vazio: 0 });
  return dados;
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
    const body = lerJogo({ opp:`opp-${id}`, home:`home-${id}`, away:`away-${id}`, open:`open-${id}`, folga:`folga-${id}`, note:`note-${id}`, gc:`gc-${id}` });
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
    loadMatches();
  }catch(e){
    if(!e.expirada) avisar('Não foi possível excluir', erroTexto(e, 'Erro ao excluir'));
  }
}

/* ---------- FICHA TÉCNICA (escalação por jogo) ---------- */
async function carregarHistorico(){
  if(LINEUP_HIST) return LINEUP_HIST;
  try{ LINEUP_HIST = await restAll('lineup_entries?select=id,match_id,roster_id,player_name,shirt_number,position&order=id.desc'); }
  catch(e){ if(e.expirada) throw e; LINEUP_HIST = []; }
  return LINEUP_HIST;
}

/* camisa e posição que o jogador usou da última vez (por jogador do elenco) */
function ultimoDoJogador(rosterId){
  if(rosterId == null || !LINEUP_HIST) return null;
  return LINEUP_HIST.find(f => f.roster_id === rosterId) || null;
}

/* escalação do jogo anterior mais recente que tenha ficha */
function escalacaoAnterior(matchId){
  const atual = MATCHES_CACHE.find(m => m.id === matchId);
  if(!atual || !LINEUP_HIST) return [];
  const comFicha = new Set(LINEUP_HIST.map(f => f.match_id));
  const anterior = MATCHES_CACHE
    .filter(m => m.id !== matchId && m.date < atual.date && comFicha.has(m.id))
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  if(!anterior) return [];
  return LINEUP_HIST.filter(f => f.match_id === anterior.id).sort((a, b) => (a.shirt_number ?? 999) - (b.shirt_number ?? 999));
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
    el.innerHTML = `
      <div class="conta-placar" id="conta-${matchId}" role="status" aria-live="polite"></div>
      <div class="lineup-rows" id="lineupRows-${matchId}">${rows.map(p => lineupRowHtml(matchId, p, false)).join('')}</div>
      <p class="lineup-vazio" id="lineupVazio-${matchId}" ${rows.length ? 'hidden' : ''}>Nenhum jogador na ficha ainda. Use “Quem jogou?” logo abaixo.</p>
      ${pickerHtml(matchId, rows)}
      <div class="save-bar">
        <span class="save-status" id="fichaStatus-${matchId}" aria-live="polite">Sem alterações</span>
        <button class="btn btn-ouro" data-act="save-ficha" data-match="${matchId}">Salvar ficha</button>
      </div>
      <div id="lineupMsg-${matchId}" aria-live="polite"></div>`;
    el.querySelectorAll('.lineup-row').forEach(l => atualizarResumo(l.dataset.row));
    atualizarConta(matchId);
  }catch(e){
    if(!e.expirada) el.innerHTML = `<p class="error-msg">${esc(erroTexto(e, 'Erro ao carregar escalação'))}</p>`;
  }
}

function lineupRowHtml(matchId, p, novo){
  const id = p.id;
  return `<details class="lineup-row${novo ? ' lineup-nova' : ''}" id="lineup-${id}" data-sujo data-row="${id}" ${novo ? 'data-new="1" open' : ''}>
    <summary class="lr-sum">
      <span class="lr-badge" id="sumnum-${id}"></span>
      <span class="lr-who"><b id="sumname-${id}"></b><span class="lr-sub"><small id="sumpos-${id}"></small><span class="lr-pills" id="resumo-${id}"></span></span></span>
      <span class="lr-chev" aria-hidden="true">▾</span>
    </summary>
    <div class="lr-body">
      <div class="lr-head">
        <input type="number" class="lr-num" id="lnum-${id}" min="0" max="999" value="${p.shirt_number ?? ''}" placeholder="Nº" aria-label="Número da camisa">
        <input type="text" class="lr-name" id="lname-${id}" list="playerRosterList" maxlength="60" value="${esc(p.player_name||'')}" placeholder="Nome do jogador" aria-label="Nome do jogador" data-autofill>
        <input type="text" class="lr-pos" id="lpos-${id}" list="posList" maxlength="20" value="${esc(p.position||'')}" placeholder="Posição" aria-label="Posição">
      </div>
      <div class="stat-inputs">
        <div class="stat-cell"><label for="lgols-${id}">Gols</label>${stepperHtml(`lgols-${id}`, 'gols', 0, 50, p.gols ?? 0)}</div>
        <div class="stat-cell"><label for="lassist-${id}">Assistências</label>${stepperHtml(`lassist-${id}`, 'assistências', 0, 50, p.assistencias ?? 0)}</div>
        <div class="stat-cell"><label for="lam-${id}">Amarelo</label>${stepperHtml(`lam-${id}`, 'amarelos', 0, 10, p.amarelo ?? 0)}</div>
        <div class="stat-cell"><label for="lve-${id}">Vermelho</label>${stepperHtml(`lve-${id}`, 'vermelhos', 0, 10, p.vermelho ?? 0)}</div>
        <div class="stat-cell"><label for="lgc-${id}">Gol contra</label>${stepperHtml(`lgc-${id}`, 'gols contra', 0, 10, p.gols_contra ?? 0)}</div>
      </div>
      <div class="lr-foot">
        <label class="mvp-label"><input type="checkbox" class="mvp-box" id="lmvp-${id}" ${p.mvp ? 'checked' : ''}> MVP da partida</label>
        <button type="button" class="lr-del" data-act="delete-lineup" data-match="${matchId}" data-row="${id}">Remover da ficha</button>
      </div>
    </div>
  </details>`;
}

/* Linha fechada: número, nome, posição e selos com o que o jogador fez */
function atualizarResumo(id){
  const el = $(`resumo-${id}`); if(!el) return;
  const v = (p) => ($(`${p}-${id}`) || {}).value || '';
  const n = (p) => Number(v(p)) || 0;
  $(`sumnum-${id}`).textContent = v('lnum').trim() || '–';
  $(`sumname-${id}`).textContent = v('lname').trim() || 'Jogador novo';
  $(`sumpos-${id}`).textContent = v('lpos').trim();
  const selos = [];
  if(n('lgols')) selos.push(`<span class="pill pill-gol">${n('lgols')} gol${n('lgols') === 1 ? '' : 's'}</span>`);
  if(n('lassist')) selos.push(`<span class="pill">${n('lassist')} ast</span>`);
  if(n('lam')) selos.push(`<span class="pill pill-am" title="Amarelo">${n('lam')}</span>`);
  if(n('lve')) selos.push(`<span class="pill pill-vm" title="Vermelho">${n('lve')}</span>`);
  if(n('lgc')) selos.push(`<span class="pill pill-gc">${n('lgc')} contra</span>`);
  if($(`lmvp-${id}`) && $(`lmvp-${id}`).checked) selos.push('<span class="pill pill-mvp">MVP</span>');
  el.innerHTML = selos.join('') || '<span class="pill-vazio">sem lances</span>';
}

/* "Quem jogou?": escolhe do elenco, em vez de digitar nome por nome */
function pickerHtml(matchId, rows){
  const naFicha = new Set(rows.map(r => r.roster_id).filter(x => x != null));
  const nomesNaFicha = new Set(rows.map(r => QL.norm(r.player_name)));
  const itens = PLAYER_ROSTER
    .filter(p => !naFicha.has(p.id) && !nomesNaFicha.has(QL.norm(p.name)))
    .map(p => `<label class="pick-item"><input type="checkbox" value="${p.id}"> <span>${esc(p.name)}</span> <small>${esc(p.position || '')}</small></label>`)
    .join('');
  return `<details class="quem-jogou" id="picker-${matchId}" ${rows.length ? '' : 'open'}>
    <summary>Quem jogou? Adicionar jogadores à ficha</summary>
    <div class="picker-body">
      <label for="pickSearch-${matchId}">Buscar no elenco</label>
      <input type="text" id="pickSearch-${matchId}" data-pick-filter="${matchId}" placeholder="Digite parte do nome" autocomplete="off">
      <div class="pick-list" id="pickList-${matchId}">${itens || '<p class="loading loading-sm">Todos do elenco já estão na ficha.</p>'}</div>
      <div class="row-actions">
        <button type="button" class="btn btn-ouro btn-sm" data-act="picker-add" data-match="${matchId}">Adicionar marcados</button>
        <button type="button" class="btn btn-outline btn-sm" data-act="repeat-last" data-match="${matchId}">Repetir escalação do último jogo</button>
      </div>
      <div class="avulso">
        <label for="newlname-${matchId}">Jogador fora do elenco (avulso)</label>
        <div class="avulso-row">
          <input type="text" id="newlname-${matchId}" list="playerRosterList" maxlength="60" placeholder="Nome do jogador" autocomplete="off">
          <button type="button" class="btn btn-outline btn-sm" data-act="add-lineup" data-match="${matchId}">Adicionar à ficha</button>
        </div>
      </div>
      <div id="lineupAddMsg-${matchId}" aria-live="polite"></div>
    </div>
  </details>`;
}

/* Põe linhas novas na ficha (ainda não salvas) */
function adicionarLinhas(matchId, itens){
  const box = $(`lineupRows-${matchId}`);
  if(!box || !itens.length) return 0;
  const jaTem = new Set([...box.querySelectorAll('.lr-name')].map(i => QL.norm(i.value)));
  let n = 0, ultimo = null;
  itens.forEach(it => {
    if(!it.player_name || jaTem.has(QL.norm(it.player_name))) return;
    jaTem.add(QL.norm(it.player_name));
    const p = { id: 'n' + (++novoSeq), player_name: it.player_name, shirt_number: it.shirt_number ?? null, position: it.position || '', gols: 0, assistencias: 0, amarelo: 0, vermelho: 0, gols_contra: 0, mvp: false };
    box.insertAdjacentHTML('beforeend', lineupRowHtml(matchId, p, true));
    const linha = $(`lineup-${p.id}`);
    linha.dataset.alterado = '1';
    atualizarResumo(p.id);
    ultimo = linha;
    n++;
  });
  if(n){
    const vazio = $(`lineupVazio-${matchId}`); if(vazio) vazio.hidden = true;
    atualizarStatusFicha(matchId); atualizarConta(matchId);
    if(ultimo) ultimo.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  return n;
}

function pickerAdd(matchId){
  const msgEl = $(`lineupAddMsg-${matchId}`);
  const marcados = [...document.querySelectorAll(`#pickList-${matchId} input[type=checkbox]:checked`)];
  if(!marcados.length){ msgEl.innerHTML = '<p class="error-msg">Marque quem jogou na lista.</p>'; return; }
  const itens = marcados.map(cb => {
    const r = PLAYER_ROSTER.find(p => String(p.id) === cb.value);
    const ult = r ? ultimoDoJogador(r.id) : null;
    return r ? { player_name: r.name, shirt_number: ult ? ult.shirt_number : null, position: (ult && ult.position) || r.position || '' } : null;
  }).filter(Boolean);
  const n = adicionarLinhas(matchId, itens);
  marcados.forEach(cb => { cb.closest('.pick-item').remove(); });
  msgEl.innerHTML = `<p class="success-msg">${n} jogador(es) na ficha. Ajuste gols e cartões e toque em Salvar ficha.</p>`;
}

function repetirUltima(matchId){
  const msgEl = $(`lineupAddMsg-${matchId}`);
  const anterior = escalacaoAnterior(matchId);
  if(!anterior.length){ msgEl.innerHTML = '<p class="error-msg">Não há ficha de jogo anterior para copiar.</p>'; return; }
  const n = adicionarLinhas(matchId, anterior.map(f => ({ player_name: f.player_name, shirt_number: f.shirt_number, position: f.position })));
  msgEl.innerHTML = n
    ? `<p class="success-msg">${n} jogador(es) copiados do jogo anterior, com gols e cartões zerados. Toque em Salvar ficha.</p>`
    : '<p class="error-msg">Todos do jogo anterior já estão nesta ficha.</p>';
}

function addAvulso(matchId){
  const msgEl = $(`lineupAddMsg-${matchId}`);
  const campo = $(`newlname-${matchId}`);
  const nome = campo.value.trim();
  if(!nome){ msgEl.innerHTML = '<p class="error-msg">Digite o nome do jogador.</p>'; return; }
  const achado = findRosterByName(nome);
  const ult = achado ? ultimoDoJogador(achado.id) : null;
  const n = adicionarLinhas(matchId, [{ player_name: (achado || {}).name || nome, shirt_number: ult ? ult.shirt_number : null, position: (ult && ult.position) || (achado && achado.position) || '' }]);
  msgEl.innerHTML = n ? '' : '<p class="error-msg">Esse jogador já está na ficha.</p>';
  if(n) campo.value = '';
}

/* Lê e valida uma linha da ficha (ids lnum-ID, lname-ID, ...) */
function lerFicha(sufixo){
  const nomeDigitado = lerTexto(`lname-${sufixo}`, 'Nome do jogador', 60);
  const achado = findRosterByName(nomeDigitado);
  return {
    shirt_number: lerInt(`lnum-${sufixo}`, 'Camisa', { max: 999 }),
    position: lerTexto(`lpos-${sufixo}`, 'Posição', 20) || null,
    player_name: (achado || {}).name || nomeDigitado,
    roster_id: (achado || {}).id ?? null,
    gols: lerInt(`lgols-${sufixo}`, 'Gols', { max: 50, vazio: 0 }),
    assistencias: lerInt(`lassist-${sufixo}`, 'Assistências', { max: 50, vazio: 0 }),
    amarelo: lerInt(`lam-${sufixo}`, 'Amarelos', { max: 10, vazio: 0 }),
    vermelho: lerInt(`lve-${sufixo}`, 'Vermelhos', { max: 10, vazio: 0 }),
    gols_contra: lerInt(`lgc-${sufixo}`, 'Gols contra', { max: 10, vazio: 0 }),
    mvp: $(`lmvp-${sufixo}`).checked,
  };
}

/* Salva a ficha inteira de uma vez. Primeiro as alterações (repetir é seguro), por último os jogadores novos
   num único envio: se algo falhar, nada fica pela metade e dá para tentar de novo. */
async function saveFicha(matchId, btn){
  const msgEl = $(`lineupMsg-${matchId}`);
  const linhas = [...document.querySelectorAll(`#lineupRows-${matchId} .lineup-row`)];
  let nSalvos = 0;
  const r = await runAction(btn, msgEl, async () => {
    const alteracoes = [], novos = [];
    linhas.forEach(linha => {
      const id = linha.dataset.row;
      const nome = $(`lname-${id}`).value.trim() || 'Jogador sem nome';
      let corpo;
      try{ corpo = lerFicha(id); }
      catch(e){ if(e.validacao) e.message = `${nome}: ${e.message}`; throw e; }
      if(!corpo.player_name) throw validacao('Há um jogador sem nome na ficha.');
      if(linha.dataset.new) novos.push({ match_id: Number(matchId), ...corpo });
      else if(linha.dataset.alterado) alteracoes.push({ id, corpo });
    });
    if(!alteracoes.length && !novos.length) throw validacao('Nada para salvar: a ficha não tem alterações.');
    for(const a of alteracoes){
      await api(`lineup_entries?id=eq.${Number(a.id)}`, { method: 'PATCH', body: a.corpo, headers: { Prefer: 'return=minimal' } });
    }
    if(novos.length) await api('lineup_entries', { method: 'POST', body: novos, headers: { Prefer: 'return=minimal' } });
    nSalvos = alteracoes.length + novos.length;
  }, { erro: 'Erro ao salvar a ficha' });
  if(!r.ok) return;
  linhas.forEach(l => limparAlterado(l));
  LINEUP_HIST = null;
  await loadLineup(matchId);
  runAudit();
  const novoMsg = $(`lineupMsg-${matchId}`);
  if(novoMsg){
    novoMsg.innerHTML = `<p class="success-msg">Ficha salva! (${nSalvos} linha${nSalvos === 1 ? '' : 's'})</p>`;
    setTimeout(() => { if(novoMsg.isConnected) novoMsg.innerHTML = ''; }, 3000);
  }
}

async function deleteLineupRow(matchId, rowId){
  const linha = $(`lineup-${rowId}`);
  if(linha && linha.dataset.new){ // ainda não foi salva: basta tirar da tela
    linha.remove();
    atualizarStatusFicha(matchId); atualizarConta(matchId);
    return;
  }
  if(!await confirmar('Remover da ficha?', '<p>Remover este jogador da ficha técnica deste jogo?</p><p>Os votos de craque que ele recebeu <b>neste jogo</b> também serão apagados. Essa ação não pode ser desfeita.</p>', 'Remover')) return;
  try{
    await api(`lineup_entries?id=eq.${Number(rowId)}`, { method: 'DELETE' });
    LINEUP_HIST = null;
    loadLineup(matchId);
    runAudit();
  }catch(e){
    if(!e.expirada) avisar('Não foi possível remover', erroTexto(e, 'Erro ao excluir'));
  }
}

/* ---------- conta do placar (sempre à vista) ---------- */
function numDe(id){ const el = $(id); const v = el ? el.value.trim() : ''; return v === '' ? null : Number(v); }
function somaCampos(matchId, prefixo){
  return [...document.querySelectorAll(`#lineupRows-${matchId} input[id^="${prefixo}-"]`)].reduce((s, i) => s + (Number(i.value) || 0), 0);
}

function atualizarConta(matchId){
  const el = $(`conta-${matchId}`);
  if(!el) return;
  const jogadores = somaCampos(matchId, 'lgols');
  const contraInter = somaCampos(matchId, 'lgc');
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
  if(!st) return;
  const n = document.querySelectorAll(`#lineupRows-${matchId} [data-alterado]`).length;
  st.textContent = n ? `${n} linha${n === 1 ? '' : 's'} com alterações não salvas` : 'Sem alterações';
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

/* Ao escolher um nome do elenco numa linha, sugere camisa e posição usadas antes (só se estiverem vazias) */
function autofillLinha(nameInput){
  const id = nameInput.id.replace('lname-', '');
  const achado = findRosterByName(nameInput.value);
  if(!achado) return;
  const ult = ultimoDoJogador(achado.id);
  const pos = $(`lpos-${id}`), num = $(`lnum-${id}`);
  if(pos && !pos.value) pos.value = (ult && ult.position) || achado.position || '';
  if(num && !num.value && ult && ult.shirt_number != null) num.value = ult.shirt_number;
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
  else if(act === 'add-match') addMatch(b);
  else if(act === 'save-match') saveMatch(Number(b.dataset.id), b);
  else if(act === 'delete-match') deleteMatch(Number(b.dataset.id));
  else if(act === 'save-ficha') saveFicha(Number(b.dataset.match), b);
  else if(act === 'delete-lineup') deleteLineupRow(Number(b.dataset.match), b.dataset.row);
  else if(act === 'add-lineup') addAvulso(Number(b.dataset.match));
  else if(act === 'picker-add') pickerAdd(Number(b.dataset.match));
  else if(act === 'repeat-last') repetirUltima(Number(b.dataset.match));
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
  const id = idDoJogoDe(e.target);
  if(id !== null){ atualizarConta(id); atualizarStatusFicha(id); }
  const linha = e.target.closest && e.target.closest('.lineup-row'); if(linha) atualizarResumo(linha.dataset.row);
  const filtro = e.target.dataset && e.target.dataset.pickFilter;
  if(filtro){
    const q = QL.norm(e.target.value);
    document.querySelectorAll(`#pickList-${filtro} .pick-item`).forEach(it => { it.hidden = q && !QL.norm(it.textContent).includes(q); });
  }
});

document.addEventListener('change', (e) => {
  if(e.target.matches('input[data-autofill]')) autofillLinha(e.target);
  // MVP é um só por partida: marcar um desmarca os outros
  if(e.target.matches('.mvp-box') && e.target.checked){
    const caixa = e.target.closest('.lineup-rows');
    caixa.querySelectorAll('.mvp-box').forEach(o => {
      if(o !== e.target && o.checked){ o.checked = false; const l = o.closest('.lineup-row'); l.dataset.alterado = '1'; atualizarResumo(l.dataset.row); }
    });
    const id = idDoJogoDe(e.target); if(id !== null) atualizarStatusFicha(id);
  }
});

/* ---------- INIT ---------- */
if(accessToken) showMain();
