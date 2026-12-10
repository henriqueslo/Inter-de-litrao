// Compara o histórico ATUAL do site com um snapshot e acusa qualquer diferença.
// Só lê. Sai com código 1 se algo mudou (use antes/depois de cada passo do plano de rollback).
// Uso: node tools/verificar-historico.js [arquivo.json] [--ignorar=player_stats,roster]
//   sem arquivo: usa o snapshot mais recente de snapshots/.
// Obs.: jogos novos, fichas novas ou votos novos feitos DEPOIS do snapshot aparecem como diferença;
// tire um snapshot novo logo antes de cada mudança para comparar só o efeito dela.
const fs = require('fs');
const path = require('path');
const { capturar, canonico, hash, TABELAS } = require('./historico-lib');

const args = process.argv.slice(2);
const ignorar = new Set(((args.find(a => a.startsWith('--ignorar=')) || '').split('=')[1] || '').split(',').filter(Boolean));
let arq = args.find(a => !a.startsWith('--'));
if (!arq) {
  const dir = path.join(__dirname, '..', 'snapshots');
  // o mais recente pelo horário de criação do arquivo (não pela ordem alfabética do nome)
  const lista = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort((x, y) => fs.statSync(path.join(dir, x)).mtimeMs - fs.statSync(path.join(dir, y)).mtimeMs) : [];
  if (!lista.length) { console.error('✗ nenhum snapshot em snapshots/. Rode antes: node tools/snapshot-historico.js'); process.exit(1); }
  arq = path.join(dir, lista[lista.length - 1]);
}

(async () => {
  const base = JSON.parse(fs.readFileSync(arq, 'utf8'));
  console.log(`Comparando com ${path.relative(process.cwd(), arq)} (de ${base.criado_em})`);
  const agora = await capturar();
  let diferencas = 0;

  for (const t of TABELAS) {
    if (ignorar.has(t.nome)) { console.log(`- ${t.nome}: ignorada`); continue; }
    const antes = base.tabelas[t.nome], depois = agora[t.nome];
    if (!Array.isArray(depois)) { console.log(`✗ ${t.nome}: erro ao ler (${depois.erro})`); diferencas++; continue; }
    if (hash(antes) === hash(depois)) { console.log(`✓ ${t.nome}: idêntica (${depois.length} linhas)`); continue; }
    diferencas++;
    console.log(`✗ ${t.nome}: DIFERENTE (antes ${antes.length} linhas, agora ${depois.length})`);
    if (!t.chave) continue;
    const mapa = (ls) => new Map(ls.map(l => [l[t.chave], canonico(l)]));
    const a = mapa(antes), b = mapa(depois);
    const out = [];
    for (const [k, v] of a) { if (!b.has(k)) out.push(`    sumiu    ${t.chave}=${k}`); else if (b.get(k) !== v) out.push(`    mudou    ${t.chave}=${k}\n      antes:  ${v}\n      agora:  ${b.get(k)}`); }
    for (const k of b.keys()) if (!a.has(k)) out.push(`    apareceu ${t.chave}=${k}`);
    console.log(out.slice(0, 15).join('\n') + (out.length > 15 ? `\n    ... e mais ${out.length - 15}` : ''));
  }

  if (diferencas) { console.log(`\n✗ ${diferencas} tabela(s) com diferença. Se não foi proposital, PARE e siga docs/ROLLBACK-BACKOFFICE.md.`); process.exit(1); }
  console.log('\n✓ histórico idêntico ao snapshot');
})().catch(e => { console.error('✗ ' + e.message); process.exit(1); });
