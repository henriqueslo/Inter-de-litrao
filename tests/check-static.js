// Verificações rápidas, sem navegador:
//  1) todo JavaScript (arquivos .js e <script> dentro dos HTML) tem sintaxe válida
//  2) toda página tem a política de segurança (CSP)
//  3) páginas de admin têm noindex
//  4) nenhuma chave secreta (service_role) no repositório
//  5) nenhuma fonte/estilo/script carregado de terceiros (Google Fonts etc.)
//  6) páginas de admin sem handlers inline e sem script-src unsafe-inline
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const skip = new Set(['node_modules', '.git', 'tests', 'playwright-report', 'test-results']);
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(f.name)) continue;
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p); else files.push(p);
  }
})(root);

let errors = 0;
const fail = (msg) => { console.error('✗ ' + msg); errors++; };
const syntax = (code, label) => {
  const tmp = path.join(require('os').tmpdir(), 'chk-' + process.pid + '.js');
  fs.writeFileSync(tmp, code);
  try { execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }); }
  catch (e) { fail(`sintaxe inválida em ${label}\n${e.stderr.toString().split('\n').slice(0, 4).join('\n')}`); }
};

for (const f of files) {
  const rel = path.relative(root, f);
  if (f.endsWith('.js')) syntax(fs.readFileSync(f, 'utf8'), rel);
  if (f.endsWith('.html')) {
    const html = fs.readFileSync(f, 'utf8');
    [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((m, i) => syntax(m[1], `${rel} (script inline ${i + 1})`));
    if (!/http-equiv="Content-Security-Policy"/.test(html)) fail(`${rel}: falta a política de segurança (CSP)`);
    if (/^admin/.test(path.basename(f)) && !/name="robots"[^>]*noindex/.test(html)) fail(`${rel}: falta noindex`);
  }
  // admin: sem handlers inline (onclick=...) e sem script inline permitido pela política de segurança
  if (/^(admin[\w-]*\.html|js[\\/]admin-[\w-]+\.js)$/.test(rel)) {
    const txt = fs.readFileSync(f, 'utf8');
    if (/\son[a-z]+\s*=\s*["']/i.test(txt)) fail(`${rel}: handler inline (onclick=...); use data-act + delegação de eventos`);
    if (rel.endsWith('.html') && /script-src[^;"]*unsafe-inline/.test(txt)) fail(`${rel}: a política de segurança não pode liberar script inline`);
  }
  if (/\.(html|css|js)$/.test(f) && !rel.startsWith('assets')) {
    const txt = fs.readFileSync(f, 'utf8');
    if (/fonts\.(googleapis|gstatic)\.com/.test(txt)) fail(`${rel}: usa fonte de terceiros (Google Fonts); as fontes são hospedadas em assets/fonts`);
  }
  if (/\.(html|js|sql|md|json)$/.test(f) && !rel.startsWith('package-lock')) {
    const txt = fs.readFileSync(f, 'utf8');
    if (/service_role[\s\S]{0,40}eyJ/.test(txt) || /sb_secret_/.test(txt)) fail(`${rel}: parece conter chave secreta do Supabase`);
  }
}

if (errors) { console.error(`\n${errors} problema(s) encontrado(s).`); process.exit(1); }
console.log('✓ verificações estáticas ok');
