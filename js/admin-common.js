/* Código comum às páginas de admin: login, logout e verificação de admin.
   Requer js/config.js antes. Cada página define onAdminReady(). */
/* Lê JSON de uma resposta do Supabase; lança erro se não for 2xx */
async function okJson(res){
  if(!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

/* Escape de HTML para qualquer dado vindo do banco */
function esc(s){
  return String(s ?? '')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'",'&#39;');
}

let accessToken = null;
try{ accessToken = sessionStorage.getItem('ilb_admin_token'); }catch(e){}

function authHeaders(){
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${accessToken || SUPABASE_KEY}`,
    'Content-Type': 'application/json'
  };
}

async function doLogin(){
  const email = document.getElementById('loginEmail').value.trim();
  const password = document.getElementById('loginPass').value;
  const errEl = document.getElementById('loginError');
  errEl.textContent = '';
  if(!email || !password){ errEl.textContent = 'Preencha e-mail e senha.'; return; }
  const btn = document.getElementById('loginBtn');
  if(btn){ btn.disabled = true; btn.textContent = 'Entrando…'; }
  try{
    const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();
    if(!res.ok || !data.access_token){ errEl.textContent = 'E-mail ou senha incorretos.'; return; }
    accessToken = data.access_token;
    try{ sessionStorage.setItem('ilb_admin_token', accessToken); }catch(e){}
    showMain();
  }catch(e){
    errEl.textContent = 'Erro de conexão. Tente novamente.';
  }finally{
    if(btn){ btn.disabled = false; btn.textContent = 'Entrar'; }
  }
}

function doLogout(){
  accessToken = null;
  try{ sessionStorage.removeItem('ilb_admin_token'); }catch(e){}
  document.getElementById('mainScreen').style.display = 'none';
  document.getElementById('loginScreen').style.display = 'block';
}

async function verifyIsAdmin(){
  try{
    const res = await fetch(`${SUPABASE_URL}/rest/v1/admins?select=user_id`, { headers: authHeaders() });
    if(!res.ok) return false;
    const rows = await okJson(res);
    return rows.length > 0; // RLS: usuario so ve a propria linha, se existir
  }catch(e){ return false; }
}

async function showMain(){
  const ok = await verifyIsAdmin();
  if(!ok){
    doLogout();
    const errEl = document.getElementById('loginError');
    if(errEl) errEl.textContent = 'Essa conta não tem permissão de admin. Fale com o responsável do time.';
    return;
  }
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('mainScreen').style.display = 'block';
  await onAdminReady(); // cada página define o que carregar depois do login
  if(typeof marcarPedidosPendentes === 'function') marcarPedidosPendentes();
}

/* Elementos com role="button" (ex.: cartões de jogo) também funcionam com Enter e Espaço */
document.addEventListener('keydown', function(e){
  if(e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest && e.target.closest('[role="button"]');
  if(!el || el !== e.target || el.tagName === 'BUTTON') return;
  e.preventDefault();
  el.click();
});

/* Mostrar/ocultar a senha no login do admin */
document.addEventListener('click', function(e){
  const b = e.target.closest && e.target.closest('[data-act="toggle-pass"]');
  if(!b) return;
  const inp = document.getElementById(b.getAttribute('aria-controls'));
  if(!inp) return;
  const mostrar = inp.type === 'password';
  inp.type = mostrar ? 'text' : 'password';
  b.textContent = mostrar ? 'Ocultar' : 'Mostrar';
  b.setAttribute('aria-pressed', mostrar ? 'true' : 'false');
});
