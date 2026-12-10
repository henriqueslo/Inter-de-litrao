/* Campo de futebol: formações, lugares (slots) e encaixe dos jogadores. Sem DOM: serve ao admin, à página pública e aos testes. */
(function (root) {
  'use strict';

  const POS_NOME = {
    GOL: 'Goleiro', ZAG: 'Zagueiro', LD: 'Lateral direito', LE: 'Lateral esquerdo',
    ALD: 'Ala direito', ALE: 'Ala esquerdo', VOL: 'Volante', MEI: 'Meia',
    PD: 'Ponta direita', PE: 'Ponta esquerda', ATA: 'Atacante',
  };

  // linhas do ataque para a defesa, da esquerda para a direita (o goleiro é sempre a última linha)
  const LINHAS = {
    '4-4-2':   [['ATA', 'ATA'], ['PE', 'VOL', 'MEI', 'PD'], ['LE', 'ZAG', 'ZAG', 'LD']],
    '4-3-3':   [['PE', 'ATA', 'PD'], ['MEI', 'VOL', 'MEI'], ['LE', 'ZAG', 'ZAG', 'LD']],
    '3-5-2':   [['ATA', 'ATA'], ['ALE', 'MEI', 'VOL', 'MEI', 'ALD'], ['ZAG', 'ZAG', 'ZAG']],
    '3-4-3':   [['PE', 'ATA', 'PD'], ['ALE', 'VOL', 'MEI', 'ALD'], ['ZAG', 'ZAG', 'ZAG']],
    '4-5-1':   [['ATA'], ['PE', 'MEI', 'VOL', 'MEI', 'PD'], ['LE', 'ZAG', 'ZAG', 'LD']],
    '5-4-1':   [['ATA'], ['PE', 'MEI', 'MEI', 'PD'], ['ALE', 'ZAG', 'ZAG', 'ZAG', 'ALD']],
    '4-2-3-1': [['ATA'], ['PE', 'MEI', 'PD'], ['VOL', 'VOL'], ['LE', 'ZAG', 'ZAG', 'LD']],
    '5-3-2':   [['ATA', 'ATA'], ['MEI', 'VOL', 'MEI'], ['ALE', 'ZAG', 'ZAG', 'ZAG', 'ALD']],
  };
  const FORMACOES = Object.keys(LINHAS);
  const PADRAO = '4-4-2';

  // quem pode ocupar o lugar de quem quando a posição exata não existe na formação
  const PARECIDOS = {
    GOL: [], ZAG: [], LD: ['ALD'], LE: ['ALE'], ALD: ['LD', 'PD'], ALE: ['LE', 'PE'],
    VOL: ['MEI'], MEI: ['VOL', 'PE', 'PD'], PD: ['ALD', 'MEI', 'ATA'], PE: ['ALE', 'MEI', 'ATA'], ATA: ['PE', 'PD'],
  };

  const posDoSlot = (slot) => String(slot || '').replace(/[0-9]+$/, '');

  /* Lugares da formação: [{ id:'ZAG2', pos:'ZAG', x:%, y:% }], do ataque (topo) ao goleiro (base) */
  function layout(formacao) {
    const linhas = LINHAS[formacao];
    if (!linhas) return [];
    const todas = linhas.concat([['GOL']]);
    const contagem = {};
    const out = [];
    todas.forEach((linha, i) => {
      const y = todas.length === 1 ? 50 : 13 + (i * 75) / (todas.length - 1);
      linha.forEach((pos, j) => {
        contagem[pos] = (contagem[pos] || 0) + 1;
        out.push({ id: pos + contagem[pos], pos, x: Math.round(((j + 1) * 1000) / (linha.length + 1)) / 10, y: Math.round(y * 10) / 10 });
      });
    });
    return out;
  }

  /* Encaixa jogadores nos lugares da formação.
     jogador: { id, slot?, pos?, banco? }.
     - quem tem `slot` válido e livre fica nele;
     - quem está marcado `banco` vai para o banco;
     - os demais (ficha antiga, formação trocada) entram no lugar livre da mesma posição (ou parecida), se houver; senão, banco.
     Devolve { porSlot: { slotId: id }, banco: [id] } */
  function encaixar(jogadores, formacao) {
    const lugares = layout(formacao);
    const livres = new Map(lugares.map((l) => [l.id, l]));
    const porSlot = {};
    const pendentes = [];
    const banco = [];
    jogadores.forEach((j) => {
      if (j.banco) { banco.push(j.id); return; }
      if (j.slot && livres.has(j.slot)) { porSlot[j.slot] = j.id; livres.delete(j.slot); return; }
      pendentes.push(j);
    });
    pendentes.forEach((j) => {
      const quer = [j.pos].concat(PARECIDOS[j.pos] || []).filter(Boolean);
      let achou = null;
      for (const p of quer) {
        achou = [...livres.values()].find((l) => l.pos === p);
        if (achou) break;
      }
      if (achou) { porSlot[achou.id] = j.id; livres.delete(achou.id); } else banco.push(j.id);
    });
    return { porSlot, banco };
  }

  /* Formação que melhor acomoda as posições dos jogadores (ficha antiga, sem formação salva) */
  function melhorFormacao(jogadores) {
    let melhor = PADRAO, max = -1;
    FORMACOES.forEach((f) => {
      const n = Object.keys(encaixar(jogadores, f).porSlot).length;
      if (n > max) { max = n; melhor = f; }
    });
    return melhor;
  }


  /* ---------- HTML do campo e do banco (texto puro: o admin e a página pública usam o mesmo desenho) ---------- */
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const primeiroNome = (n) => { const p = String(n || '').trim().split(/\s+/)[0] || ''; return p.length > 9 ? p.slice(0, 8) + '…' : p; };

  const LINHAS_SVG = '<svg class="campo-linhas" viewBox="0 0 100 125" preserveAspectRatio="none" aria-hidden="true" focusable="false">' +
    '<rect x="2" y="2" width="96" height="121" rx="2"/><line x1="2" y1="62.5" x2="98" y2="62.5"/><circle cx="50" cy="62.5" r="10"/>' +
    '<rect x="26" y="2" width="48" height="19"/><rect x="38" y="2" width="24" height="8"/>' +
    '<rect x="26" y="104" width="48" height="19"/><rect x="38" y="115" width="24" height="8"/></svg>';

  /* selos curtos do que o jogador fez: 2 gols, assistências, cartões, gol contra, MVP */
  function selosHtml(j) {
    const out = [];
    if (j.gols > 0) out.push('<span class="sl sl-gol" title="Gols">⚽' + j.gols + '</span>');
    if (j.assistencias > 0) out.push('<span class="sl sl-ast" title="Assistências">A' + j.assistencias + '</span>');
    if (j.amarelo > 0) out.push('<span class="sl sl-am" title="Amarelo"></span>');
    if (j.vermelho > 0) out.push('<span class="sl sl-vm" title="Vermelho"></span>');
    if (j.gols_contra > 0) out.push('<span class="sl sl-gc" title="Gol contra">GC' + j.gols_contra + '</span>');
    if (j.mvp) out.push('<span class="sl sl-mvp" title="Craque da partida">★</span>');
    return out.join('');
  }

  function bolinhaHtml(j) {
    const cam = j.shirt_number != null && j.shirt_number !== '' ? esc(j.shirt_number) : '–';
    return '<span class="cam">' + cam + '</span><span class="nm">' + esc(primeiroNome(j.player_name)) + '</span><span class="sls">' + selosHtml(j) + '</span>';
  }

  /* opts: { interativo, matchId }. porSlot: { slotId: jogador } (jogador = linha da ficha) */
  function campoHtml(formacao, porSlot, opts) {
    const o = opts || {};
    const lugares = layout(formacao);
    const itens = lugares.map((l) => {
      const j = porSlot[l.id];
      const pos = 'left:' + l.x + '%;top:' + l.y + '%';
      const nomePos = POS_NOME[l.pos] || l.pos;
      if (j) {
        const rotulo = (j.player_name || 'Jogador') + ', ' + nomePos;
        return o.interativo
          ? '<button type="button" class="slot cheio" style="' + pos + '" data-act="open-stat" data-match="' + o.matchId + '" data-row="' + esc(j.id) + '">' + bolinhaHtml(j) + '<span class="sr-only">. ' + esc(rotulo + '. Tocar para ver ou editar') + '</span></button>'
          : '<div class="slot cheio" style="' + pos + '" role="img" aria-label="' + esc(rotulo) + '">' + bolinhaHtml(j) + '</div>';
      }
      return o.interativo
        ? '<button type="button" class="slot vazio" style="' + pos + '" data-act="pick-slot" data-match="' + o.matchId + '" data-slot="' + l.id + '"><span class="cam">+</span><span class="nm">' + l.pos + '</span><span class="sr-only">. ' + esc(nomePos + ' (' + l.id + '), vazio. Tocar para escolher o jogador') + '</span></button>'
        : '<div class="slot vazio" style="' + pos + '" aria-hidden="true"><span class="cam">·</span><span class="nm">' + l.pos + '</span></div>';
    }).join('');
    return '<div class="campo" role="group" aria-label="Campo, formação ' + esc(formacao) + '">' + LINHAS_SVG + itens + '</div>';
  }

  function bancoHtml(jogadores, opts) {
    const o = opts || {};
    const chips = jogadores.map((j) => o.interativo
      ? '<button type="button" class="chip-banco" data-act="open-stat" data-match="' + o.matchId + '" data-row="' + esc(j.id) + '">' + bolinhaHtml(j) + '<span class="sr-only">. ' + esc((j.player_name || 'Jogador') + ', no banco. Tocar para ver ou editar') + '</span></button>'
      : '<div class="chip-banco" role="img" aria-label="' + esc((j.player_name || 'Jogador') + ', no banco') + '">' + bolinhaHtml(j) + '</div>').join('');
    const mais = o.interativo ? '<button type="button" class="chip-banco chip-mais" data-act="pick-banco" data-match="' + o.matchId + '"><span class="cam">+</span><span class="nm">Banco</span><span class="sr-only">. Adicionar jogador ao banco</span></button>' : '';
    if (!jogadores.length && !o.interativo) return '';
    return '<div class="banco"><div class="banco-titulo">Banco de reservas</div><div class="banco-lista">' + chips + mais + '</div></div>';
  }

  const API = { FORMACOES, PADRAO, POS_NOME, layout, encaixar, melhorFormacao, posDoSlot, campoHtml, bancoHtml, selosHtml };
  if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.CAMPO = API;
})(typeof window !== 'undefined' ? window : globalThis);
