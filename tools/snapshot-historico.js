// Tira uma "foto" do histórico público (jogos, fichas, elenco, ranking, votos) e salva em snapshots/.
// Só lê (GET com a chave pública). Uso: node tools/snapshot-historico.js [nome-opcional]
const fs = require('fs');
const path = require('path');
const { capturar, hash } = require('./historico-lib');

(async () => {
  const tabelas = await capturar();
  const resumo = {};
  let falhou = false;
  for (const [nome, linhas] of Object.entries(tabelas)) {
    if (!Array.isArray(linhas)) { resumo[nome] = { erro: linhas.erro }; falhou = true; continue; }
    resumo[nome] = { linhas: linhas.length, hash: hash(linhas) };
  }
  if (falhou) { console.error('✗ não consegui ler todas as tabelas:', resumo); process.exit(1); }

  const dir = path.join(__dirname, '..', 'snapshots');
  fs.mkdirSync(dir, { recursive: true });
  const agora = new Date().toISOString();
  const rotulo = (process.argv[2] || 'historico').replace(/[^\w-]/g, '_');
  const arq = path.join(dir, `${rotulo}-${agora.replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(arq, JSON.stringify({ criado_em: agora, resumo, tabelas }, null, 1));

  console.log('✓ snapshot salvo em ' + path.relative(process.cwd(), arq));
  for (const [nome, r] of Object.entries(resumo)) console.log(`  ${nome.padEnd(16)} ${String(r.linhas).padStart(5)} linhas  ${r.hash.slice(0, 12)}`);
})().catch(e => { console.error('✗ ' + e.message); process.exit(1); });
