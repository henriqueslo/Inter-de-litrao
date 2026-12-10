/* ============================================================
   conta.js — módulo compartilhado de conta do jogador
   Usado por index.html e partida.html.
   Requer que a página defina antes: SUPABASE_URL e SUPABASE_KEY,
   e tenha os elementos #accountLink, #accountModal, #accountModalBody.
   ============================================================ */

/* Escape de HTML para qualquer dado vindo do banco */
function esc(s){
  return String(s ?? '')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;');
}

/* Lê JSON de uma resposta do Supabase; lança erro se não for 2xx */
async function okJson(res){
  if(!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

let playerToken = null;
try{ playerToken = sessionStorage.getItem('ilb_player_token'); }catch(e){}
let playerUser = null;
let playerRoster = null;
let playerClaim = null;   // último pedido de vínculo desta conta (quando ainda não há vínculo)

function playerHeaders(){
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${playerToken || SUPABASE_KEY}`,
    'Content-Type': 'application/json'
  };
}

async function fetchPlayerSession(){
  if(!playerToken) return;
  try{
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: playerHeaders() });
    if(!res.ok){ playerToken = null; try{ sessionStorage.removeItem('ilb_player_token'); }catch(e){} return; }
    playerUser = await res.json();
    const rosterRes = await fetch(`${SUPABASE_URL}/rest/v1/roster?user_id=eq.${playerUser.id}&select=id,name,position,status,user_id`, { headers: playerHeaders() });
    const rosterRows = await rosterRes.json();
    playerRoster = rosterRows[0] || null;
    playerClaim = null;
    if(!playerRoster){
      try{
        const cr = await fetch(`${SUPABASE_URL}/rest/v1/roster_claims?user_id=eq.${playerUser.id}&select=id,status,roster_id,created_at,roster(name)&order=created_at.desc&limit=1`, { headers: playerHeaders() });
        if(cr.ok) playerClaim = (await cr.json())[0] || null;
      }catch(e){ /* tabela ainda não existe: segue sem pedido */ }
    }
  }catch(e){ /* segue sem sessão */ }
}

function renderAccountLink(){
  const link = document.getElementById('accountLink');
  if(!link) return;
  if(playerToken && playerUser){
    link.textContent = playerRoster ? playerRoster.name.split(' ')[0] : 'Minha conta';
  } else {
    link.textContent = 'Entrar';
  }
}

/* ---- acessibilidade do modal: foco, Esc e Tab preso dentro ---- */
let modalOpener = null;
const MODAL_FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

function focusModal(){
  const card = document.querySelector('#accountModal .modal-card');
  if(!card) return;
  const first = card.querySelector('#accountModalBody input, #accountModalBody select, #accountModalBody button') || card.querySelector('.modal-close');
  if(first) first.focus();
}

function isAccountModalOpen(){
  const m = document.getElementById('accountModal');
  return !!m && m.classList.contains('open');
}

async function openAccountModal(){
  modalOpener = document.activeElement;
  document.getElementById('accountModal').classList.add('open');
  if(playerToken && playerUser) await renderAccountModalLoggedIn();
  else renderLoginModalForm();
  focusModal();
}
function closeAccountModal(){
  document.getElementById('accountModal').classList.remove('open');
  if(modalOpener && typeof modalOpener.focus === 'function') modalOpener.focus();
  modalOpener = null;
}

/* link da conta no cabeçalho: abre o modal (sem onclick inline no HTML) */
document.getElementById('accountLink')?.addEventListener('click', e => { e.preventDefault(); openAccountModal(); });

document.addEventListener('keydown', function(e){
  if(!isAccountModalOpen()) return;
  if(e.key === 'Escape'){ e.preventDefault(); closeAccountModal(); return; }
  if(e.key !== 'Tab') return;
  const card = document.querySelector('#accountModal .modal-card');
  const items = [...card.querySelectorAll(MODAL_FOCUSABLE)].filter(el => el.offsetParent !== null);
  if(!items.length) return;
  const first = items[0], last = items[items.length - 1];
  if(e.shiftKey && (document.activeElement === first || !card.contains(document.activeElement))){ e.preventDefault(); last.focus(); }
  else if(!e.shiftKey && (document.activeElement === last || !card.contains(document.activeElement))){ e.preventDefault(); first.focus(); }
});

function renderLoginModalForm(){
  document.getElementById('accountModalBody').innerHTML = `
    <div class="modal-title" id="accountModalTitle">Entrar</div>
    <div class="modal-sub">Use sua conta pra votar no craque das partidas.</div>
    <label for="modalLoginEmail">E-mail</label>
    <input type="email" id="modalLoginEmail" maxlength="120" placeholder="seu@email.com">
    <label for="modalLoginPass">Senha</label>
    <input type="password" id="modalLoginPass" maxlength="80" placeholder="••••••••">
    <div class="row-actions" style="margin-top:10px;"><button class="btn btn-ouro" onclick="modalLoginSubmit()">Entrar</button></div>
    <div id="modalMsg" class="modal-msg" role="status" aria-live="polite"></div>
    <button type="button" class="modal-toggle" onclick="renderSignupModalForm(); focusModal();">Ainda não tem conta? Cadastre-se</button>
    <div class="admin-link-row"><span>Cuida do time?</span> <a class="admin-link" href="admin.html">Sou Admin</a></div>
  `;
}

function renderSignupModalForm(){
  document.getElementById('accountModalBody').innerHTML = `
    <div class="modal-title" id="accountModalTitle">Criar conta</div>
    <div class="modal-sub">Só o elenco consegue votar — depois de criar a conta, você vincula seu nome.</div>
    <label for="modalSignupEmail">Seu e-mail</label>
    <input type="email" id="modalSignupEmail" maxlength="120" placeholder="seu@email.com">
    <label for="modalSignupPass">Crie uma senha</label>
    <input type="password" id="modalSignupPass" maxlength="80" placeholder="mínimo 6 caracteres">
    <div class="row-actions" style="margin-top:10px;"><button class="btn btn-ouro" onclick="modalSignupSubmit()">Criar conta</button></div>
    <div id="modalMsg" class="modal-msg" role="status" aria-live="polite"></div>
    <button type="button" class="modal-toggle" onclick="renderLoginModalForm(); focusModal();">Já tem conta? Fazer login</button>
  `;
}

/* Mensagem de erro de uma função do banco (RPC) */
async function erroRpc(res, padrao){
  try{ const j = await res.json(); if(j && j.message) return j.message; }catch(e){}
  return padrao;
}

/* Pede o vínculo da conta a um nome do elenco (um admin aprova depois) */
async function pedirVinculo(rosterId){
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/solicitar_vinculo`, {
    method: 'POST', headers: playerHeaders(), body: JSON.stringify({ p_roster_id: Number(rosterId) })
  });
  if(!res.ok) throw new Error(await erroRpc(res, 'Não foi possível enviar o pedido.'));
}

async function cancelarPedidoVinculo(){
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/cancelar_vinculo`, { method: 'POST', headers: playerHeaders(), body: '{}' });
  if(!res.ok) throw new Error(await erroRpc(res, 'Não foi possível cancelar o pedido.'));
}

async function renderAccountModalLoggedIn(){
  if(!playerRoster && playerClaim && playerClaim.status === 'pendente'){
    document.getElementById('accountModalBody').innerHTML = `
      <div class="modal-title" id="accountModalTitle">Pedido enviado</div>
      <div class="modal-sub">Você pediu para vincular a conta ao nome <b>${esc(playerClaim.roster ? playerClaim.roster.name : '')}</b>. Assim que um admin aprovar, você já pode votar.</div>
      <div id="modalMsg" class="modal-msg" role="status" aria-live="polite"></div>
      <div class="row-actions" style="margin-top:10px;"><button class="btn btn-outline" onclick="modalCancelClaim()">Cancelar pedido</button></div>
      <button type="button" class="modal-toggle" onclick="modalLogout()">Sair</button>
    `;
    return;
  }
  if(!playerRoster){
    const recusado = playerClaim && playerClaim.status === 'recusado'
      ? `<div class="modal-msg err" role="status">Seu último pedido (${esc(playerClaim.roster ? playerClaim.roster.name : '')}) não foi aprovado. Confira o nome e peça de novo, ou fale com um admin.</div>` : '';
    let options = '<option value="">Carregando...</option>';
    try{
      const res = await fetch(`${SUPABASE_URL}/rest/v1/roster_public?vinculado=eq.false&select=id,name&order=name.asc`, { headers: playerHeaders() });
      const rows = await res.json();
      options = '<option value="">Selecione...</option>' + rows.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('');
    }catch(e){}
    document.getElementById('accountModalBody').innerHTML = `
      <div class="modal-title" id="accountModalTitle">Falta vincular seu nome</div>
      <div class="modal-sub">Escolha quem você é no elenco. Um admin confirma o pedido antes de liberar o voto.</div>
      ${recusado}
      <label for="modalClaimRosterId">Seu nome no elenco</label>
      <select id="modalClaimRosterId">${options}</select>
      <div class="row-actions" style="margin-top:10px;"><button class="btn btn-ouro" onclick="modalClaimSubmit()">Pedir vínculo</button></div>
      <div id="modalMsg" class="modal-msg" role="status" aria-live="polite"></div>
      <button type="button" class="modal-toggle" onclick="modalLogout()">Sair</button>
    `;
    return;
  }
  document.getElementById('accountModalBody').innerHTML = `
    <div class="modal-title" id="accountModalTitle">Olá, ${esc(playerRoster.name)}!</div>
    <div class="modal-sub">${esc(playerUser.email)}</div>
    <div class="modal-sub">Sua conta está pronta pra votar no craque de cada partida.</div>
    <div class="row-actions"><button class="btn btn-outline" onclick="modalLogout()">Sair da conta</button></div>
  `;
}

async function modalLoginSubmit(){
  const email = document.getElementById('modalLoginEmail').value.trim();
  const password = document.getElementById('modalLoginPass').value;
  const msgEl = document.getElementById('modalMsg');
  if(!email || !password){ msgEl.textContent = 'Preencha e-mail e senha.'; msgEl.className = 'modal-msg err'; return; }
  try{
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if(!res.ok || !data.access_token){ msgEl.textContent = 'E-mail ou senha incorretos.'; msgEl.className = 'modal-msg err'; return; }
    playerToken = data.access_token;
    try{ sessionStorage.setItem('ilb_player_token', playerToken); }catch(e){}
    location.reload();
  }catch(e){
    msgEl.textContent = 'Erro de conexão.'; msgEl.className = 'modal-msg err';
  }
}

async function modalSignupSubmit(){
  const email = document.getElementById('modalSignupEmail').value.trim();
  const password = document.getElementById('modalSignupPass').value;
  const msgEl = document.getElementById('modalMsg');
  if(!email || password.length < 6){ msgEl.textContent = 'Preencha e-mail e uma senha com pelo menos 6 caracteres.'; msgEl.className = 'modal-msg err'; return; }
  try{
    const res = await fetch(`${SUPABASE_URL}/auth/v1/signup`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if(!res.ok){ msgEl.textContent = data.msg || data.error_description || 'Erro ao criar conta.'; msgEl.className = 'modal-msg err'; return; }
    if(data.access_token){
      playerToken = data.access_token;
      try{ sessionStorage.setItem('ilb_player_token', playerToken); }catch(e){}
      location.reload();
    } else {
      msgEl.textContent = 'Conta criada! Confirme seu e-mail e depois faça login.'; msgEl.className = 'modal-msg ok';
    }
  }catch(e){
    msgEl.textContent = 'Erro de conexão.'; msgEl.className = 'modal-msg err';
  }
}

async function modalClaimSubmit(){
  const rosterId = document.getElementById('modalClaimRosterId').value;
  const msgEl = document.getElementById('modalMsg');
  if(!rosterId){ msgEl.textContent = 'Selecione seu nome.'; msgEl.className = 'modal-msg err'; return; }
  try{
    await pedirVinculo(rosterId);
    location.reload();
  }catch(e){
    msgEl.textContent = e.message && !/fetch|network/i.test(e.message) ? e.message : 'Erro de conexão.'; msgEl.className = 'modal-msg err';
  }
}

async function modalCancelClaim(){
  const msgEl = document.getElementById('modalMsg');
  try{ await cancelarPedidoVinculo(); location.reload(); }
  catch(e){ msgEl.textContent = e.message || 'Erro de conexão.'; msgEl.className = 'modal-msg err'; }
}

function modalLogout(){
  playerToken = null; playerUser = null; playerRoster = null; playerClaim = null;
  try{ sessionStorage.removeItem('ilb_player_token'); }catch(e){}
  location.reload();
}
