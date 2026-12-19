// Ce que Rovex consomme sur le PC : processeur et mémoire de chaque processus (serveur + fenêtre),
// place prise sur le disque par dossier, et l'état du PC. Lu par la page « Journal des mises à jour ».
const fs = require('fs');
const os = require('os');
const path = require('path');
const db = require('./db');
const desktop = require('./desktop');

const BASE = path.dirname(db.DATA_DIR);

// % processeur du serveur depuis la dernière mesure (100 % = un cœur entier).
let lastCpu = { at: process.hrtime.bigint(), use: process.cpuUsage() };
function serverCpu() {
  const now = process.hrtime.bigint();
  const use = process.cpuUsage();
  const ms = Number(now - lastCpu.at) / 1e6;
  const busy = (use.user - lastCpu.use.user + use.system - lastCpu.use.system) / 1000;
  lastCpu = { at: now, use };
  return ms > 0 ? Math.max(0, (busy / ms) * 100) : 0;
}

// % processeur du PC entier (tous les cœurs).
let lastSys = os.cpus();
function systemCpu() {
  const cur = os.cpus();
  let idle = 0;
  let total = 0;
  cur.forEach((c, i) => {
    const p = lastSys[i];
    if (!p) return;
    for (const k of Object.keys(c.times)) total += c.times[k] - p.times[k];
    idle += c.times.idle - p.times.idle;
  });
  lastSys = cur;
  return total > 0 ? Math.max(0, Math.min(100, (1 - idle / total) * 100)) : 0;
}

// Taille d'un dossier (parcours sans bloquer, au plus 200 000 fichiers).
async function dirSize(dir, budget = { n: 200000 }) {
  let size = 0;
  let files = 0;
  let list;
  try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return { size, files }; }
  for (const e of list) {
    if (--budget.n < 0) break;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      const r = await dirSize(p, budget);
      size += r.size;
      files += r.files;
    } else if (e.isFile()) {
      try { size += (await fs.promises.stat(p)).size; files++; } catch {}
    }
  }
  return { size, files };
}

// Place sur le disque : recalculée au plus toutes les 60 s, en arrière-plan.
let disk = null;
let diskBusy = null;
async function measureDisk() {
  const rows = [];
  for (const top of ['data', 'media']) {
    let list = [];
    try { list = await fs.promises.readdir(path.join(BASE, top), { withFileTypes: true }); } catch {}
    let loose = 0;
    for (const e of list) {
      const p = path.join(BASE, top, e.name);
      if (e.isDirectory()) rows.push({ name: `${top}/${e.name}`, path: p, ...(await dirSize(p)) });
      else { try { loose += (await fs.promises.stat(p)).size; } catch {} }
    }
    if (loose) rows.push({ name: `${top}/*`, path: path.join(BASE, top), size: loose, files: 0 });
  }
  rows.sort((a, b) => b.size - a.size);
  let free = null;
  let total = null;
  try { const s = fs.statfsSync(BASE); free = s.bavail * s.bsize; total = s.blocks * s.bsize; } catch {}
  disk = { at: Date.now(), rows, used: rows.reduce((a, r) => a + r.size, 0), free, total, base: BASE };
  return disk;
}
function diskInfo(force) {
  if (!diskBusy && (force || !disk || Date.now() - disk.at > 60e3)) {
    diskBusy = measureDisk().finally(() => { diskBusy = null; });
  }
  return disk ? Promise.resolve(disk) : diskBusy;
}

async function stats({ force = false } = {}) {
  const mem = process.memoryUsage();
  const procs = [{ type: 'Server', pid: process.pid, cpu: serverCpu(), mem: mem.rss }];
  // La fenêtre (Electron) : processus principal, pages, GPU…
  if (desktop.available && desktop.available()) {
    try {
      const m = await desktop.call('metrics', {});
      if (Array.isArray(m)) procs.push(...m);
    } catch {}
  }
  return {
    at: Date.now(),
    uptime: process.uptime(),
    version: require('./package.json').version,
    procs,
    cpu: procs.reduce((a, p) => a + (p.cpu || 0), 0),
    mem: procs.reduce((a, p) => a + (p.mem || 0), 0),
    heap: { used: mem.heapUsed, total: mem.heapTotal },
    system: { cpu: systemCpu(), cores: os.cpus().length, memTotal: os.totalmem(), memFree: os.freemem(), platform: process.platform, model: (os.cpus()[0] || {}).model || '' },
    disk: await diskInfo(force),
  };
}

module.exports = { stats, dirSize };
