// Leitura SOMENTE LEITURA do histórico público do Inter de Litrão (chave publishable, só GET).
// Usado por snapshot-historico.js e verificar-historico.js.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// js/config.js declara const SUPABASE_URL / SUPABASE_KEY; lemos de lá para não duplicar.
function lerConfig() {
  const txt = fs.readFileSync(path.join(__dirname, '..', 'js', 'config.js'), 'utf8');
  const url = /SUPABASE_URL\s*=\s*'([^']+)'/.exec(txt);
  const key = /SUPABASE_KEY\s*=\s*'([^']+)'/.exec(txt);
  if (!url || !key) throw new Error('js/config.js sem SUPABASE_URL/SUPABASE_KEY');
  return { url: url[1], key: key[1] };
}

// Colunas explícitas: nunca baixamos roster.user_id (identificador de conta).
const TABELAS = [
  { nome: 'matches',          query: 'select=*&order=id.asc',                        chave: 'id' },
  { nome: 'lineup_entries',   query: 'select=*&order=id.asc',                        chave: 'id' },
  { nome: 'roster',           query: 'select=id,name,position&order=id.asc',         chave: 'id' },
  { nome: 'player_stats',     query: 'select=*&order=name.asc',                      chave: 'name' },
  { nome: 'mvp_vote_counts',  query: 'select=*',                                     chave: null },
];

async function lerTabela(cfg, t) {
  const linhas = [];
  const passo = 1000;
  for (let ini = 0; ; ini += passo) {
    const res = await fetch(`${cfg.url}/rest/v1/${t.nome}?${t.query}`, {
      headers: { apikey: cfg.key, Authorization: `Bearer ${cfg.key}`, Range: `${ini}-${ini + passo - 1}`, 'Range-Unit': 'items' },
    });
    if (!res.ok) throw new Error(`${t.nome}: HTTP ${res.status}`);
    const lote = await res.json();
    linhas.push(...lote);
    if (lote.length < passo) break;
  }
  return linhas;
}

// JSON com chaves em ordem fixa, para o hash não depender da ordem do servidor.
function canonico(v) {
  if (Array.isArray(v)) return '[' + v.map(canonico).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonico(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
const hash = (linhas) => crypto.createHash('sha256').update(canonico(linhas.map(canonico).sort())).digest('hex');

async function capturar() {
  const cfg = lerConfig();
  const tabelas = {};
  for (const t of TABELAS) {
    try { tabelas[t.nome] = await lerTabela(cfg, t); }
    catch (e) { tabelas[t.nome] = { erro: e.message }; }
  }
  return tabelas;
}

module.exports = { capturar, canonico, hash, TABELAS };
