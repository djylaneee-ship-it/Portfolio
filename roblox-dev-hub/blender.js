// Pont vers Blender : l'add-on « Claude Blender MCP » (dossier blender/) écoute sur 127.0.0.1:9876 et reçoit des
// commandes JSON, une par ligne ({id, command, params} → {id, status, result|error}). Rovex parle directement à
// ce port (pas besoin de Python) et donne ses outils à Claude : modélisation, Edit Mode, sculpt, rig et animation par
// bpy + la boîte à outils rx de l'add-on (blender_execute_python), vue multi-angles (blender_view), captures et tous
// les outils d'animation R6 (r6_*). Source de l'add-on : blender/addon (zip refait par blender/build_addon.py).
// Désactivé tant que l'utilisateur ne l'active pas.
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const db = require('./db');

const SETTINGS_FILE = path.join(db.DATA_DIR, 'blender.json');
const EXPORT_DIR = path.join(path.dirname(db.DATA_DIR), 'blender-exports');
const ADDON_VERSION = '0.2.1';
const ADDON_ZIP = path.join(__dirname, 'blender', `claude_blender_mcp-${ADDON_VERSION}.zip`);
const SPEC = JSON.parse(fs.readFileSync(path.join(__dirname, 'blender', 'tools.json'), 'utf8'));
const NAMES = new Set(SPEC.tools.map((t) => t.name));
const LONG = new Set(['r6_preview', 'r6_export', 'blender_view']);
const IMAGES = new Set(['blender_viewport_screenshot', 'blender_view', 'r6_preview']);
// Vieil add-on (0.1.x) : pas de rx ni de vue multi-angles.
const OLD_ADDON = `\nL'add-on Blender est trop ancien : installe claude_blender_mcp-${ADDON_VERSION}.zip (Rovex › Blender › étape 1).\nThe Blender add-on is outdated: ask the user to install claude_blender_mcp-${ADDON_VERSION}.zip (Rovex > Blender > step 1: Edit > Preferences > Add-ons > Install from Disk), then retry.`;
const newer = (a, b) => { const x = String(a || '0').split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== y[i]) return (x[i] || 0) > y[i]; } return true; };

function readSettings() {
  try { return { enabled: false, port: 9876, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch { return { enabled: false, port: 9876 }; }
}
function writeSettings(b = {}) {
  const cur = readSettings();
  let port = cur.port;
  // Port vérifié seulement quand on le change (un ancien réglage reste utilisable pour allumer / couper les outils).
  if (b.port !== undefined && b.port !== '') {
    port = Number(b.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) {
      throw Object.assign(new Error('Port invalide : choisis un nombre entre 1024 et 65535 (9876 par défaut). / Invalid port (1024-65535).'), { key: 'blPort', code: 400 });
    }
  }
  const next = { enabled: b.enabled === undefined ? cur.enabled : Boolean(b.enabled), port };
  fs.mkdirSync(db.DATA_DIR, { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(next));
  return next;
}
const enabled = () => readSettings().enabled;
const owns = (name) => enabled() && NAMES.has(name);

function tools() {
  if (!enabled()) return [];
  return SPEC.tools.map((t) => (t.name === 'blender_execute_python'
    ? { ...t, description: `${t.description}\nExport folder (rx.export_fbx default): ${EXPORT_DIR}` }
    : t));
}

// Blender est-il lancé sur ce PC ? (pour dire « Blender fermé » ou « add-on pas démarré ») : true, false ou null (inconnu).
let procCache = { at: 0, value: null };
function blenderRunning() {
  if (Date.now() - procCache.at < 15000) return Promise.resolve(procCache.value);
  return new Promise((resolve) => {
    const done = (v) => { procCache = { at: Date.now(), value: v }; resolve(v); };
    try {
      if (process.platform === 'win32') {
        execFile('tasklist', ['/FI', 'IMAGENAME eq blender.exe', '/NH', '/FO', 'CSV'], { timeout: 3000, windowsHide: true },
          (e, out) => done(e ? null : /blender\.exe/i.test(String(out))));
      } else {
        execFile('pgrep', ['-xi', 'blender'], { timeout: 3000 }, (e, out) => done(e ? (e.code === 1 ? false : null) : String(out).trim().length > 0));
      }
    } catch { done(null); }
  });
}

// Messages clairs (français puis anglais pour Claude) selon la panne.
const HOW_START = 'vue 3D › touche N › onglet Claude › Start Server';
const MESSAGES = {
  closed: (port) => `Blender est fermé : rien ne répond sur 127.0.0.1:${port}. Ouvre Blender : l'add-on « Claude Blender MCP » démarre son serveur tout seul (sinon, dans Blender : ${HOW_START}).\n`
    + `EN: Blender is closed (nothing answers on 127.0.0.1:${port}). Open Blender with the Claude Blender MCP add-on enabled (3D View > N panel > Claude tab > Start Server).`,
  stopped: (port) => `Blender est ouvert, mais le serveur de l'add-on n'écoute pas sur le port ${port}. Dans Blender : ${HOW_START}. Si l'onglet Claude n'existe pas, active « Claude Blender MCP » dans Edit › Preferences › Add-ons.\n`
    + `EN: Blender is open but the add-on server is not listening on port ${port}: 3D View > N panel > Claude tab > Start Server (enable the Claude Blender MCP add-on first if the tab is missing).`,
  unknown: (port) => `Blender n'est pas joignable sur 127.0.0.1:${port} : Blender est fermé ou le serveur de l'add-on n'est pas démarré. Ouvre Blender, puis ${HOW_START}.\n`
    + `EN: Blender is not reachable on 127.0.0.1:${port}. Open Blender with the Claude Blender MCP add-on enabled and start its server (3D View > N panel > Claude tab > Start Server).`,
  busy: (cmd, s) => `Blender n'a pas répondu en ${s} s à « ${cmd} » : il est occupé (rendu, gros calcul) ou une fenêtre de Blender attend un clic. Regarde Blender, puis réessaie.\n`
    + `EN: Blender did not answer '${cmd}' in ${s} s (busy, or a Blender dialog is waiting).`,
  dropped: (cmd) => `Blender a coupé la connexion sans répondre à « ${cmd} » : il a peut-être planté, ou le serveur de l'add-on a été arrêté. Rouvre Blender et relance le serveur (${HOW_START}).\n`
    + `EN: Blender closed the connection without answering '${cmd}' (crashed, or the add-on server was stopped).`,
  protocol: (port) => `Un autre programme répond sur le port ${port}, pas l'add-on Claude Blender MCP. Change le port dans Rovex et dans les préférences de l'add-on (Edit › Preferences › Add-ons › Claude Blender MCP).\n`
    + `EN: Another program answers on port ${port}, not the Claude Blender MCP add-on.`,
};
const fail = (kind, message, extra = {}) => Object.assign(new Error(message), { kind, ...extra });

// Une connexion par commande, réponse = une ligne JSON.
function sendOnce(command, params, timeout, port) {
  const id = crypto.randomBytes(6).toString('hex');
  return new Promise((resolve, reject) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    let buf = '';
    let connected = false;
    let settled = false;
    const finish = (e, v) => { if (settled) return; settled = true; clearTimeout(timer); sock.destroy(); if (e) reject(e); else resolve(v); };
    const timer = setTimeout(() => finish(connected
      ? fail('busy', MESSAGES.busy(command, Math.round(timeout / 1000)))
      : fail('closed', MESSAGES.unknown(port), { timedOut: true })), connected ? timeout : Math.min(5000, timeout));
    sock.setEncoding('utf8');
    sock.on('connect', () => {
      connected = true;
      clearTimeout(timer);
      sock.setTimeout(timeout, () => finish(fail('busy', MESSAGES.busy(command, Math.round(timeout / 1000)))));
      sock.write(JSON.stringify({ id, command, params }) + '\n');
    });
    sock.on('data', (d) => {
      buf += d;
      if (buf.length > 64 * 1024 * 1024) return finish(fail('protocol', 'Réponse de Blender trop grosse (plus de 64 Mo). / Blender reply larger than 64 MB'));
      const i = buf.indexOf('\n');
      if (i < 0) return;
      let reply;
      try { reply = JSON.parse(buf.slice(0, i)); } catch { return finish(fail('protocol', MESSAGES.protocol(port))); }
      if (!reply || typeof reply !== 'object' || !('status' in reply)) return finish(fail('protocol', MESSAGES.protocol(port)));
      if (reply.status === 'ok') return finish(null, reply.result);
      const tb = String(reply.traceback || '').trim();
      const msg = String(reply.error || 'unknown error');
      // Commande inconnue = add-on trop ancien pour cet outil.
      const kind = /Unknown command/i.test(msg) ? 'old' : 'blender';
      finish(fail(kind, `Erreur dans Blender pendant « ${command} » / Blender error in '${command}': ${msg}${tb ? '\n--- Blender traceback (tail) ---\n' + tb.slice(-2000) : ''}`));
    });
    sock.on('error', (e) => finish(connected
      ? fail('dropped', MESSAGES.dropped(command), { cause: e.code })
      : fail('closed', MESSAGES.unknown(port), { refused: e.code === 'ECONNREFUSED' })));
    sock.on('close', () => finish(fail(connected ? 'dropped' : 'closed', connected ? MESSAGES.dropped(command) : MESSAGES.unknown(port))));
  });
}

// Commandes sans effet sur la scène : on peut les renvoyer si la connexion a sauté.
const SAFE = new Set(['ping', 'scene_info', 'object_info', 'mesh_stats', 'viewport_screenshot', 'view', 'r6_inspect_rig', 'r6_list_presets', 'r6_get_pose', 'r6_read_clip', 'r6_analyze', 'r6_preview', 'r6_list_weapons', 'r6_list_actions']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Dernières commandes envoyées à Blender (en mémoire) : la page Blender montre la dernière et son résultat.
const history = [];
function log(label, ms, error) {
  history.unshift({ command: label, at: new Date().toISOString(), ms, ok: !error, error: error ? String(error).split('\n')[0].slice(0, 240) : '' });
  history.length = Math.min(history.length, 8);
}

// Envoie une commande : une reconnexion si Blender refuse (serveur en train de redémarrer, ex. ouverture d'un .blend)
// ou coupe une commande sans effet ; panne expliquée en clair (Blender fermé / add-on pas démarré / occupé…).
async function send(command, params = {}, timeout = 120e3, opts = {}) {
  const { port } = readSettings();
  const clean = Object.fromEntries(Object.entries(params || {}).filter(([, v]) => v !== null && v !== undefined));
  const t0 = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      const out = await sendOnce(command, clean, timeout, port);
      if (!opts.quiet) log(opts.label || command, Date.now() - t0);
      return out;
    } catch (e) {
      const again = attempt === 0 && !opts.quiet && ((e.kind === 'closed' && e.refused) || (e.kind === 'dropped' && SAFE.has(command)));
      if (again) { await sleep(e.kind === 'closed' ? 400 : 800); continue; }
      if (e.kind === 'closed') {
        const running = await blenderRunning();
        if (running !== null) { e.kind = running ? 'stopped' : 'closed'; e.message = MESSAGES[e.kind](port); }
      }
      if (!opts.quiet) log(opts.label || command, Date.now() - t0, e.message);
      throw e;
    }
  }
}

const text = (v) => ({ type: 'text', text: JSON.stringify(v, null, 1) });
// Image renvoyée par l'add-on (fichier PNG sur le disque) : montrée à Claude.
function withImage(result) {
  const p = result && typeof result === 'object' && result.path;
  if (p && fs.existsSync(p)) {
    try { return { content: [{ type: 'image', data: fs.readFileSync(p).toString('base64'), mimeType: 'image/png' }, text(result)] }; } catch {}
  }
  return { content: [text({ warning: 'Image file not found on disk; nothing to display.', result })] };
}

// Outil MCP → commande de l'add-on (mêmes règles que le serveur Python d'origine).
async function call(name, a = {}) {
  if (name === 'r6_list_presets') {
    let result = await send('r6_list_presets', { compact: Boolean(a.names_only) });
    let presets = result && result.presets;
    if (Array.isArray(presets)) {
      if (a.category) presets = presets.filter((p) => String(p.category || '').toLowerCase().includes(String(a.category).toLowerCase()));
      const count = presets.length;
      if (a.names_only) {
        const grouped = {};
        for (const p of presets) (grouped[p.category || '?'] = grouped[p.category || '?'] || []).push(p.name);
        presets = grouped;
      }
      result = { ...result, presets, count };
    }
    return { content: [text(result)] };
  }
  const command = name.startsWith('blender_') ? name.slice(8) : name;
  // Valeurs par défaut du schéma, comme le serveur Python d'origine (qui les envoie toujours).
  const spec = SPEC.tools.find((t) => t.name === name);
  const defaults = Object.fromEntries(Object.entries((spec && spec.inputSchema.properties) || {}).filter(([, p]) => p.default !== undefined).map(([k, p]) => [k, p.default]));
  let params = { ...defaults, ...a };
  let timeout = LONG.has(name) ? 300e3 : 120e3;
  if (name === 'blender_execute_python') {
    timeout = Math.max(1000, (Number(a.timeout_s) || 180) * 1000);
    params = { code: a.code, fresh: Boolean(a.fresh), export_dir: EXPORT_DIR };
  }
  if (name === 'r6_create_animation') params.params = a.params || {};
  if (name === 'r6_export') {
    params.output_dir = a.output_dir || EXPORT_DIR;
    fs.mkdirSync(params.output_dir, { recursive: true });
    params.joints = Array.isArray(a.joints) && a.joints.length ? a.joints : null;
    params.grip = a.grip && a.grip !== 'tool' ? a.grip : null;
  }
  let result;
  try {
    result = await send(command, params, timeout, { label: name });
  } catch (e) {
    if (e.kind === 'old' || /Unknown command '(view|mesh_stats)'|name 'rx' is not defined/.test(e.message)) { e.kind = 'old'; e.message += OLD_ADDON; }
    throw e;
  }
  if (name === 'blender_ping' && result && typeof result === 'object') {
    result.port = result.port || readSettings().port;
    if (!newer(result.addon_version, ADDON_VERSION)) result.warning = OLD_ADDON.trim();
  }
  if (IMAGES.has(name)) return withImage(result);
  return { content: [text(result)] };
}

// Familles d'outils montrées sur la page Blender (noms = outils MCP de tools.json).
const FAMILIES = [
  { id: 'model', tools: ['blender_scene_info', 'blender_object_info', 'blender_execute_python', 'blender_view', 'blender_mesh_stats', 'blender_viewport_screenshot'] },
  { id: 'material', tools: ['blender_execute_python', 'blender_set_scene_settings', 'blender_view'] },
  { id: 'anim', tools: SPEC.tools.map((t) => t.name).filter((n) => n.startsWith('r6_') && n !== 'r6_export').concat('blender_set_frame') },
  { id: 'export', tools: ['r6_export', 'blender_save_file', 'blender_execute_python'] },
];

// Cherche l'add-on sur les ports voisins (le port a pu être changé dans les préférences de l'add-on).
const SCAN_PORTS = Array.from({ length: 10 }, (_, i) => 9876 + i);
async function scan() {
  const { port } = readSettings();
  const found = [];
  await Promise.all(SCAN_PORTS.filter((p) => p !== port).map(async (p) => {
    try {
      const r = await sendOnce('ping', {}, 1500, p);
      if (r && typeof r === 'object' && 'addon_version' in r) found.push({ port: p, addon: String(r.addon_version || '?'), blender: r.blender || '', file: r.file ? String(r.file).split(/[\\/]/).pop() : '' });
    } catch {}
  }));
  return found.sort((a, b) => a.port - b.port);
}

// Pour la page Blender de l'app : Blender répond-il, quelle version, quelle panne ? + diagnostic pas à pas.
// opts.scan : cherche aussi l'add-on sur les autres ports (bouton de la page).
async function status(opts = {}) {
  const s = readSettings();
  const t0 = Date.now();
  let ping = null;
  let error = '';
  let kind = '';
  try { ping = await send('ping', {}, 4000, { quiet: true }); } catch (e) { error = e.message.split('\n')[0]; kind = e.kind || 'error'; }
  const latency = Date.now() - t0;
  const addonOld = Boolean(ping) && !newer(ping.addon_version, ADDON_VERSION);
  const loadErrors = ping && ping.load_errors && typeof ping.load_errors === 'object' ? Object.keys(ping.load_errors) : [];
  const reach = ping ? (addonOld ? 'old' : 'ready') : kind; // ready | old | closed | stopped | busy | dropped | protocol
  // Étapes du test de connexion (ok : true / false / null = pas vérifiable).
  const portOpen = ping ? true : ['busy', 'dropped', 'protocol'].includes(kind) ? true : false;
  const checks = [
    { id: 'process', ok: ping || kind === 'stopped' ? true : kind === 'closed' && procCache.value === false ? false : portOpen && kind !== 'protocol' ? true : null },
    { id: 'port', ok: portOpen, port: s.port },
    { id: 'reply', ok: portOpen ? Boolean(ping) : null, ms: ping ? latency : null },
    { id: 'version', ok: ping ? !addonOld : null, have: ping ? String(ping.addon_version || '?') : '', need: ADDON_VERSION },
    { id: 'commands', ok: ping ? loadErrors.length === 0 : null, n: ping && Array.isArray(ping.commands) ? ping.commands.length : 0, errors: loadErrors.slice(0, 4) },
    { id: 'enabled', ok: Boolean(s.enabled) },
  ];
  return {
    ...s, connected: Boolean(ping), reach, latency: ping ? latency : null, checks,
    blender: ping && ping.blender, file: ping && ping.file, addon: ping && ping.addon_version, addonOld, addonVersion: ADDON_VERSION,
    error, tools: SPEC.tools.length, families: FAMILIES, last: history[0] || null, history: history.slice(0, 6),
    exportDir: EXPORT_DIR, addonZip: ADDON_ZIP, addonFile: path.basename(ADDON_ZIP),
    ...(opts.scan && { found: await scan(), scanned: [SCAN_PORTS[0], SCAN_PORTS[SCAN_PORTS.length - 1]] }),
  };
}

const INSTRUCTIONS = `\n\nBlender is connected through Rovex with full access: for ANY 3D modeling task (model, mesh, weapon, pet, prop, creature…) you MUST make it in Blender, not from Roblox parts.
Workflow: blender_scene_info -> build step by step with blender_execute_python and the rx toolkit (rx.prim, then Edit Mode with \`with rx.edit(ob) as bm:\` + rx.extrude / rx.inset / rx.bevel / rx.loop_cut, modifiers, rx.sculpt brushes for organic shapes, rx.paint colors) -> after EVERY step look at it with blender_view (front, right, top, persp; wireframe to check topology) and fix -> rx.stats for polycount (keep Roblox models light) -> rx.armature + rx.skin + rx.key / rx.pose to rig and animate -> rx.export_fbx and tell the user the file path (Roblox Studio: 3D Importer). Keep code in small calls: variables persist between calls. Errors come back with the Blender traceback and state: read them and fix the code.
For Roblox R6 animations: ${SPEC.instructions || ''}`;

// Code Python lancé dans Blender par d'autres modules de Rovex (ex. import des modèles Meshy).
const run = (code, timeout = 120e3, label = 'execute_python') => send('execute_python', { code, export_dir: EXPORT_DIR }, timeout, { label });

module.exports = { readSettings, writeSettings, enabled, owns, tools, call, run, status, ADDON_ZIP, ADDON_VERSION, EXPORT_DIR, INSTRUCTIONS, SETTINGS_FILE };
