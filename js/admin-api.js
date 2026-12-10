/* Camada comum das páginas de admin (carregar depois de config.js e admin-common.js):
   - api()/restAll()/rpc(): chamadas ao Supabase com timeout, erro padronizado e tratamento central de sessão vencida (401)
   - confirmar()/avisar(): diálogos acessíveis (<dialog>) no lugar de confirm()/alert()
   - runAction(): botão ocupado + mensagem de sucesso/erro num lugar só
   - lerInt()/lerTexto(): validação dos campos antes de enviar
   - aviso de "alterações não salvas" ao sair da página
   Sem handlers inline: os eventos de login/sair são ligados aqui. */

/* ---------- sessão ---------- */
function sessaoExpirada(){
  doLogout();
  const e = document.getElementById('loginError');
  if(e) e.textContent = 'Sua sessão expirou. Entre de novo.';
}

/* ---------- rede ---------- */
async function api(path, { method = 'GET', body, headers, timeout = 15000 } = {}){
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  let res;
  try{
    res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
      method,
      headers: { ...authHeaders(), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctl.signal,
    });
  }catch(e){
    const err = new Error(e.name === 'AbortError' ? 'Tempo esgotado. Confira a conexão e tente de novo.' : 'Sem conexão com o servidor.');
    err.rede = true; throw err;
  }finally{ clearTimeout(t); }
  if(res.status === 401){ sessaoExpirada(); const err = new Error('Sessão expirada.'); err.expirada = true; throw err; }
  let dados = null;
  try{ dados = await res.json(); }catch(e){}
  if(!res.ok){
    const err = new Error((dados && dados.message) || ('Erro ' + res.status));
    err.status = res.status; err.code = dados && dados.code;
    throw err;
  }
  return dados;
}

/* Todas as linhas, em páginas de 1000 (limite do PostgREST) */
async function restAll(path){
  const linhas = [];
  for(let ini = 0; ; ini += 1000){
    const lote = await api(path, { headers: { 'Range-Unit': 'items', Range: `${ini}-${ini + 999}` } });
    linhas.push(...lote);
    if(lote.length < 1000) return linhas;
  }
}

const rpc = (nome, corpo) => api('rpc/' + nome, { method: 'POST', body: corpo });

/* Texto de erro para o usuário */
function erroTexto(e, padrao){
  if(e.validacao || e.rede) return e.message;
  if(e.status === 403 || e.code === '42501') return 'Sem permissão para essa ação (sua conta é admin?).';
  if((e.code === 'PGRST204' || /column/.test(e.message || '')) && /formation|slot/.test(e.message || '')) return 'O banco ainda não tem as colunas da formação do campo. Rode a migração 008 (supabase/v2/008-formacao.sql) no Supabase e tente de novo.';
  if(e.code === 'PGRST204' || /gols_contra/.test(e.message || '')) return 'O banco ainda não tem as colunas de gol contra. Rode a migração 007 (supabase/v2/007-gol-contra.sql) no Supabase e tente de novo.';
  if(e.code === '23514') return 'O banco recusou o valor: gols, assistências, cartões e placares não podem ser negativos, e a camisa vai de 0 a 999.';
  return padrao + (e.message ? ` (${e.message})` : '');
}

/* Mostra "N pedidos" nos links para a página Elenco quando há pedidos de vínculo esperando (não aparece na própria página) */
async function marcarPedidosPendentes(){
  const links = [...document.querySelectorAll('a[href="admin-elenco.html"]:not([aria-current]):not(.hoje-item)')];
  if(!links.length) return;
  try{
    const r = await api('roster_claims?status=eq.pendente&select=id');
    if(!r.length) return;
    links.forEach(a => {
      const b = document.createElement('span');
      b.className = 'nav-badge';
      b.textContent = r.length + (r.length === 1 ? ' pedido' : ' pedidos');
      a.appendChild(b);
    });
  }catch(e){ /* migração ainda não aplicada ou sem rede: sem aviso */ }
}

/* ---------- diálogos ---------- */
function garantirDialogo(){
  let d = document.getElementById('dlg');
  if(d) return d;
  d = document.createElement('dialog');
  d.id = 'dlg';
  d.setAttribute('aria-labelledby', 'dlgTitulo');
  d.innerHTML = '<form method="dialog" id="dlgForm"><h2 id="dlgTitulo"></h2><div id="dlgCorpo"></div>' +
    '<div class="row-actions"><button class="btn btn-outline-dark" value="cancel" id="dlgCancelar">Cancelar</button>' +
    '<button class="btn btn-ouro" value="ok" id="dlgOk">Confirmar</button></div></form>';
  document.body.appendChild(d);
  return d;
}

function abrirDialogo(titulo, corpoHtml, okTxt, comCancelar){
  return new Promise(resolve => {
    const d = garantirDialogo();
    document.getElementById('dlgTitulo').textContent = titulo;
    document.getElementById('dlgCorpo').innerHTML = corpoHtml;
    document.getElementById('dlgOk').textContent = okTxt;
    document.getElementById('dlgCancelar').hidden = !comCancelar;
    d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
    d.returnValue = 'cancel';
    d.showModal();
  });
}
const confirmar = (titulo, corpoHtml, okTxt) => abrirDialogo(titulo, corpoHtml, okTxt || 'Confirmar', true);
const avisar = (titulo, texto) => abrirDialogo(titulo, `<p>${esc(texto)}</p>`, 'Ok', false);

/* ---------- ações ---------- */
/* Roda fn() com o botão desativado; mostra sucesso/erro em msgEl. Devolve { ok, valor }. */
async function runAction(btn, msgEl, fn, { ok, erro = 'Erro.' } = {}){
  if(btn) btn.disabled = true;
  if(msgEl) msgEl.innerHTML = '';
  try{
    const valor = await fn();
    if(ok && msgEl){
      msgEl.innerHTML = `<p class="success-msg">${esc(ok)}</p>`;
      setTimeout(() => { if(msgEl.isConnected) msgEl.innerHTML = ''; }, 2000);
    }
    return { ok: true, valor };
  }catch(e){
    if(e.expirada) return { ok: false };
    if(msgEl) msgEl.innerHTML = `<p class="error-msg">${esc(erroTexto(e, erro))}</p>`;
    return { ok: false, erro: e };
  }finally{
    if(btn && btn.isConnected) btn.disabled = false;
  }
}

/* ---------- validação ---------- */
function validacao(msg){ const e = new Error(msg); e.validacao = true; return e; }

/* Inteiro entre min e max; campo vazio devolve `vazio` (padrão null) */
function lerInt(id, nome, { min = 0, max = 999, vazio = null } = {}){
  const bruto = document.getElementById(id).value.trim();
  if(bruto === '') return vazio;
  const n = Number(bruto);
  if(!Number.isInteger(n) || n < min || n > max) throw validacao(`${nome}: use um número inteiro de ${min} a ${max}.`);
  return n;
}

function lerTexto(id, nome, max){
  const v = document.getElementById(id).value.trim();
  if(v.length > max) throw validacao(`${nome}: no máximo ${max} caracteres.`);
  return v;
}

/* ---------- alterações não salvas ---------- */
document.addEventListener('input', (e) => {
  const c = e.target.closest && e.target.closest('[data-sujo]');
  if(c) c.dataset.alterado = '1';
});
function limparAlterado(el){
  const c = el && el.closest && el.closest('[data-sujo]');
  if(c) delete c.dataset.alterado;
}
window.addEventListener('beforeunload', (e) => {
  if(document.querySelector('[data-alterado]')){ e.preventDefault(); e.returnValue = ''; }
});

/* ---------- eventos comuns (sem inline) ---------- */
document.addEventListener('submit', (e) => {
  if(e.target.id === 'loginForm'){ e.preventDefault(); doLogin(); }
});
document.addEventListener('click', (e) => {
  if(e.target.closest('[data-act="logout"]')) doLogout();
});
