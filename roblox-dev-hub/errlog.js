// Journal des erreurs (data/errors.json, les 80 dernières) : erreurs imprévues du serveur et des pages.
// Une erreur imprévue n'arrête plus le serveur (avant, elle le faisait redémarrer : fenêtre rechargée, page blanche).
const fs = require('fs');
const path = require('path');
const { DATA_DIR } = require('./db');

const FILE = path.join(DATA_DIR, 'errors.json');
const MAX = 80;
let list = null;
let saveTimer = null;

function load() {
  if (list) return list;
  try { list = JSON.parse(fs.readFileSync(FILE, 'utf8')).errors || []; } catch { list = []; }
  return list;
}
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { fs.mkdirSync(DATA_DIR, { recursive: true }); fs.writeFileSync(FILE + '.tmp', JSON.stringify({ errors: list })); fs.renameSync(FILE + '.tmp', FILE); } catch {}
  }, 500);
  if (saveTimer.unref) saveTimer.unref();
}

// where : server | page ; même message répété : on compte au lieu d'ajouter une ligne.
function add(where, err, extra = {}) {
  load();
  const message = String((err && err.message) || err || 'error').slice(0, 500);
  const stack = String((err && err.stack) || '').split('\n').slice(0, 8).join('\n').slice(0, 1500);
  const version = require('./package.json').version;
  const same = list.find((e) => e.where === where && e.message === message && e.version === version);
  if (same) { same.count = (same.count || 1) + 1; same.at = new Date().toISOString(); }
  else list.unshift({ at: new Date().toISOString(), where, message, stack, version, ...extra, count: 1 });
  list.sort((a, b) => b.at.localeCompare(a.at));
  if (list.length > MAX) list.length = MAX;
  save();
}

function all() { return load(); }
function clear() { list = []; save(); return { ok: true }; }

// Filet de sécurité du serveur. Trop d'erreurs d'affilée (boucle) : on s'arrête et la fenêtre relance un serveur propre.
let burst = [];
function guard() {
  const onError = (kind) => (e) => {
    // Port déjà pris, etc. : le serveur ne peut pas tourner, on s'arrête comme avant.
    if (e && (e.code === 'EADDRINUSE' || e.code === 'EACCES') && e.syscall === 'listen') { console.error(e); process.exit(1); }
    try { add('server', e, { kind }); } catch {}
    console.error(`[Rovex] ${kind}:`, e);
    burst = burst.filter((t) => Date.now() - t < 60e3).concat(Date.now());
    if (burst.length > 30) process.exit(1);
  };
  process.on('uncaughtException', onError('uncaughtException'));
  process.on('unhandledRejection', onError('unhandledRejection'));
}

module.exports = { add, all, clear, guard };
