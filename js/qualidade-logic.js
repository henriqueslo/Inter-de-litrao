/* Lógica PURA do backoffice v2 (sem DOM, sem rede): resolução de nomes, sugestões de unificação
   e auditoria de qualidade. Funciona no navegador (global QL) e no Node (node --test tests/unit). */
(function (root) {
  'use strict';

  /* Mesma regra do banco (unif_resolver): lower + trim, SEM tirar acentos */
  const sqlKey = (s) => String(s == null ? '' : s).trim().toLowerCase();

  /* Para comparar nomes "no olho": sem acentos, sem parênteses/pontuação, espaços colapsados */
  function norm(s) {
    return String(s == null ? '' : s)
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  }
  const tokens = (s) => norm(s).split(' ').filter(Boolean);

  function levenshtein(a, b) {
    const m = a.length, n = b.length;
    if (!m) return n; if (!n) return m;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const cur = [i];
      for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[n];
  }

  /* ---------- conferência do placar com a ficha ----------
     Placar do Inter = gols dos jogadores + gol contra do ADVERSÁRIO.
     Placar do adversário >= gols contra de jogadores do Inter (o resto são gols dele que a ficha não registra). */
  const n0 = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  function conferirPlacar(partida, fichas) {
    const lista = fichas || [];
    const golsJogadores = lista.reduce((s, f) => s + n0(f.gols), 0);
    const golsContraAdv = n0(partida && partida.gols_contra_adv);
    const golsContraInter = lista.reduce((s, f) => s + n0(f.gols_contra), 0);
    const esperadoInter = golsJogadores + golsContraAdv;
    const home = partida && partida.home_score != null ? n0(partida.home_score) : null;
    const away = partida && partida.away_score != null ? n0(partida.away_score) : null;
    return {
      golsJogadores, golsContraAdv, golsContraInter, esperadoInter, home, away,
      interOk: home == null ? null : home === esperadoInter,
      adversarioOk: away == null ? null : away >= golsContraInter,
    };
  }

  /* ---------- resolução ficha -> jogador (espelha unif_resolver) ---------- */
  function criarResolvedor(elenco, aliases) {
    const ativos = new Map();
    (aliases || []).forEach(a => { if (a.ativo) ativos.set(sqlKey(a.alias), a.roster_id); });
    const porNome = new Map();
    (elenco || []).forEach(r => { const k = sqlKey(r.name); porNome.set(k, porNome.has(k) ? null : r.id); });
    return function resolver(ficha) {
      if (ficha.roster_id != null) return ficha.roster_id;
      const k = sqlKey(ficha.player_name);
      if (ativos.has(k)) return ativos.get(k);
      const u = porNome.get(k);
      return u == null ? null : u;
    };
  }

  /* ---------- sugestões ---------- */
  const iniciais = (s) => tokens(s).map(t => t[0]).join('');

  /* Pontua um nome solto contra um jogador do elenco. 0 = sem relação. */
  function pontuar(nomeSolto, nomeElenco) {
    const a = norm(nomeSolto), b = norm(nomeElenco);
    if (!a || !b) return { score: 0 };
    if (a === b) return { score: 100, motivo: 'igual, só muda acento/maiúscula' };
    const ta = tokens(nomeSolto), tb = tokens(nomeElenco);
    if (a.length >= 5 && levenshtein(a, b) <= 1) return { score: 85, motivo: 'quase igual (1 letra de diferença)' };
    const sigla = a.replace(/ /g, '');
    if (ta.length === 1 && sigla.length >= 2 && sigla.length <= 3 && /^[a-z]+$/.test(sigla) && tb.length >= 2 && iniciais(nomeElenco).startsWith(sigla))
      return { score: 60, motivo: 'iniciais de ' + nomeElenco };
    // todas as palavras do solto são começo de palavras do elenco (Gui -> Guilherme, Carlos E -> Carlos Eduardo)
    const usados = new Set();
    const cobre = ta.every(x => {
      const i = tb.findIndex((y, idx) => !usados.has(idx) && (y === x || (x.length >= 3 && y.startsWith(x))));
      if (i < 0) return false; usados.add(i); return true;
    });
    if (cobre) {
      const exato = ta.every(x => tb.includes(x));
      if (ta.length >= 2) return { score: exato ? 75 : 65, motivo: 'nome parcial de ' + nomeElenco };
      if (tb[0] === ta[0]) return { score: 55, motivo: 'primeiro nome de ' + nomeElenco };
      return { score: 45, motivo: 'começo do nome de ' + nomeElenco };
    }
    return { score: 0 };
  }
  const confianca = (s) => (s >= 85 ? 'alta' : s >= 60 ? 'media' : 'baixa');

  /* Fichas agrupadas por nome (chave sqlKey) que ainda NÃO resolvem para ninguém. */
  function nomesSoltos(fichas, resolver) {
    const grupos = new Map();
    fichas.forEach(f => {
      if (resolver(f) != null) return;
      const k = sqlKey(f.player_name); if (!k) return;
      if (!grupos.has(k)) grupos.set(k, { nome: String(f.player_name).trim(), fichas: [] });
      grupos.get(k).fichas.push(f);
    });
    return [...grupos.values()].map(g => ({
      nome: g.nome,
      fichas: g.fichas.length,
      jogos: new Set(g.fichas.map(f => f.match_id)).size,
      gols: g.fichas.reduce((s, f) => s + (f.gols || 0), 0),
      assist: g.fichas.reduce((s, f) => s + (f.assistencias || 0), 0),
      camisas: [...new Set(g.fichas.map(f => f.shirt_number).filter(x => x != null))].sort((x, y) => x - y),
      posicoes: [...new Set(g.fichas.map(f => f.position).filter(Boolean))],
      matchIds: [...new Set(g.fichas.map(f => f.match_id))],
    })).sort((a, b) => b.jogos - a.jogos || a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  /* Candidatos do elenco para um nome solto. `jogaramJuntos` = já existe ficha do jogador no mesmo jogo.
     `naoSao` = Set de "nomeKey|rosterId" que o admin marcou como pessoas diferentes. */
  function sugerir(solto, elenco, fichas, resolver, naoSao) {
    const doJogador = new Map(); // rosterId -> Set(match_id)
    fichas.forEach(f => { const r = resolver(f); if (r != null) { if (!doJogador.has(r)) doJogador.set(r, new Set()); doJogador.get(r).add(f.match_id); } });
    const k = sqlKey(solto.nome);
    const out = [];
    elenco.forEach(r => {
      if (naoSao && naoSao.has(k + '|' + r.id)) return;
      const p = pontuar(solto.nome, r.name);
      if (!p.score) return;
      const jogos = doJogador.get(r.id) || new Set();
      const juntos = solto.matchIds.filter(m => jogos.has(m));
      out.push({ roster_id: r.id, nome: r.name, score: p.score, confianca: confianca(p.score), motivo: p.motivo, juntos: juntos.length });
    });
    // quem já jogou junto no mesmo jogo é menos provável de ser a mesma pessoa
    out.sort((a, b) => (a.juntos > 0) - (b.juntos > 0) || b.score - a.score || a.nome.localeCompare(b.nome, 'pt-BR'));
    return out.slice(0, 4);
  }

  /* ---------- posições ---------- */
  const POSICOES = {
    GOL: ['gol', 'goleiro', 'gk', 'goalkeeper'],
    ZAG: ['zag', 'zagueiro', 'zagueira', 'zagueiro central'],
    LD:  ['ld', 'lateral direito', 'lat dir', 'lateral dir', 'lateral dierito', 'lateral direta'],
    LE:  ['le', 'lateral esquerdo', 'lat esq', 'lateral esq', 'lateral esquerda'],
    ALD: ['ald', 'alad', 'ala direito', 'ala direita'],
    ALE: ['ale', 'alae', 'ala esquerdo', 'ala esquerda'],
    VOL: ['vol', 'volante', 'volante central'],
    MEI: ['mei', 'meia', 'meio', 'meio campo', 'meio-campo', 'meia atacante', 'meio campista', 'meiocampista'],
    PD:  ['pd', 'ponta direita', 'ponta direito'],
    PE:  ['pe', 'ponta esquerda', 'ponta esquerdo'],
    ATA: ['ata', 'atacante', 'centroavante', 'cen'],
    SUB: ['sub', 'reserva', 'banco'],
  };
  const MAPA_POS = new Map();
  Object.entries(POSICOES).forEach(([canon, vars]) => vars.forEach(v => MAPA_POS.set(norm(v), canon)));
  const posicaoCanonica = (txt) => MAPA_POS.get(norm(txt)) || null;

  /* ---------- auditoria ---------- */
  function auditar({ fichas, partidas, elenco, resolver }) {
    const porJogo = new Map();
    fichas.forEach(f => { if (!porJogo.has(f.match_id)) porJogo.set(f.match_id, []); porJogo.get(f.match_id).push(f); });
    const partida = new Map(partidas.map(m => [m.id, m]));
    const quando = (id) => { const m = partida.get(id) || {}; return { match_id: id, date: m.date || null, opponent: m.opponent || null }; };
    const chaveJogador = (f) => { const r = resolver(f); return r != null ? 'r:' + r : 'n:' + norm(f.player_name); };
    const nomeDe = (f) => { const r = resolver(f); const j = r != null && elenco.find(e => e.id === r); return j ? j.name : f.player_name; };

    const duplicadoNoJogo = [], camisaRepetida = [], golsDiferentes = [], poucosJogadores = [];
    porJogo.forEach((lista, mid) => {
      const g = new Map();
      lista.forEach(f => { const k = chaveJogador(f); if (!g.has(k)) g.set(k, []); g.get(k).push(f); });
      g.forEach(fs => { if (fs.length > 1) duplicadoNoJogo.push({ ...quando(mid), jogador: nomeDe(fs[0]), fichas: fs.map(f => ({ id: f.id, nome: f.player_name, camisa: f.shirt_number, posicao: f.position, roster_id: f.roster_id })) }); });
      const c = new Map();
      lista.forEach(f => { if (f.shirt_number == null) return; if (!c.has(f.shirt_number)) c.set(f.shirt_number, []); c.get(f.shirt_number).push(f); });
      c.forEach((fs, camisa) => {
        if (new Set(fs.map(chaveJogador)).size > 1) camisaRepetida.push({ ...quando(mid), camisa, nomes: fs.map(f => f.player_name) });
      });
    });
    partidas.forEach(m => {
      if (m.home_score == null) return;
      const lista = porJogo.get(m.id) || [];
      const c = conferirPlacar(m, lista);
      if (c.interOk === false) golsDiferentes.push({ ...quando(m.id), placar: m.home_score, ficha: c.golsJogadores, contra: c.golsContraAdv });
      if (lista.length < 8) poucosJogadores.push({ ...quando(m.id), fichas: lista.length });
    });

    const semCamisa = fichas.filter(f => f.shirt_number == null).map(f => ({ id: f.id, nome: f.player_name, ...quando(f.match_id) }));

    const variantes = new Map(); // canon -> Map(raw -> qtd)
    const desconhecidas = new Map();
    fichas.forEach(f => {
      const raw = String(f.position || '').trim(); if (!raw) return;
      const c = posicaoCanonica(raw);
      const alvo = c ? (variantes.get(c) || variantes.set(c, new Map()).get(c)) : desconhecidas;
      alvo.set(raw, (alvo.get(raw) || 0) + 1);
    });
    const posicaoForaPadrao = [];
    variantes.forEach((m, canon) => { const diff = [...m.keys()].filter(r => r !== canon); if (diff.length) posicaoForaPadrao.push({ canonica: canon, variantes: [...m.entries()].filter(([r]) => r !== canon).map(([texto, qtd]) => ({ texto, qtd })) }); });
    const posicaoDesconhecida = [...desconhecidas.entries()].map(([texto, qtd]) => ({ texto, qtd }));

    const comFicha = new Set(fichas.map(resolver).filter(x => x != null));
    const elencoSemFicha = elenco.filter(r => !comFicha.has(r.id)).map(r => ({ id: r.id, nome: r.name }));
    const avulsos = nomesSoltos(fichas, resolver).map(s => ({ nome: s.nome, jogos: s.jogos }));
    const ord = (a, b) => String(b.date).localeCompare(String(a.date));

    return {
      duplicadoNoJogo: duplicadoNoJogo.sort(ord), camisaRepetida: camisaRepetida.sort(ord), golsDiferentes: golsDiferentes.sort(ord),
      poucosJogadores: poucosJogadores.sort(ord), semCamisa, posicaoForaPadrao, posicaoDesconhecida, elencoSemFicha, avulsos,
    };
  }

  const API = { conferirPlacar, sqlKey, norm, levenshtein, criarResolvedor, pontuar, nomesSoltos, sugerir, posicaoCanonica, auditar, POSICOES };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.QL = API;
})(typeof window !== 'undefined' ? window : globalThis);
