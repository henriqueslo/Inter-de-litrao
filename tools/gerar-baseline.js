#!/usr/bin/env node
// Gera supabase/baseline/0000-baseline.sql a partir do esquema coletado em produção
// (supabase/baseline/coletar.sql -> esquema-producao-AAAA-MM-DD.json).
// O arquivo gerado é REFERÊNCIA (documentação versionada do banco real), não é para rodar em produção.
// Uso: node tools/gerar-baseline.js [arquivo.json]
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', 'supabase', 'baseline');
const arq = process.argv[2] || fs.readdirSync(dir).filter((f) => /^esquema-producao-.*\.json$/.test(f)).sort().pop();
if (!arq) { console.error('Nenhum esquema-producao-*.json em supabase/baseline'); process.exit(1); }
const j = JSON.parse(fs.readFileSync(path.join(dir, path.basename(arq)), 'utf8'));
const out = [];
const p = (s = '') => out.push(s);
const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';

p('-- BASELINE DO BANCO DE PRODUÇÃO (schema public) — GERADO por tools/gerar-baseline.js');
p('-- Fonte: ' + path.basename(arq) + ' (coletado com supabase/baseline/coletar.sql).');
p('-- REFERÊNCIA PARA REVISÃO E TESTES: não rode em produção. Para atualizar, rode coletar.sql de novo e regenere.');
p('');
p('-- ===== Tabelas e colunas =====');
const tabelas = {};
for (const c of j.colunas) (tabelas[c.tabela] ||= []).push(c);
const views = new Set(j.views.map((v) => v.nome));
for (const [t, cols] of Object.entries(tabelas)) {
  if (views.has(t)) continue;
  p('create table public.' + q(t) + ' (');
  p(cols.map((c) => '  ' + q(c.coluna) + ' ' + c.udt + (c.anulavel === 'NO' ? ' not null' : '') + (c.padrao ? ' default ' + c.padrao : '')).join(',\n'));
  p(');');
}
p('');
p('-- ===== Constraints (p=primária, f=estrangeira, u=única, c=check) =====');
for (const c of j.constraints) p('alter table ' + c.tabela + ' add constraint ' + q(c.nome) + ' ' + c.definicao + (c.validada ? '' : ' not valid') + ';');
p('');
p('-- ===== Índices =====');
for (const i of j.indices) p(i.definicao + ';');
p('');
p('-- ===== RLS =====');
for (const t of j.tabelas_rls) if (t.tipo === 'r') p('alter table public.' + q(t.nome) + (t.rls ? ' enable' : ' disable') + ' row level security;');
p('');
p('-- ===== Policies =====');
for (const x of j.policies) {
  p('create policy ' + q(x.nome) + ' on public.' + q(x.tabela) + ' as ' + (x.permissiva === 'PERMISSIVE' ? 'permissive' : 'restrictive') + ' for ' + x.comando.toLowerCase() + ' to ' + x.roles.join(', ').replace(/[{}]/g, ''));
  if (x.using) p('  using ' + x.using.replace(/\n\s*/g, ' '));
  if (x.with_check) p('  with check ' + x.with_check.replace(/\n\s*/g, ' '));
  p(';');
}
p('');
p('-- ===== Views =====');
for (const v of j.views) {
  const opc = (j.tabelas_rls.find((t) => t.nome === v.nome) || {}).opcoes;
  p('create view public.' + q(v.nome) + (opc ? ' with (' + opc.join(', ') + ')' : '') + ' as' + v.definicao.replace(/\n\s*/g, ' ').replace(/;\s*$/, '') + ';');
}
p('');
p('-- ===== Funções =====');
for (const f of j.funcoes) p(f.definicao.trim().replace(/\$function\$\s*$/, '$function$') + ';\n');
p('-- ===== Permissões de tabela (anon / authenticated) =====');
for (const g of j.permissoes_tabela) p('grant ' + g.permissoes.replace(/,/g, ', ').toLowerCase() + ' on public.' + q(g.tabela) + ' to ' + g.quem + ';');
p('');
p('-- ===== Permissões de execução de funções =====');
for (const g of j.permissoes_funcao) p('grant execute on function public.' + g.funcao + ' to ' + g.quem + ';  -- confira os argumentos no bloco de funções');
p('');
p('-- Contagens no dia da coleta: ' + JSON.stringify(j.contagens));
fs.writeFileSync(path.join(dir, '0000-baseline.sql'), out.join('\n') + '\n');
console.log('gerado supabase/baseline/0000-baseline.sql (' + out.length + ' linhas)');
