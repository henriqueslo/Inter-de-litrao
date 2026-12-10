const test = require('node:test');
const assert = require('node:assert/strict');
const QL = require('../../js/qualidade-logic.js');

const elenco = [
  { id: 1, name: 'Antônio' }, { id: 2, name: 'Guilherme (Pops)' }, { id: 3, name: 'Carlos Eduardo Costa' },
  { id: 4, name: 'Pedro Henrique' }, { id: 5, name: 'Gustavo Tonato' }, { id: 6, name: 'Gustavo Rezende' }, { id: 7, name: 'Rafael Dirun' },
];
let seq = 0;
const F = (match_id, player_name, extra = {}) => ({ id: ++seq, match_id, player_name, shirt_number: null, position: null, gols: 0, assistencias: 0, roster_id: null, ...extra });

test('norm tira acento, parênteses e espaços', () => {
  assert.equal(QL.norm('  Antônio '), 'antonio');
  assert.equal(QL.norm('Guilherme (Pops)'), 'guilherme pops');
});

test('resolvedor segue a ordem do banco: roster_id > alias ativo > nome único do elenco', () => {
  const r = QL.criarResolvedor(elenco, [{ alias: 'Dirun', roster_id: 7, ativo: true }, { alias: 'Gui', roster_id: 2, ativo: false }]);
  assert.equal(r(F(1, 'x', { roster_id: 3 })), 3);
  assert.equal(r(F(1, ' dirun ')), 7);
  assert.equal(r(F(1, 'Gui')), null, 'alias desativado não vale');
  assert.equal(r(F(1, 'ANTÔNIO')), 1);
  assert.equal(r(F(1, 'Antonio')), null, 'sem acento NÃO é igual para o banco');
});

test('nome do elenco repetido não resolve sozinho', () => {
  const r = QL.criarResolvedor([{ id: 1, name: 'Zé' }, { id: 2, name: 'zé ' }], []);
  assert.equal(r(F(1, 'Zé')), null);
});

test('sugestões: acento, parcial, iniciais e erro de digitação', () => {
  assert.equal(QL.pontuar('Antonio', 'Antônio').score, 100);
  assert.ok(QL.pontuar('Gui', 'Guilherme (Pops)').score >= 45);
  assert.equal(QL.pontuar('PH', 'Pedro Henrique').score, 60);
  assert.equal(QL.pontuar('Gustvo Tonato', 'Gustavo Tonato').score, 85);
  assert.equal(QL.pontuar('Eduardo', 'Carlos Eduardo Costa').score, 45);
  assert.equal(QL.pontuar('Bruno Lopes', 'Gustavo Tonato').score, 0);
});

test('quem já jogou junto no mesmo jogo vai para o fim e é marcado', () => {
  const fichas = [F(1, 'Gustavo', { shirt_number: 11 }), F(1, 'Gustavo Tonato', { roster_id: 5 }), F(2, 'Gustavo', { shirt_number: 11 })];
  const res = QL.criarResolvedor(elenco, []);
  const solto = QL.nomesSoltos(fichas, res).find(s => s.nome === 'Gustavo');
  assert.equal(solto.jogos, 2);
  const sug = QL.sugerir(solto, elenco, fichas, res, new Set());
  assert.equal(sug[0].nome, 'Gustavo Rezende', 'Rezende nunca jogou junto, vem primeiro');
  assert.equal(sug.find(s => s.nome === 'Gustavo Tonato').juntos, 1);
});

test('"é outra pessoa" tira o par das sugestões', () => {
  const fichas = [F(1, 'Gui')];
  const res = QL.criarResolvedor(elenco, []);
  const solto = QL.nomesSoltos(fichas, res)[0];
  assert.equal(QL.sugerir(solto, elenco, fichas, res, new Set()).length, 1);
  assert.equal(QL.sugerir(solto, elenco, fichas, res, new Set(['gui|2'])).length, 0);
});

test('posições: variantes e erro de digitação viram a mesma sigla', () => {
  assert.equal(QL.posicaoCanonica('Lateral Dierito'), 'LD');
  assert.equal(QL.posicaoCanonica('ALAD'), 'ALD');
  assert.equal(QL.posicaoCanonica('Volante'), 'VOL');
  assert.equal(QL.posicaoCanonica('Freitinhas'), null);
});

test('auditoria encontra os problemas conhecidos', () => {
  const partidas = [{ id: 1, date: '2026-08-12', opponent: 'Fiasco', home_score: 1 }, { id: 2, date: '2026-12-09', opponent: 'Só Tapa', home_score: 0 }];
  const fichas = [
    F(1, 'Gabriel', { shirt_number: 1, position: 'Gol' }), F(1, 'Gabriel', { shirt_number: 4, position: 'ZAG' }),
    F(1, 'Pão', { shirt_number: 13, position: 'vol' }), F(1, 'Diego', { shirt_number: 13, position: 'VOL' }),
    F(1, 'Gustavo Tonato', { roster_id: 5, shirt_number: 2 }), F(1, 'Gustavo', { roster_id: 5 }),
    F(2, 'Rafael Dirun', { shirt_number: 5, position: 'Lateral Dierito', gols: 2 }),
  ];
  const res = QL.criarResolvedor(elenco, []);
  const a = QL.auditar({ fichas, partidas, elenco, resolver: res });
  assert.deepEqual(a.duplicadoNoJogo.map(d => d.jogador).sort(), ['Gabriel', 'Gustavo Tonato']);
  assert.equal(a.camisaRepetida.length, 1);
  assert.equal(a.camisaRepetida[0].camisa, 13);
  assert.deepEqual(a.golsDiferentes.map(g => [g.placar, g.ficha]).sort(), [[0, 2], [1, 0]]);
  assert.equal(a.semCamisa.length, 1);
  assert.ok(a.posicaoForaPadrao.some(p => p.canonica === 'VOL' && p.variantes[0].texto === 'vol'));
  assert.ok(a.posicaoForaPadrao.some(p => p.canonica === 'LD'));
  assert.ok(a.elencoSemFicha.some(e => e.nome === 'Pedro Henrique'));
  assert.equal(a.poucosJogadores.length, 2);
});

test('conferirPlacar: gol contra do adversário entra no placar do Inter, sem jogador', () => {
  const fichas = [{ gols: 2 }, { gols: 1 }, { gols: 0 }];
  assert.deepEqual(
    (({ interOk, esperadoInter }) => ({ interOk, esperadoInter }))(QL.conferirPlacar({ home_score: 4, away_score: 1, gols_contra_adv: 1 }, fichas)),
    { interOk: true, esperadoInter: 4 });
  assert.equal(QL.conferirPlacar({ home_score: 4, away_score: 1 }, fichas).interOk, false, 'sem o gol contra o placar não bate');
  assert.equal(QL.conferirPlacar({ home_score: null, away_score: null }, fichas).interOk, null, 'sem placar não audita');
});

test('conferirPlacar: gol contra de jogador do Inter conta no placar do adversário', () => {
  const fichas = [{ gols: 1, gols_contra: 1 }, { gols: 0, gols_contra: 1 }];
  assert.equal(QL.conferirPlacar({ home_score: 1, away_score: 2 }, fichas).adversarioOk, true);
  assert.equal(QL.conferirPlacar({ home_score: 1, away_score: 1 }, fichas).adversarioOk, false, 'adversário não pode ter menos que os gols contra');
  assert.equal(QL.conferirPlacar({ home_score: 1, away_score: 1 }, [{ gols: 1 }]).adversarioOk, true);
});

test('auditar: gol contra do adversário não vira divergência', () => {
  const partidas = [{ id: 1, date: '2026-11-18', opponent: 'X', home_score: 3, away_score: 0, gols_contra_adv: 1 }];
  const fichas = [{ id: 1, match_id: 1, player_name: 'Antônio', gols: 2, roster_id: 1 }];
  const resolver = QL.criarResolvedor(elenco, []);
  const a = QL.auditar({ elenco, fichas, partidas, resolver });
  assert.equal(a.golsDiferentes.length, 0);
  const b = QL.auditar({ elenco, fichas, partidas: [{ ...partidas[0], gols_contra_adv: 0 }], resolver });
  assert.equal(b.golsDiferentes.length, 1);
});
