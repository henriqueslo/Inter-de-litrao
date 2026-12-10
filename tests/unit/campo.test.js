const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../../js/campo-logic.js');

test('toda formação tem 11 lugares, 1 goleiro e ids únicos', () => {
  C.FORMACOES.forEach((f) => {
    const l = C.layout(f);
    assert.equal(l.length, 11, f);
    assert.equal(l.filter((x) => x.pos === 'GOL').length, 1, f);
    assert.equal(new Set(l.map((x) => x.id)).size, 11, f);
    l.forEach((x) => { assert.ok(x.x > 0 && x.x < 100 && x.y > 0 && x.y < 100, f + ' ' + x.id); assert.ok(C.POS_NOME[x.pos], x.pos); });
  });
});

test('o nome da formação bate com a quantidade de jogadores por linha', () => {
  const l = C.layout('4-3-3');
  assert.equal(l.filter((x) => ['LE', 'ZAG', 'LD'].includes(x.pos)).length, 4);
  assert.equal(l.filter((x) => ['MEI', 'VOL'].includes(x.pos)).length, 3);
  assert.equal(l.filter((x) => ['PE', 'ATA', 'PD'].includes(x.pos)).length, 3);
  assert.equal(C.layout('xx').length, 0);
});

test('encaixar mantém o lugar salvo, usa a posição para ficha antiga e manda o resto ao banco', () => {
  const r = C.encaixar([
    { id: 1, slot: 'ZAG2' },
    { id: 2, pos: 'GOL' },
    { id: 3, pos: 'ZAG' },
    { id: 4, pos: 'SUB' },
    { id: 5, slot: 'ATA1', banco: true },
  ], '4-4-2');
  assert.equal(r.porSlot.ZAG2, 1);
  assert.equal(r.porSlot.GOL1, 2);
  assert.equal(r.porSlot.ZAG1, 3);
  assert.deepEqual(r.banco.sort(), [4, 5]);
});

test('lugar repetido: o segundo jogador procura outro lugar', () => {
  const r = C.encaixar([{ id: 1, slot: 'ATA1' }, { id: 2, slot: 'ATA1', pos: 'ATA' }], '4-4-2');
  assert.equal(r.porSlot.ATA1, 1);
  assert.equal(r.porSlot.ATA2, 2);
});

test('trocar de formação realoca quem perdeu o lugar para posição parecida', () => {
  // ALD não existe no 4-4-2: vai para o lateral direito
  const r = C.encaixar([{ id: 1, slot: 'ALD1', pos: 'ALD' }], '4-4-2');
  assert.equal(r.porSlot.LD1, 1);
});

test('melhorFormacao escolhe a que acomoda mais jogadores', () => {
  const tres = ['GOL', 'ZAG', 'ZAG', 'ZAG', 'ALE', 'ALD', 'MEI', 'MEI', 'VOL', 'ATA', 'ATA'].map((pos, i) => ({ id: i, pos }));
  assert.equal(C.melhorFormacao(tres), '3-5-2');
  assert.equal(C.melhorFormacao([]), '4-4-2');
});
