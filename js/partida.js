function headers(){
  return { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };
}

function resultTagHtml(home, away){
  if(home === null || away === null) return '';
  if(home > away) return '<span class="result-tag tag-v">Vitória</span>';
  if(home < away) return '<span class="result-tag tag-d">Derrota</span>';
  return '<span class="result-tag tag-e">Empate</span>';
}

function fmtDate(dateStr){
  const [y,m,d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m-1, d);
  const dias = ['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
  const meses = ['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'];
  return `${dt.getDate()} de ${meses[dt.getMonth()]} de ${dt.getFullYear()} (${dias[dt.getDay()]})`;
}

function playerRowHtml(p){
  const badges = [];
  if(p.gols > 0) badges.push(`<span class="badge-chip">${p.gols} gol${p.gols===1?'':'s'}</span>`);
  if(p.gols_contra > 0) badges.push(`<span class="badge-chip">${p.gols_contra} gol${p.gols_contra===1?'':'s'} contra</span>`);
  if(p.assistencias > 0) badges.push(`<span class="badge-chip">${p.assistencias} assist.</span>`);
  if(p.amarelo > 0) badges.push(`<span class="badge-chip yellow">${p.amarelo} amarelo${p.amarelo===1?'':'s'}</span>`);
  if(p.vermelho > 0) badges.push(`<span class="badge-chip red">${p.vermelho} vermelho${p.vermelho===1?'':'s'}</span>`);
  return `<div class="player-row">
    <div class="num">${p.shirt_number ?? '-'}</div>
    <div class="info">
      <div class="name">${esc(p.player_name)} ${p.mvp ? '<span class="badge-chip badge-mvp">MVP</span>' : ''}</div>
      <div class="pos">${esc(p.position || '')}</div>
      ${badges.length ? `<div class="badges">${badges.join('')}</div>` : ''}
    </div>
  </div>`;
}

function navBtnHtml(match, direction){
  if(!match){
    return `<div class="nav-btn ${direction} disabled" aria-disabled="true">
      <span class="nav-label">${direction === 'prev' ? '← Anterior' : 'Próximo →'}</span>
      <span class="nav-opp">—</span>
    </div>`;
  }
  const dt = new Date(match.date + 'T12:00:00');
  const dateLabel = dt.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
  return `<a class="nav-btn ${direction}" href="partida.html?id=${match.id}">
    <span class="nav-label">${direction === 'prev' ? '← Jogo anterior' : 'Próximo jogo →'}</span>
    <span class="nav-opp">${dateLabel} · ${esc(match.opponent || 'Adversário')}</span>
  </a>`;
}

/* ---------- CRAQUE DA PARTIDA: votação (sessão vem de conta.js) ---------- */

/* funções de conta agora vêm de conta.js */

function votingWindowOpen(matchDate){
  const start = new Date(matchDate + 'T00:00:00');
  const cutoff = new Date(start.getTime() + 36*60*60*1000); // meio-dia do dia seguinte (36h após a meia-noite do jogo)
  return new Date() < cutoff;
}

async function renderVoteArea(match, lineup, matchId){
  const el = document.getElementById('voteArea');
  if(!lineup.length){ el.innerHTML = ''; return; }

  const open = votingWindowOpen(match.date);
  await fetchPlayerSession();
  renderAccountLink();

  const tallyRes = await fetch(`${SUPABASE_URL}/rest/v1/mvp_vote_counts?match_id=eq.${matchId}&select=voted_for_lineup_entry_id,votes`, { headers: playerHeaders() });
  const tallyRows = await okJson(tallyRes);
  const counts = {};
  let totalVotes = 0;
  tallyRows.forEach(v => { counts[v.voted_for_lineup_entry_id] = v.votes; totalVotes += v.votes; });

  // ranking de votados (só quem recebeu voto), com posição e empates
  const ranked = lineup
    .map(p => ({ p, n: counts[p.id] || 0 }))
    .filter(r => r.n > 0)
    .sort((a,b) => b.n - a.n);

  let lastN = null, pos = 0;
  ranked.forEach(r => {
    if(r.n !== lastN){ pos++; lastN = r.n; }
    r.pos = pos;
  });

  const top3 = ranked.filter(r => r.pos <= 3);
  const winners = ranked.filter(r => r.pos === 1);

  // Define quem é o craque pro compartilhamento:
  // 1) se o admin marcou MVP na ficha, vale ele
  // 2) senão, o vencedor da votação — só depois que a votação encerra
  const adminMvps = lineup.filter(p => p.mvp).map(p => p.player_name);
  window._mvpNames = adminMvps.length
    ? adminMvps
    : (!open && winners.length ? winners.map(w => w.p.player_name) : []);

  const tallyHtml = () => {
    if(totalVotes === 0) return '<p class="muted-note">Ainda sem votos nesse jogo.</p>';
    const rest = ranked.filter(r => r.pos > 3).length;
    return top3.map(({p,n,pos}) => {
        const pct = totalVotes ? Math.round((n/totalVotes)*100) : 0;
        const medal = `${pos}º`;
        return `<div class="vote-bar-row">
          <div class="vote-bar-label"><span><b>${medal}</b> ${esc(p.player_name)}</span><span>${n} voto${n===1?'':'s'} (${pct}%)</span></div>
          <div class="vote-bar-track"><div class="vote-bar-fill" style="width:${pct}%;"></div></div>
        </div>`;
      }).join('')
      + (rest > 0 ? `<p class="muted-note">+ ${rest} jogador${rest===1?'':'es'} com votos</p>` : '');
  };

  if(!open){
    // VOTAÇÃO ENCERRADA — card do craque eleito + top 3
    if(totalVotes === 0){
      el.innerHTML = `<div class="vote-card">
        <div class="vote-title">Craque da Partida</div>
        <span class="vote-closed-tag">Votação encerrada</span>
        <p class="muted-note">Ninguém votou nesse jogo.</p>
      </div>`;
      return;
    }

    const empate = winners.length > 1;
    const nomes = winners.map(w => esc(w.p.player_name)).join(' & ');
    const numeros = winners[0].p.shirt_number ? `#${winners[0].p.shirt_number}` : '';
    const votosVencedor = winners[0].n;
    const pctVencedor = Math.round((votosVencedor/totalVotes)*100);
    const outros = top3.filter(r => r.pos > 1);

    el.innerHTML = `
      <div class="champion-card">
        <div class="champion-eyebrow">Craque da Partida ${empate ? '(empate!)' : ''}</div>
        <div class="champion-body">
          <div class="champion-name">${nomes}</div>
          ${!empate && numeros ? `<div class="champion-number">${numeros}</div>` : ''}
          <div class="champion-votes">${votosVencedor} voto${votosVencedor===1?'':'s'} · ${pctVencedor}% do elenco</div>
        </div>
      </div>

      <div class="vote-card">
        <div class="vote-title">Pódio da votação</div>
        <div class="vote-sub">${totalVotes} voto${totalVotes===1?'':'s'} no total · votação encerrada</div>
        ${tallyHtml()}
        ${outros.length === 0 ? '<p class="muted-note">Ninguém mais recebeu votos.</p>' : ''}
      </div>`;
    return;
  }

  // votação aberta
  if(!playerToken || !playerUser){
    el.innerHTML = `<div class="vote-card">
      <div class="vote-title">Craque da Partida</div>
      <div class="vote-sub">Votação aberta até o meio-dia do dia seguinte ao jogo. Só o elenco vota — faça login com sua conta.</div>
      <div id="authForms">${loginFormHtml()}</div>
    </div>`;
    return;
  }

  if(!playerRoster && playerClaim && playerClaim.status === 'pendente'){
    el.innerHTML = `<div class="vote-card">
      <div class="vote-title">Craque da Partida</div>
      <div class="vote-sub">Pedido enviado: você pediu para vincular a conta ao nome <b>${esc(playerClaim.roster ? playerClaim.roster.name : '')}</b>. Assim que um admin aprovar, você já pode votar.</div>
      <div class="row-actions" style="margin-top:10px;"><button class="btn btn-outline btn-sm" onclick="cancelarPedidoSubmit()">Cancelar pedido</button></div>
      <div id="voteMsg" role="status" aria-live="polite"></div>
    </div>`;
    return;
  }

  if(!playerRoster){
    const recusado = playerClaim && playerClaim.status === 'recusado'
      ? `<p class="error-msg">Seu último pedido (${esc(playerClaim.roster ? playerClaim.roster.name : '')}) não foi aprovado. Confira o nome e peça de novo, ou fale com um admin.</p>` : '';
    el.innerHTML = `<div class="vote-card">
      <div class="vote-title">Craque da Partida</div>
      <div class="vote-sub">Sua conta ainda não está vinculada a um atleta do elenco. Escolha seu nome e peça o vínculo; um admin confirma antes de liberar o voto:</div>
      ${recusado}
      <div id="claimArea">${await claimFormHtml()}</div>
      <div id="voteMsg" role="status" aria-live="polite"></div>
    </div>`;
    return;
  }

  // pode votar — busca voto já existente
  const myVoteRes = await fetch(`${SUPABASE_URL}/rest/v1/mvp_votes?match_id=eq.${matchId}&voter_user_id=eq.${playerUser.id}&select=*`, { headers: playerHeaders() });
  const myVotes = await okJson(myVoteRes);
  const myVote = myVotes[0] || null;

  const candidatesHtml = lineup.map(p => `
    <label class="vote-candidate ${myVote && myVote.voted_for_lineup_entry_id === p.id ? 'selected' : ''}" onclick="document.querySelectorAll('.vote-candidate').forEach(el=>el.classList.remove('selected')); this.classList.add('selected');">
      <input type="radio" name="voteChoice" value="${p.id}" ${myVote && myVote.voted_for_lineup_entry_id === p.id ? 'checked' : ''}>
      <span class="vc-name">${p.shirt_number ? '#'+p.shirt_number+' · ' : ''}${esc(p.player_name)}</span>
    </label>`).join('');

  el.innerHTML = `<div class="vote-card">
    <div class="vote-title">Craque da Partida</div>
    <div class="vote-sub">Votando como <b>${esc(playerRoster.name)}</b> · aberto até meio-dia do dia seguinte ao jogo</div>
    <div role="radiogroup" aria-label="Escolha o craque da partida">${candidatesHtml}</div>
    <div class="row-actions" style="margin-top:10px;">
      <button class="btn btn-ouro btn-sm" onclick="submitVote(${matchId})">${myVote ? 'Atualizar voto' : 'Votar'}</button>
    </div>
    <div id="voteMsg" role="status" aria-live="polite"></div>
    <div class="group-label" style="margin-top:18px;">Resultado parcial</div>
    ${tallyHtml()}
  </div>`;
}

function loginFormHtml(){
  return `
    <label>E-mail</label>
    <input type="email" id="playerLoginEmail" placeholder="seu@email.com">
    <label>Senha</label>
    <input type="password" id="playerLoginPass" placeholder="••••••••">
    <div class="row-actions" style="margin-top:10px;">
      <button class="btn btn-ouro btn-sm" onclick="playerLoginSubmit()">Entrar</button>
    </div>
    <div id="authMsg" class="vote-msg" role="status" aria-live="polite"></div>
    <button type="button" class="vote-toggle" onclick="showSignupForm()">Ainda não tem conta? Cadastre-se</button>
    <div class="admin-link-row"><span>Cuida do time?</span> <a class="admin-link" href="admin.html">Sou Admin</a></div>
  `;
}

async function claimFormHtml(){
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/roster_public?vinculado=eq.false&select=id,name&order=name.asc`, { headers: playerHeaders() });
    const rows = await okJson(res);
    const options = rows.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
    return `
      <label>Seu nome no elenco</label>
      <select id="claimRosterId"><option value="">Selecione...</option>${options}</select>
      <div class="row-actions" style="margin-top:10px;">
        <button class="btn btn-ouro btn-sm" onclick="claimRosterSubmit()">Pedir vínculo</button>
      </div>
    `;
  }catch(e){
    return '<p class="error-msg">Erro ao carregar o elenco.</p>';
  }
}

function showSignupForm(){
  document.getElementById('authForms').innerHTML = `
    <label>Seu e-mail</label>
    <input type="email" id="playerSignupEmail" placeholder="seu@email.com">
    <label>Crie uma senha</label>
    <input type="password" id="playerSignupPass" placeholder="mínimo 6 caracteres">
    <div class="row-actions" style="margin-top:10px;">
      <button class="btn btn-ouro btn-sm" onclick="playerSignupSubmit()">Criar conta</button>
    </div>
    <div id="authMsg" class="vote-msg" role="status" aria-live="polite"></div>
    <button type="button" class="vote-toggle" onclick="location.reload()">Já tem conta? Fazer login</button>
  `;
}

async function playerLoginSubmit(){
  const email = document.getElementById('playerLoginEmail').value.trim();
  const password = document.getElementById('playerLoginPass').value;
  const msgEl = document.getElementById('authMsg');
  if(!email || !password){ msgEl.textContent = 'Preencha e-mail e senha.'; msgEl.className='vote-msg err'; return; }
  try{
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if(!res.ok || !data.access_token){ msgEl.textContent = 'E-mail ou senha incorretos.'; msgEl.className='vote-msg err'; return; }
    playerToken = data.access_token;
    try{ sessionStorage.setItem('ilb_player_token', playerToken); }catch(e){}
    location.reload();
  }catch(e){
    msgEl.textContent = 'Erro de conexão.'; msgEl.className='vote-msg err';
  }
}

async function playerSignupSubmit(){
  const email = document.getElementById('playerSignupEmail').value.trim();
  const password = document.getElementById('playerSignupPass').value;
  const msgEl = document.getElementById('authMsg');
  if(!email || password.length < 6){ msgEl.textContent = 'Preencha e-mail e uma senha com pelo menos 6 caracteres.'; msgEl.className='vote-msg err'; return; }
  try{
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if(!res.ok){ msgEl.textContent = data.msg || data.error_description || 'Erro ao criar conta.'; msgEl.className='vote-msg err'; return; }
    if(data.access_token){
      playerToken = data.access_token;
      try{ sessionStorage.setItem('ilb_player_token', playerToken); }catch(e){}
      location.reload();
    } else {
      msgEl.textContent = 'Conta criada! Confirme seu e-mail (verifique a caixa de entrada) e depois faça login.';
      msgEl.className = 'vote-msg ok';
    }
  }catch(e){
    msgEl.textContent = 'Erro de conexão.'; msgEl.className='vote-msg err';
  }
}

async function claimRosterSubmit(){
  const rosterId = document.getElementById('claimRosterId').value;
  const msgEl = document.getElementById('voteMsg');
  if(!rosterId){ msgEl.textContent = 'Selecione seu nome.'; msgEl.className='vote-msg err'; return; }
  try{
    await pedirVinculo(rosterId);
    location.reload();
  }catch(e){
    msgEl.textContent = e.message && !/fetch|network/i.test(e.message) ? e.message : 'Erro de conexão.'; msgEl.className='vote-msg err';
  }
}

async function cancelarPedidoSubmit(){
  const msgEl = document.getElementById('voteMsg');
  try{ await cancelarPedidoVinculo(); location.reload(); }
  catch(e){ msgEl.textContent = e.message || 'Erro de conexão.'; msgEl.className='vote-msg err'; }
}

async function submitVote(matchId){
  const checked = document.querySelector('input[name="voteChoice"]:checked');
  const msgEl = document.getElementById('voteMsg');
  if(!checked){ msgEl.textContent = 'Escolha um jogador antes de votar.'; msgEl.className='vote-msg err'; return; }
  const votedFor = Number(checked.value);
  try{
    const existingRes = await fetch(`${SUPABASE_URL}/rest/v1/mvp_votes?match_id=eq.${matchId}&voter_user_id=eq.${playerUser.id}&select=id`, { headers: playerHeaders() });
    const existing = await okJson(existingRes);
    let res;
    if(existing.length){
      res = await fetch(`${SUPABASE_URL}/rest/v1/mvp_votes?id=eq.${existing[0].id}`, {
        method: 'PATCH',
        headers: { ...playerHeaders(), Prefer: 'return=representation' },
        body: JSON.stringify({ voted_for_lineup_entry_id: votedFor })
      });
    } else {
      res = await fetch(`${SUPABASE_URL}/rest/v1/mvp_votes`, {
        method: 'POST',
        headers: { ...playerHeaders(), Prefer: 'return=representation' },
        body: JSON.stringify({ match_id: matchId, voter_user_id: playerUser.id, voted_for_lineup_entry_id: votedFor })
      });
    }
    if(!res.ok){ msgEl.textContent = 'Erro ao votar. A votação desse jogo pode já ter encerrado.'; msgEl.className='vote-msg err'; return; }
    msgEl.textContent = 'Voto registrado!'; msgEl.className='vote-msg ok';
    setTimeout(()=>location.reload(), 900);
  }catch(e){
    msgEl.textContent = 'Erro de conexão.'; msgEl.className='vote-msg err';
  }
}

/* ---------- COMPARTILHAR RESULTADO (arte gerada no navegador) ---------- */
async function shareResultCard(){
  const msgEl = document.getElementById('shareMsg');
  const data = window._shareData;
  if(!data || data.m.home_score === null){ return; }
  msgEl.textContent = 'Gerando arte...';

  try{
    await document.fonts.load('80px Anton');
    await document.fonts.load('700 40px "Work Sans"');
  }catch(e){ /* segue com fontes padrão */ }

  const { m, lineup } = data;
  const W = 1080, H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');

  const OURO = '#F2AE1E', OURO_CLARO = '#FFD65A', PRETO = '#15130F',
        OSSO = '#F7F1E1', VERDE = '#4C9A5B', VERMELHO = '#D93B3B', CINZA = '#8B8578';

  // fundo com gradiente sutil
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#201C15');
  grad.addColorStop(1, PRETO);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // faixa dourada no topo
  ctx.fillStyle = OURO;
  ctx.fillRect(0, 0, W, 14);

  // escudo
  try{
    const logo = new Image();
    logo.src = 'assets/logo.jpg';
    await new Promise((res, rej) => { logo.onload = res; logo.onerror = rej; });
    const size = 190, cx = W/2, cy = 160;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, size/2, 0, Math.PI*2);
    ctx.closePath();
    ctx.fillStyle = OSSO;
    ctx.fill();
    ctx.clip();
    ctx.drawImage(logo, cx - size/2, cy - size/2, size, size);
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, size/2 + 4, 0, Math.PI*2);
    ctx.strokeStyle = OURO;
    ctx.lineWidth = 8;
    ctx.stroke();
  }catch(e){ /* sem escudo, segue */ }

  ctx.textAlign = 'center';

  // nome do time
  ctx.fillStyle = OURO_CLARO;
  ctx.font = '64px Anton, sans-serif';
  ctx.fillText('INTER DE LITRÃO', W/2, 330);

  // data
  ctx.fillStyle = CINZA;
  ctx.font = '600 30px "Work Sans", sans-serif';
  ctx.fillText(fmtDate(m.date), W/2, 380);

  // placar
  ctx.fillStyle = OSSO;
  ctx.font = '150px Anton, sans-serif';
  ctx.fillText(`${m.home_score}  x  ${m.away_score}`, W/2, 540);

  // adversario
  ctx.fillStyle = OSSO;
  ctx.font = '700 44px "Work Sans", sans-serif';
  ctx.fillText(`vs ${m.opponent || 'Adversário'}`, W/2, 610);

  // badge do resultado
  const isWin = m.home_score > m.away_score;
  const isDraw = m.home_score === m.away_score;
  const badgeColor = isWin ? VERDE : (isDraw ? CINZA : VERMELHO);
  const badgeText = isWin ? 'VITÓRIA' : (isDraw ? 'EMPATE' : 'DERROTA');
  ctx.fillStyle = badgeColor;
  const bw = 280, bh = 64;
  roundRect(ctx, W/2 - bw/2, 650, bw, bh, 32);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '40px Anton, sans-serif';
  ctx.fillText(badgeText, W/2, 695);

  // linha divisoria
  ctx.strokeStyle = 'rgba(242,174,30,.35)';
  ctx.lineWidth = 2;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(100, 770);
  ctx.lineTo(W-100, 770);
  ctx.stroke();
  ctx.setLineDash([]);

  // gols e assistencias
  const scorers = lineup.filter(p => p.gols > 0).sort((a,b)=>b.gols-a.gols)
    .map(p => `${p.player_name}${p.gols > 1 ? ' ('+p.gols+')' : ''}`);
  if(m.gols_contra_adv > 0) scorers.push(`Gol contra do adversário${m.gols_contra_adv > 1 ? ' ('+m.gols_contra_adv+')' : ''}`);
  const assisters = lineup.filter(p => p.assistencias > 0).sort((a,b)=>b.assistencias-a.assistencias)
    .map(p => `${p.player_name}${p.assistencias > 1 ? ' ('+p.assistencias+')' : ''}`);
  const mvpNames = (window._mvpNames && window._mvpNames.length)
    ? window._mvpNames
    : lineup.filter(p => p.mvp).map(p => p.player_name);
  const votacaoAberta = votingWindowOpen(m.date);

  // agrupa vários nomes na mesma linha, pra ocupar menos altura
  function toLines(items, maxChars){
    const lines = [];
    let cur = '';
    items.forEach(it=>{
      const cand = cur ? cur + ' · ' + it : it;
      if(cand.length > maxChars){ if(cur) lines.push(cur); cur = it; }
      else cur = cand;
    });
    if(cur) lines.push(cur);
    return lines;
  }

  let y = 850;
  const LIMIT = H - 115; // nunca encostar no rodapé

  function drawBlock(title, items){
    if(!items.length) return;
    const lines = toLines(items, 34);
    if(y + 90 > LIMIT) return; // nem o título caberia
    ctx.fillStyle = OURO;
    ctx.font = '34px Anton, sans-serif';
    ctx.fillText(title, W/2, y);
    y += 48;
    ctx.fillStyle = OSSO;
    ctx.font = '600 31px "Work Sans", sans-serif';
    let desenhadas = 0;
    for(const l of lines){
      if(y + 42 > LIMIT) break;
      ctx.fillText(l, W/2, y);
      y += 42;
      desenhadas++;
    }
    if(desenhadas < lines.length && y + 32 <= LIMIT){
      ctx.fillStyle = CINZA;
      ctx.font = '600 26px "Work Sans", sans-serif';
      ctx.fillText('(e mais)', W/2, y);
      y += 32;
    }
    y += 16;
  }

  drawBlock('⚽ GOLS', scorers);
  drawBlock('🅰 ASSISTÊNCIAS', assisters);
  if(mvpNames.length){
    drawBlock('⭐ CRAQUE DA PARTIDA', mvpNames);
  }

  // rodape
  ctx.fillStyle = OURO;
  ctx.fillRect(0, H-14, W, 14);
  ctx.fillStyle = CINZA;
  ctx.font = '600 26px "Work Sans", sans-serif';
  ctx.fillText('JOGAR COMO BEBEMOS  ·  www.interdelitrao.com.br', W/2, H-50);

  // exportar e compartilhar
  let shareText = `Inter de Litrão ${m.home_score} x ${m.away_score} ${m.opponent || ''} ⚽🍺`;
  if(mvpNames.length){
    shareText += `\n⭐ Craque da partida: ${mvpNames.join(' & ')}`;
  } else if(votacaoAberta){
    shareText += `\n\n🗳️ VOTE NO MVP! Votação aberta até meio-dia de amanhã:\n${location.origin}${location.pathname}?id=${m.id}`;
  }

  canvas.toBlob(async (blob)=>{
    const fileName = `inter-de-litrao-${m.date}.png`;
    const file = new File([blob], fileName, { type: 'image/png' });

    if(navigator.canShare && navigator.canShare({ files: [file] })){
      try{
        await navigator.share({
          files: [file],
          title: 'Resultado Inter de Litrão',
          text: shareText
        });
        msgEl.textContent = '';
        return;
      }catch(e){
        if(e.name === 'AbortError'){ msgEl.textContent = ''; return; }
      }
    }
    // fallback: baixar a imagem
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    msgEl.textContent = 'Imagem baixada! É só postar no WhatsApp ou Instagram.';
  }, 'image/png');
}

function roundRect(ctx, x, y, w, h, r){
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function init(){
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id');
  const summaryEl = document.getElementById('summaryArea');
  const lineupEl = document.getElementById('lineupArea');
  const navEl = document.getElementById('matchNav');

  fetchPlayerSession().then(renderAccountLink);

  if(!id){
    summaryEl.innerHTML = '<p class="error-msg">Jogo não encontrado — falta o identificador na URL.</p>';
    return;
  }

  try{
    const [matchRes, finishedRes] = await Promise.all([
      fetch(`${SUPABASE_URL}/rest/v1/matches?id=eq.${id}&select=*`, { headers: headers() }),
      fetch(`${SUPABASE_URL}/rest/v1/matches?home_score=not.is.null&select=id,date,opponent&order=date.asc`, { headers: headers() })
    ]);
    const matches = await okJson(matchRes);
    if(!matches.length){
      summaryEl.innerHTML = '<p class="error-msg">Esse jogo não foi encontrado.</p>';
      return;
    }
    const m = matches[0];

    summaryEl.innerHTML = `
      <div class="summary-card">
        <div class="summary-eyebrow">Ficha técnica</div>
        <div class="summary-body">
          <div class="date">${fmtDate(m.date)}</div>
          <div class="matchup">
            <div class="team">Inter de Litrão</div>
            <div class="score mono">${m.home_score ?? '–'} x ${m.away_score ?? '–'}</div>
            <div class="team">${esc(m.opponent || 'Adversário')}</div>
          </div>
          <div class="summary-footer">${resultTagHtml(m.home_score, m.away_score)}</div>
          ${m.gols_contra_adv > 0 ? `<div class="gc-note">Inclui ${m.gols_contra_adv} gol${m.gols_contra_adv===1?'':'s'} contra do adversário</div>` : ''}
          <div class="venue">A.A. Anhangüera · Rua dos Italianos, 1261 – Bom Retiro</div>
          ${m.home_score !== null ? '<div class="share-wrap"><button class="btn btn-ouro" onclick="shareResultCard()">Compartilhar resultado</button><div id="shareMsg" role="status" aria-live="polite"></div></div>' : ''}
        </div>
      </div>
    `;

    // navegação entre jogos (só entre os que já têm placar/ficha)
    const finished = await okJson(finishedRes);
    const idx = finished.findIndex(x => String(x.id) === String(id));
    const prevMatch = idx > 0 ? finished[idx - 1] : null;
    const nextMatch = (idx >= 0 && idx < finished.length - 1) ? finished[idx + 1] : null;
    navEl.innerHTML = `<div class="match-nav">${navBtnHtml(prevMatch,'prev')}${navBtnHtml(nextMatch,'next')}</div>`;

    const lineupRes = await fetch(`${SUPABASE_URL}/rest/v1/lineup_entries?match_id=eq.${id}&select=*&order=shirt_number.asc`, { headers: headers() });
    const lineup = await okJson(lineupRes);

    window._shareData = { m, lineup };

    await renderVoteArea(m, lineup, id);

    if(!lineup.length){
      lineupEl.innerHTML = '<p class="empty-msg">A escalação desse jogo ainda não foi registrada.</p>';
      return;
    }

    const isReserve = p => /reserva|sub/i.test(p.position || '');

    // Ordem tática: GOL → LD → ZAG → LE → VOL → MEI → ATA (subs por último)
    function positionRank(pos){
      const p = (pos || '').toLowerCase();
      if(/gol/.test(p)) return 1;
      if(/\bld\b|lateral d|alad/.test(p)) return 2;
      if(/zag/.test(p)) return 3;
      if(/\ble\b|lateral e|alae/.test(p)) return 4;
      if(/vol/.test(p)) return 5;
      if(/mei|\bmeio\b/.test(p)) return 6;
      if(/ata/.test(p)) return 7;
      return 8; // posição desconhecida vai pro fim dos titulares
    }
    const byPosition = (a,b) => positionRank(a.position) - positionRank(b.position) || (a.shirt_number ?? 99) - (b.shirt_number ?? 99);

    const titulares = lineup.filter(p => !isReserve(p)).sort(byPosition);
    const reservas = lineup.filter(p => isReserve(p)).sort(byPosition);


    let html = '';
    if(titulares.length){
      html += '<div class="group-label">Titulares</div>';
      html += titulares.map(playerRowHtml).join('');
    }
    if(reservas.length){
      html += '<div class="group-label">Banco / Reservas</div>';
      html += reservas.map(playerRowHtml).join('');
    }
    lineupEl.innerHTML = campoPublicoHtml(m, lineup) + html;

  }catch(e){
    summaryEl.innerHTML = '<p class="error-msg">Não foi possível carregar a ficha técnica agora. Tente novamente em instantes.</p>';
  }
}

/* Campo montado (só leitura): usa a formação salva; ficha antiga é encaixada pela posição de cada jogador */
function campoPublicoHtml(m, lineup){
  try{
    let formacao = CAMPO.FORMACOES.includes(m.formation) ? m.formation : null;
    const itens = lineup.map(p => {
      const pos = QL.posicaoCanonica(p.position);
      return { id: p.id, slot: p.slot || null, pos, banco: formacao ? !p.slot : (pos === 'SUB' || !pos) };
    });
    if(!formacao) formacao = CAMPO.melhorFormacao(itens);
    const enc = CAMPO.encaixar(itens, formacao);
    const porId = new Map(lineup.map(p => [p.id, p]));
    const porSlot = {};
    Object.entries(enc.porSlot).forEach(([slot, id]) => { porSlot[slot] = porId.get(id); });
    const banco = enc.banco.map(id => porId.get(id));
    return '<div class="campo-wrap">' + CAMPO.campoHtml(formacao, porSlot, { interativo: false }) + CAMPO.bancoHtml(banco, { interativo: false }) + '</div>';
  }catch(e){ return ''; }
}

init();
