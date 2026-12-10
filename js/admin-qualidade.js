/* Admin: unificação de nomes (v2) e qualidade dos dados.
   Usa as funções do banco criadas em supabase/v2/001-unificacao-v2.sql (unif_previa, unif_aplicar, ...).
   Requer js/config.js, js/admin-common.js e js/qualidade-logic.js antes. Sem handlers inline: eventos por delegação. */
const S = { elenco: [], partidas: [], fichas: [], aliases: [], log: [], resolver: null, pend: [], semMigracao: false, logOk: true };
const $ = (id) => document.getElementById(id);

/* ---------- rede ---------- */
function sessaoExpirada(){
  doLogout();
  const e = $('loginError'); if(e) e.textContent = 'Sua sessão expirou. Entre de novo.';
}

async function restGetAll(path){
  const linhas = [];
  for(let ini = 0; ; ini += 1000){
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: { ...authHeaders(), 'Range-Unit': 'items', Range: `${ini}-${ini + 999}` } });
    if(res.status === 401){ sessaoExpirada(); throw new Error('sessão expirada'); }
    if(!res.ok){ const err = new Error('HTTP ' + res.status); err.status = res.status; throw err; }
    const lote = await res.json();
    linhas.push(...lote);
    if(lote.length < 1000) break;
  }
  return linhas;
}

async function rpc(nome, corpo){
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${nome}`, { method: 'POST', headers: authHeaders(), body: JSON.stringify(corpo) });
  if(res.status === 401){ sessaoExpirada(); throw new Error('Sessão expirada.'); }
  let dados = null; try{ dados = await res.json(); }catch(e){}
  if(!res.ok){
    const err = new Error((dados && dados.message) || ('Erro ' + res.status));
    err.status = res.status; err.code = dados && dados.code;
    throw err;
  }
  return dados;
}

/* ---------- utilidades ---------- */
function dataBR(iso){ const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso || ''); return m ? `${m[3]}/${m[2]}/${m[1]}` : '—'; }
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;
const quando = (x) => `${dataBR(x.date)} · vs ${esc(x.opponent || 'adversário')}`;
const camisasTxt = (c) => (c && c.length ? c.map(n => '#' + n).join(', ') : 'sem camisa');
const nomeElenco = (id) => { const r = S.elenco.find(x => x.id === Number(id)); return r ? r.name : '?'; };

function aviso(texto, tipo){
  $('aviso').innerHTML = texto ? `<div class="banner ${tipo || ''}">${esc(texto)}</div>` : '';
}

/* Diálogo de confirmação acessível (no lugar de confirm()) */
function confirmar(titulo, corpoHtml, okTxt){
  return new Promise(resolve => {
    const d = $('dlg');
    $('dlgTitulo').textContent = titulo;
    $('dlgCorpo').innerHTML = corpoHtml;
    $('dlgOk').textContent = okTxt || 'Confirmar';
    d.addEventListener('close', () => resolve(d.returnValue === 'ok'), { once: true });
    d.returnValue = 'cancel';
    d.showModal();
  });
}

/* ---------- carga ---------- */
async function carregar(){
  const [elenco, partidas, fichas] = await Promise.all([
    restGetAll('roster?select=id,name,position&order=name.asc'),
    restGetAll('matches?select=id,date,opponent,home_score,away_score&order=date.asc'),
    restGetAll('lineup_entries?select=id,match_id,player_name,shirt_number,position,gols,assistencias,roster_id&order=id.asc'),
  ]);
  S.elenco = elenco; S.partidas = partidas; S.fichas = fichas;

  S.semMigracao = false; S.logOk = true;
  try{ S.aliases = await restGetAll('player_aliases?select=*&order=id.asc'); }
  catch(e){ S.aliases = []; if(e.status === 404 || e.status === 400) S.semMigracao = true; else throw e; }
  try{ S.log = await restGetAll('admin_audit_log?select=*&order=id.desc&limit=300'); }
  catch(e){ S.log = []; S.logOk = false; }

  S.resolver = QL.criarResolvedor(S.elenco, S.aliases);
  if(S.semMigracao) aviso('As funções novas ainda não estão instaladas no banco (supabase/v2/001-unificacao-v2.sql). Esta tela só mostra o relatório; para unificar use a página Elenco.', 'erro');
}

async function recarregar(){
  try{ await carregar(); renderTudo(); }
  catch(e){ if(e.message !== 'sessão expirada') aviso('Não foi possível carregar os dados. Tente de novo.', 'erro'); }
}

/* ---------- Pendências ---------- */
function naoSaoSet(){
  const s = new Set();
  S.log.forEach(l => { if(l.acao === 'nao_e_a_mesma' && !l.desfeita_em) s.add((l.detalhes.nome_norm || '') + '|' + l.detalhes.roster_id); });
  return s;
}

function opcoesElenco(sel){
  return '<option value="">Escolha o jogador do elenco...</option>' +
    S.elenco.map(r => `<option value="${r.id}"${r.id === sel ? ' selected' : ''}>${esc(r.name)}</option>`).join('');
}

function cardPendente(p, i){
  const sug = p.sug[0];
  const chips = p.sug.map(s => `<span class="chip ${s.confianca}">${esc(s.nome)} · ${s.confianca}${s.juntos ? ' · ⚠ jogaram juntos' : ''}</span>`).join('');
  return `<div class="card qcard" data-i="${i}">
    <h2>${esc(p.nome)}</h2>
    <div class="meta">${plural(p.jogos, 'jogo', 'jogos')} · ${p.gols} gols · ${p.assist} assist. · ${esc(camisasTxt(p.camisas))}${p.posicoes.length ? ' · ' + esc(p.posicoes.join(', ')) : ''}</div>
    ${sug ? `<div>${chips}</div><div class="motivo">Sugestão: <b>${esc(sug.nome)}</b> (${esc(sug.motivo)}).</div>` : '<div class="motivo">Sem sugestão automática. Pode ser um avulso de verdade.</div>'}
    <label for="sel-${i}">Contar como</label>
    <select id="sel-${i}" data-i="${i}">${opcoesElenco(sug ? sug.roster_id : null)}</select>
    <div class="row-actions">
      <button type="button" class="btn btn-outline-dark btn-sm" data-act="previa" data-i="${i}">Ver prévia</button>
      <button type="button" class="btn btn-ouro btn-sm" data-act="unificar" data-i="${i}">Unificar</button>
      <button type="button" class="btn btn-outline-dark btn-sm" data-act="outra" data-i="${i}">É outra pessoa</button>
    </div>
    <div class="previa-slot" id="previa-${i}" aria-live="polite"></div>
  </div>`;
}

function renderPendencias(){
  const soltos = QL.nomesSoltos(S.fichas, S.resolver);
  const naoSao = naoSaoSet();
  S.pend = soltos.map(s => ({ ...s, sug: QL.sugerir(s, S.elenco, S.fichas, S.resolver, naoSao) }));
  const com = S.pend.map((p, i) => [p, i]).filter(([p]) => p.sug.length);
  const sem = S.pend.map((p, i) => [p, i]).filter(([p]) => !p.sug.length);
  $('cnt-pendencias').textContent = com.length || '';
  $('pendList').className = '';
  $('pendList').innerHTML =
    (com.length ? com.map(([p, i]) => cardPendente(p, i)).join('') : '<p class="vazio">✅ Nenhum nome com sugestão pendente.</p>') +
    (sem.length ? `<details class="grupo"><summary>Avulsos sem sugestão (${sem.length})</summary><div class="corpo">${sem.map(([p, i]) => cardPendente(p, i)).join('')}</div></details>` : '');
}

function previaHtml(p){
  const bloco = (t, x) => `<div><b>${t}</b>${plural(x.jogos, 'jogo', 'jogos')} · ${x.gols} gols · ${x.assist} assist.<br>${esc(camisasTxt(x.camisas))}</div>`;
  const conf = p.conflitos.length ? `<div class="conflito"><b>⚠ Jogaram no mesmo jogo:</b> provavelmente são pessoas diferentes.<ul>${
    p.conflitos.map(c => `<li>${quando(c)}: "${esc(c.ficha_nome)}" #${c.ficha_camisa ?? '—'} e "${esc(c.ficha_alvo)}" #${c.camisa_alvo ?? '—'}</li>`).join('')}</ul></div>` : '';
  const outros = p.ligadas_a_outros.length ? `<div class="conflito">Algumas fichas já estão ligadas a: ${esc(p.ligadas_a_outros.map(o => o.name).join(', '))}. Elas não mudam.</div>` : '';
  return `<div class="previa">
    <div class="cols">${bloco('Agora: ' + esc(p.alvo.name), p.agora)}${bloco('Depois', p.depois)}</div>
    ${conf}${outros}
    <details><summary>${plural(p.fichas.length, 'ficha', 'fichas')} com o nome "${esc(p.nome)}"</summary><ul>${
      p.fichas.map(f => `<li>${quando(f)} · ${esc(camisasTxt(f.shirt != null ? [f.shirt] : []))} · ${esc(f.position || 'sem posição')} · ${f.gols || 0}g ${f.assist || 0}a</li>`).join('')}</ul></details>
  </div>`;
}

async function acaoPendente(act, i){
  const p = S.pend[i]; if(!p) return;
  const sel = $('sel-' + i);
  const rid = Number(sel.value);
  const slot = $('previa-' + i);
  if(!rid){ slot.innerHTML = '<p class="error-msg">Escolha o jogador do elenco.</p>'; sel.focus(); return; }
  if(S.semMigracao){ slot.innerHTML = '<p class="error-msg">Funções do banco ainda não instaladas.</p>'; return; }
  try{
    if(act === 'previa'){
      slot.innerHTML = previaHtml(await rpc('unif_previa', { p_nome: p.nome, p_roster_id: rid }));
    } else if(act === 'outra'){
      await rpc('unif_nao_e_a_mesma', { p_nome: p.nome, p_roster_id: rid });
      await recarregar();
      aviso(`Ok: "${p.nome}" não é "${nomeElenco(rid)}". Dá para desfazer na aba Feitas.`, 'ok');
    } else if(act === 'unificar'){
      const pv = await rpc('unif_previa', { p_nome: p.nome, p_roster_id: rid });
      slot.innerHTML = previaHtml(pv);
      const conflito = pv.conflitos.length > 0;
      const corpo = `<p>"<b>${esc(p.nome)}</b>" passa a contar como "<b>${esc(pv.alvo.name)}</b>".</p>
        <p>${esc(pv.alvo.name)}: ${pv.agora.jogos} jogos, ${pv.agora.gols} gols → <b>${pv.depois.jogos} jogos, ${pv.depois.gols} gols</b>.</p>
        ${conflito ? `<p class="error-msg"><b>Atenção:</b> os dois jogaram no mesmo jogo (${pv.conflitos.length}). Só unifique se for a mesma pessoa lançada duas vezes.</p>` : ''}
        <p>Nenhuma ficha é alterada e dá para desfazer depois.</p>`;
      if(!await confirmar(conflito ? 'Unificar mesmo assim?' : 'Confirmar unificação', corpo, conflito ? 'Unificar mesmo assim' : 'Unificar')) return;
      await rpc('unif_aplicar', { p_nome: p.nome, p_roster_id: rid, p_forcar: conflito });
      await recarregar();
      aviso(`Pronto: "${p.nome}" agora conta como ${pv.alvo.name}.`, 'ok');
    }
  }catch(e){
    slot.innerHTML = `<p class="error-msg">${esc(e.message || 'Erro')}</p>`;
  }
}

/* ---------- Feitas ---------- */
function logDe(acao, filtro){ return S.log.find(l => l.acao === acao && !l.desfeita_em && filtro(l.detalhes)); }

function renderFeitas(){
  const regras = S.aliases.filter(a => a.ativo);
  const linhas = regras.map(a => {
    const l = logDe('unificar', d => Number(d.alias_id) === a.id);
    return `<div class="feita"><div class="txt"><b>${esc(a.alias)}</b> → ${esc(nomeElenco(a.roster_id))}<small>desde ${dataBR(a.created_at)}${l && l.detalhes.forcado ? ' · forçada' : ''}</small></div>
      ${l ? `<button type="button" class="btn btn-outline-dark btn-sm" data-act="desfazer" data-log="${l.id}" data-desc="${esc(a.alias + ' → ' + nomeElenco(a.roster_id))}">Desfazer</button>` : '<small>sem registro</small>'}</div>`;
  }).join('');

  const fichasLog = S.log.filter(l => l.acao === 'vincular_ficha' && !l.desfeita_em);
  const fichasHtml = fichasLog.map(l => `<div class="feita"><div class="txt">Ficha de <b>${esc(l.detalhes.player_name)}</b>: ${l.detalhes.novo == null ? 'solta do elenco' : 'ligada a ' + esc(nomeElenco(l.detalhes.novo))}<small>${dataBR(l.at)}</small></div>
    <button type="button" class="btn btn-outline-dark btn-sm" data-act="desfazer" data-log="${l.id}" data-desc="ficha de ${esc(l.detalhes.player_name)}">Desfazer</button></div>`).join('');

  const outras = S.log.filter(l => l.acao === 'nao_e_a_mesma' && !l.desfeita_em);
  const outrasHtml = outras.map(l => `<div class="feita"><div class="txt"><b>${esc(l.detalhes.nome)}</b> não é ${esc(nomeElenco(l.detalhes.roster_id))}<small>${dataBR(l.at)}</small></div>
    <button type="button" class="btn btn-outline-dark btn-sm" data-act="desfazer" data-log="${l.id}" data-desc="${esc(l.detalhes.nome)} não é ${esc(nomeElenco(l.detalhes.roster_id))}">Desfazer</button></div>`).join('');

  // vínculos antigos (feitos pela tela velha): ficha ligada a um jogador com nome diferente, sem regra
  const regraKeys = new Set(regras.map(a => QL.sqlKey(a.alias)));
  const legado = new Map();
  S.fichas.forEach(f => {
    if(f.roster_id == null) return;
    const r = S.elenco.find(x => x.id === f.roster_id);
    if(!r || QL.norm(r.name) === QL.norm(f.player_name) || regraKeys.has(QL.sqlKey(f.player_name))) return;
    const k = QL.sqlKey(f.player_name) + '|' + r.id;
    if(!legado.has(k)) legado.set(k, { nome: f.player_name.trim(), jogador: r.name, n: 0 });
    legado.get(k).n++;
  });
  const legadoHtml = [...legado.values()].map(x => `<div class="feita"><div class="txt"><b>${esc(x.nome)}</b> → ${esc(x.jogador)}<small>${plural(x.n, 'ficha ligada', 'fichas ligadas')} pela tela antiga</small></div></div>`).join('');

  const hist = S.log.slice(0, 15).map(l => {
    const t = { unificar: 'Unificou ' + (l.detalhes.alias || '') + ' → ' + (l.detalhes.roster_name || ''), vincular_ficha: 'Corrigiu a ficha de ' + (l.detalhes.player_name || ''), nao_e_a_mesma: 'Marcou que ' + (l.detalhes.nome || '') + ' é outra pessoa', desfazer: 'Desfez uma ação' }[l.acao] || l.acao;
    return `<div class="feita ${l.desfeita_em ? 'desfeita' : ''}"><div class="txt">${esc(t)}<small>${dataBR(l.at)}${l.desfeita_em ? ' · desfeita' : ''}</small></div></div>`;
  }).join('');

  const total = regras.length + fichasLog.length + outras.length;
  $('cnt-feitas').textContent = total || '';
  const bloco = (titulo, html, vazio) => `<div class="card"><div class="bloco-titulo"><b>${titulo}</b></div>${html || `<p class="help">${vazio}</p>`}</div>`;
  $('feitasList').className = '';
  $('feitasList').innerHTML =
    bloco('Regras de unificação ativas', linhas, 'Nenhuma ainda.') +
    (fichasLog.length ? bloco('Fichas corrigidas uma a uma', fichasHtml) : '') +
    (outras.length ? bloco('Marcados como "é outra pessoa"', outrasHtml) : '') +
    (legado.size ? bloco('Vínculos antigos (não são regras)', legadoHtml) : '') +
    (S.logOk ? bloco('Últimas ações', hist, 'Sem ações registradas.') : '');
}

async function desfazer(logId, desc){
  if(!await confirmar('Desfazer?', `<p>Desfazer: <b>${esc(desc)}</b>.</p><p>A regra fica guardada no histórico, só deixa de valer.</p>`, 'Desfazer')) return;
  try{ await rpc('unif_desfazer', { p_log_id: Number(logId) }); await recarregar(); aviso('Desfeito.', 'ok'); }
  catch(e){ aviso(e.message || 'Não foi possível desfazer.', 'erro'); }
}

/* ---------- Qualidade ---------- */
function grupo(titulo, itens, htmlItem, dica){
  const n = itens.length;
  return `<details class="grupo"${n ? ' open' : ''}><summary>${n ? '⚠️' : '✅'} ${esc(titulo)} (${n})</summary><div class="corpo">${
    n ? (dica ? `<p class="help">${dica}</p>` : '') + itens.map(htmlItem).join('') : '<p class="vazio">Nada encontrado.</p>'}</div></details>`;
}

function renderQualidade(){
  const a = QL.auditar({ fichas: S.fichas, partidas: S.partidas, elenco: S.elenco, resolver: S.resolver });
  S.audit = a;
  const problemas = a.duplicadoNoJogo.length + a.camisaRepetida.length + a.golsDiferentes.length + a.poucosJogadores.length + a.posicaoForaPadrao.length + a.posicaoDesconhecida.length;
  const cnt = $('cnt-qualidade'); cnt.textContent = problemas || '✓'; cnt.classList.toggle('ok', !problemas);

  $('qualList').className = '';
  $('qualList').innerHTML =
    grupo('Mesmo jogador duas vezes no mesmo jogo', a.duplicadoNoJogo, d => `<div class="item-q"><b>${esc(d.jogador)}</b> · ${quando(d)}<br>${
      d.fichas.map(f => `<span class="chip">${esc(f.nome)} ${f.camisa != null ? '#' + f.camisa : ''} ${esc(f.posicao || '')}</span>${
        f.roster_id != null && !S.semMigracao ? `<button type="button" class="btn btn-outline-dark btn-sm" data-act="soltar" data-ficha="${f.id}" data-desc="${esc(f.nome)}">Soltar vínculo</button> ` : ''}`).join('')}</div>`,
      'Se forem duas pessoas, "Soltar vínculo" desliga a ficha do jogador do elenco (o nome e os números da ficha não mudam). Se for uma pessoa só, corrija a ficha em Jogos.') +
    grupo('Gols da ficha diferentes do placar', a.golsDiferentes, g => `<div class="item-q">${quando(g)}: placar <b>${g.placar}</b>, ficha <b>${g.ficha}</b></div>`, 'Corrija em Jogos (placar ou gols da ficha).') +
    grupo('Camisa repetida no mesmo jogo', a.camisaRepetida, c => `<div class="item-q">${quando(c)}: #${c.camisa} usada por ${esc(c.nomes.join(' e '))}</div>`) +
    grupo('Jogos com poucas fichas (menos de 8)', a.poucosJogadores, j => `<div class="item-q">${quando(j)}: ${plural(j.fichas, 'ficha', 'fichas')}</div>`) +
    grupo('Posições escritas de jeitos diferentes', a.posicaoForaPadrao, p => `<div class="item-q"><b>${p.canonica}</b>: ${p.variantes.map(v => `<span class="chip">${esc(v.texto)} ×${v.qtd}</span>`).join('')}</div>`, 'Só informativo: nada é alterado. A sigla à esquerda é o padrão sugerido.') +
    grupo('Posições não reconhecidas', a.posicaoDesconhecida, p => `<div class="item-q"><span class="chip">${esc(p.texto)} ×${p.qtd}</span></div>`) +
    grupo('Fichas sem camisa', a.semCamisa, f => `<div class="item-q">${esc(f.nome)} · ${quando(f)}</div>`) +
    grupo('Jogadores do elenco sem nenhuma ficha', a.elencoSemFicha, e => `<div class="item-q">${esc(e.nome)}</div>`) +
    grupo('Nomes avulsos (fora do elenco)', a.avulsos, x => `<div class="item-q">${esc(x.nome)} · ${plural(x.jogos, 'jogo', 'jogos')}</div>`, 'Podem ser convidados de verdade. Os que parecem alguém do elenco estão em Pendências.');
}

async function soltarFicha(id, desc){
  if(!await confirmar('Soltar vínculo?', `<p>A ficha "<b>${esc(desc)}</b>" deixa de estar ligada ao jogador do elenco e passa a valer pelo nome escrito nela.</p><p>Dá para desfazer na aba Feitas.</p>`, 'Soltar')) return;
  try{ await rpc('unif_vincular_ficha', { p_lineup_id: Number(id), p_roster_id: null }); await recarregar(); aviso('Ficha solta.', 'ok'); }
  catch(e){ aviso(e.message || 'Não foi possível soltar.', 'erro'); }
}

/* ---------- página ---------- */
function renderTudo(){ renderPendencias(); renderFeitas(); renderQualidade(); }

function mostrarAba(nome){
  document.querySelectorAll('[role="tab"]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === nome)));
  document.querySelectorAll('[role="tabpanel"]').forEach(p => { p.hidden = p.id !== 'tab-' + nome; });
}

async function onAdminReady(){
  mostrarAba('pendencias');
  await recarregar();
}

document.addEventListener('click', (e) => {
  const tab = e.target.closest('[data-tab]'); if(tab){ mostrarAba(tab.dataset.tab); return; }
  const b = e.target.closest('[data-act]'); if(!b) return;
  const act = b.dataset.act;
  if(act === 'previa' || act === 'unificar' || act === 'outra') acaoPendente(act, Number(b.dataset.i));
  else if(act === 'desfazer') desfazer(b.dataset.log, b.dataset.desc);
  else if(act === 'soltar') soltarFicha(b.dataset.ficha, b.dataset.desc);
});
document.addEventListener('change', (e) => {
  if(e.target.matches('select[data-i]')){ const s = $('previa-' + e.target.dataset.i); if(s) s.innerHTML = ''; }
});
$('loginForm').addEventListener('submit', (e) => { e.preventDefault(); doLogin(); });
$('btnSair').addEventListener('click', doLogout);

if(accessToken) showMain();
