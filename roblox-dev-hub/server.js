// Serveur local de Rovex Hub : interface web + API. Lancer avec `node server.js`.
const http = require('http');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const web = require('./web');
const mcp = require('./mcp');
const desktop = require('./desktop');
const { Crawler, youtubeSearch, resolveChannel: findChannel, channelPreview, channelLatest } = require('./crawler');
const { Auth, KEY_FILE } = require('./auth');
const os = require('os');
const claude = require('./claude');
const studio = require('./studio');
const place = require('./place');
const rbxupload = require('./rbxupload');
const rbxassets = require('./rbxassets');
const perf = require('./perf');
const errlog = require('./errlog');
errlog.guard();
const textures = require('./vfx-textures');
const level = require('./level');
const quality = require('./quality');
const skills = require('./skills');
const cloud = require('./cloud');
const gen = require('./gen');
const thumbgen = require('./thumbgen');
const agents = require('./agents');
const team = require('./team');
const blender = require('./blender');
const folders = require('./folders');
const cowork = require('./cowork');
const meshy = require('./meshy');
const lessons = require('./lessons');
const video = require('./video');
const APP_VERSION = require('./package.json').version;

const PORT = Number(process.env.PORT) || 4747;
// HOST=0.0.0.0 rend le site accessible aux autres appareils (mode partagé).
const HOST = process.env.HOST || '127.0.0.1';
const CLOUD_DEFAULT = 'https://raw.githubusercontent.com/djylaneee-ship-it/Portfolio/refs/heads/claude/quirky-wright-c5ff4e/roblox-dev-hub/cloud/library.json';
const PUBLIC = path.join(__dirname, 'public');
const DB_FILE = path.join(db.DATA_DIR, 'library.json');
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.webp': 'image/webp', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8',
  '.lua': 'text/plain; charset=utf-8', '.luau': 'text/plain; charset=utf-8', '.rbxm': 'application/octet-stream',
  '.rbxl': 'application/octet-stream', '.fbx': 'application/octet-stream', '.obj': 'text/plain', '.blend': 'application/octet-stream',
};

let state = db.load();
state.settings = state.settings || { youtubeApiKey: '' };

const auth = new Auth({ getState: () => state, persist: () => persist() });

// Nettoyage unique des bases créées avant le filtre qualité.
if (!state.settings.cleanedV1) {
  const r = quality.purge(state);
  state.settings.cleanedV1 = true;
  db.save(state);
  if (r.resources || r.channels) console.log(`  Quality filter: removed ${r.resources} off-topic items and ${r.channels} gameplay channels.`);
}
// Le chat Claude intégré (2.13.0) a été retiré : on efface la clé Claude qu'il avait pu garder sur ce PC.
try { fs.unlinkSync(path.join(db.DATA_DIR, 'claude-key.bin')); } catch {}
// En mode HTTP, le serveur MCP travaille sur la même base en mémoire que l'app.
mcp.useStore({ load: () => state, save: () => persist() });

const crawler = new Crawler({
  getState: () => state,
  persist: () => persist(),
  upsert: (d) => db.upsert(state, d, { fresh: true }),
  newId: db.newId,
});

// Tri de la bibliothèque : « recent » (plus récent d'abord) ou « az » (titre), mis en cache par liste.
const sortMemo = new WeakMap();
const TITLE_ORDER = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true }); // 20x plus rapide que localeCompare
function sortResources(list, order) {
  if (order !== 'recent' && order !== 'az') return list;
  const memo = sortMemo.get(list) || {};
  if (!memo[order]) {
    memo[order] = order === 'az'
      ? [...list].map((r) => [String(r.title || '').replace(/^[^\p{L}\p{N}]+/u, ''), r]).sort((a, b) => TITLE_ORDER.compare(a[0], b[0])).map((x) => x[1])
      : [...list].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    sortMemo.set(list, memo);
  }
  return memo[order];
}

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}

function readBody(req, limit = 2 * 1024 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('File too large'), { key: 'tooBig' })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function json(req) {
  const b = await readBody(req, 5 * 1024 * 1024);
  return b.length ? JSON.parse(b.toString('utf8')) : {};
}

// Sert un fichier avec prise en charge des « Range » pour lire les vidéos locales.
function serveFile(req, res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, { error: 'Not found', key: 'notFound' });
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    const range = req.headers.range && req.headers.range.match(/bytes=(\d*)-(\d*)/);
    // Fichier supprimé ou illisible pendant l'envoi : on coupe la réponse (avant, ça arrêtait le serveur).
    const stream = (opts) => fs.createReadStream(file, opts).on('error', () => res.destroy()).pipe(res);
    if (range && (range[1] || range[2])) {
      // « bytes=-500 » = les 500 derniers octets ; une fin trop loin est ramenée à la taille du fichier.
      let start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (!(start <= end) || start >= st.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
        return res.end();
      }
      res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
      stream({ start, end });
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size, 'Accept-Ranges': 'bytes' });
      stream();
    }
  });
}

function safeJoin(base, rel) {
  const p = path.normalize(path.join(base, decodeURIComponent(rel)));
  return p.startsWith(base) ? p : null;
}

let mtime = 0;
function persist() { db.save(state); mtime = fs.statSync(DB_FILE).mtimeMs; }

// Claude (via mcp.js) peut écrire dans la base pendant que l'app tourne : on relit le fichier s'il a changé.
function refresh() {
  if (crawler.status.running) return; // pendant une exploration, la version en mémoire fait foi
  try {
    const m = fs.statSync(DB_FILE).mtimeMs;
    if (m !== mtime) { const settings = state.settings; state = db.load(); state.settings = state.settings || settings; mtime = m; }
  } catch {}
}

let statsCache = { state: null, key: '', out: null };
const routes = [
  ['GET', /^\/api\/meta$/, () => ({ categories: db.CATEGORIES, types: db.TYPES })],
  ['GET', /^\/api\/info$/, () => ({ mcpPath: path.join(__dirname, 'mcp.js'), node: process.execPath, port: PORT })],
  ['GET', /^\/api\/stats$/, () => {
    const key = `${db.revKey(state)}:${(state.examples || []).length}`;
    if (statsCache.state === state && statsCache.key === key) return statsCache.out;
    let opensource = 0;
    const learnByCategory = {}; // compteurs de la bibliothèque d'apprentissage (sans l'open source, qui a sa page)
    for (const r of state.resources) {
      if (r.type === 'opensource' || r.type === 'asset') opensource++;
      else learnByCategory[r.category] = (learnByCategory[r.category] || 0) + 1;
    }
    const out = { ...db.stats(state), opensource, learnByCategory, examples: (state.examples || []).filter((e) => e.status === 'validated').length };
    statsCache = { state, key, out };
    return out;
  }],
  ['GET', /^\/api\/resources$/, (req, m, url) => {
    const p = url.searchParams;
    const list = (k) => (p.get(k) || '').split(',').filter(Boolean);
    const all = db.search(state, {
      q: p.get('q') || '', category: p.get('category') || '', type: p.get('type') || '',
      types: list('types'), exclude: list('exclude'), tag: p.get('tag') || '', sort: p.get('sort') || '',
      level: p.get('level') || '', favorite: p.get('favorite') === '1',
    });
    const offset = Number(p.get('offset')) || 0;
    const limit = Math.min(Number(p.get('limit')) || 60, 500);
    const sorted = sortResources(all, p.get('order') || '');
    return { total: all.length, items: sorted.slice(offset, offset + limit) };
  }],
  ['POST', /^\/api\/resources$/, async (req) => {
    const r = db.upsert(state, { ...(await json(req)), source: 'manuel' });
    persist();
    return r.resource;
  }],
  ['PUT', /^\/api\/resources\/(\w+)$/, async (req, m) => {
    const r = state.resources.find((x) => x.id === m[1]);
    if (!r) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    Object.assign(r, db.normalize({ ...r, ...(await json(req)), id: r.id, createdAt: r.createdAt }));
    if (r.source === 'cloud') db.markCloudDirty();
    persist();
    return r;
  }],
  ['DELETE', /^\/api\/resources\/(\w+)$/, (req, m) => {
    const i = state.resources.findIndex((x) => x.id === m[1]);
    if (i < 0) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    const [r] = state.resources.splice(i, 1);
    if (r.source === 'cloud') db.markCloudDirty();
    if (r.file) fs.rm(path.join(db.MEDIA_DIR, r.file), () => {});
    persist();
    return { ok: true };
  }],
  ['POST', /^\/api\/import$/, async (req) => {
    const body = await json(req);
    const info = await web.importUrl(body.url);
    const r = db.upsert(state, { ...info, ...Object.fromEntries(Object.entries(body).filter(([k, v]) => k !== 'url' && v)) });
    persist();
    return r.resource;
  }],
  ['POST', /^\/api\/preview$/, async (req) => web.importUrl((await json(req)).url)],
  ['POST', /^\/api\/upload$/, async (req, m, url) => {
    const p = url.searchParams;
    const original = path.basename(p.get('name') || 'fichier');
    const ext = path.extname(original).toLowerCase();
    const file = `${Date.now()}-${original.replace(/[^\w.-]+/g, '_')}`;
    fs.writeFileSync(path.join(db.MEDIA_DIR, file), await readBody(req));
    const isImg = /\.(png|jpe?g|gif|webp|svg)$/.test(ext);
    const isVid = /\.(mp4|webm|mov)$/.test(ext);
    const r = db.upsert(state, {
      title: p.get('title') || original.replace(/\.[^.]+$/, ''),
      type: isImg ? 'image' : isVid ? 'video' : 'fichier',
      category: p.get('category') || (isImg ? 'gfx' : web.guessCategory(original)),
      tags: p.get('tags') || '',
      file, thumbnail: isImg ? `/media/${file}` : '', source: 'local',
    });
    persist();
    return r.resource;
  }],
  // Atelier d'apprentissage : leçons (vidéos / images → recettes pas à pas que Claude réutilise).
  ['GET', /^\/api\/lessons$/, (req, m, url) => ({ items: lessons.list({ category: url.searchParams.get('category') || '', status: url.searchParams.get('status') || '' }) })],
  ['POST', /^\/api\/lessons$/, async (req) => lessons.create(await json(req))],
  ['GET', /^\/api\/lessons\/([\w-]+)$/, (req, m) => lessons.find(m[1])],
  ['PUT', /^\/api\/lessons\/([\w-]+)$/, async (req, m, url, session) => {
    if (lessons.find(m[1]).fromShare && session.role !== 'admin') throw Object.assign(new Error('Shared lessons cannot be edited'), { key: 'lessonShared', code: 403 });
    return lessons.update(m[1], await json(req));
  }],
  ['DELETE', /^\/api\/lessons\/([\w-]+)$/, (req, m) => lessons.remove(m[1])],
  ['POST', /^\/api\/lessons\/([\w-]+)\/frames$/, async (req, m) => lessons.addFrames(m[1], await json(req))],
  ['POST', /^\/api\/lessons\/([\w-]+)\/analyze$/, (req, m) => {
    const l = lessons.find(m[1]);
    return agents.send({ text: `Study the Rovex lesson "${l.title}" (id ${l.id}, ${l.category}${l.software ? ', ' + l.software : ''}): call lesson_frames to look at all its key frames in order, then write the step-by-step recipe and save it with lesson_save. Reply to me in my language when it is saved.` });
  }],
  // Partage d'une leçon validée avec tous les membres (admins seulement : route absente de MEMBER_ACTIONS).
  ['POST', /^\/api\/lessons\/([\w-]+)\/share$/, async (req, m, url, session) => {
    const b = await json(req);
    if (!session.cred || !auth.online) throw Object.assign(new Error('Needs the online server'), { key: 'cwOffline' });
    const out = b.remove ? await cloud.shareLesson(session.cred, m[1], true) : await cloud.shareLesson(session.cred, lessons.shareData(m[1], b.thumbs, b.picks));
    lessons.markShared(m[1], !b.remove);
    return out;
  }],
  // Meshy AI : la clé de l'utilisateur (gardée sur ce PC), ses crédits et ses derniers modèles.
  ['GET', /^\/api\/meshy$/, () => meshy.status()],
  ['PUT', /^\/api\/meshy$/, async (req) => meshy.setKey((await json(req)).key)],
  // Co-work : projets partagés (base en ligne, avec l'ID d'accès de la session).
  ['GET', /^\/api\/cowork$/, (req, m, url, session) => cowork.projects(session)],
  ['POST', /^\/api\/cowork$/, async (req, m, url, session) => cowork.create(session, await json(req))],
  ['PUT', /^\/api\/cowork\/profile$/, async (req, m, url, session) => cowork.profile(session, (await json(req)).name)],
  ['GET', /^\/api\/cowork\/([\w-]+)\/sync$/, (req, m, url, session) => cowork.sync(session, m[1], url.searchParams.get('since'))],
  ['PUT', /^\/api\/cowork\/([\w-]+)\/nodes$/, async (req, m, url, session) => cowork.put(session, m[1], (await json(req)).nodes)],
  ['POST', /^\/api\/cowork\/([\w-]+)\/files$/, async (req, m, url, session) => cowork.filePut(session, m[1], (await json(req)).data)],
  ['POST', /^\/api\/cowork\/([\w-]+)\/members$/, async (req, m, url, session) => cowork.invite(session, m[1], (await json(req)).publicId)],
  ['DELETE', /^\/api\/cowork\/([\w-]+)\/members\/([\w-]+)$/, (req, m, url, session) => cowork.kick(session, m[1], m[2])],
  ['PUT', /^\/api\/cowork\/([\w-]+)$/, async (req, m, url, session) => cowork.update(session, m[1], await json(req))],
  ['DELETE', /^\/api\/cowork\/([\w-]+)$/, (req, m, url, session) => cowork.remove(session, m[1])],
  // Dossiers de l'utilisateur (ressources, textures VFX et fichiers importés), pour les « !reference: » des prompts.
  ['GET', /^\/api\/folders$/, () => ({ folders: folders.list() })],
  ['POST', /^\/api\/folders$/, async (req) => folders.create(await json(req))],
  ['PUT', /^\/api\/folders\/([\w-]+)$/, async (req, m) => folders.update(m[1], await json(req))],
  ['DELETE', /^\/api\/folders\/([\w-]+)$/, (req, m) => folders.remove(m[1])],
  ['GET', /^\/api\/folders\/([\w-]+)\/items$/, (req, m) => ({ items: folders.items(m[1]) })],
  ['POST', /^\/api\/folders\/([\w-]+)\/items$/, async (req, m) => folders.addRef(m[1], await json(req), state)],
  ['POST', /^\/api\/folders\/([\w-]+)\/upload$/, async (req, m, url) => folders.addFile(m[1], url.searchParams.get('name'), await readBody(req, 500 * 1024 * 1024))],
  ['PUT', /^\/api\/folder-items\/([\w-]+)\/previews$/, async (req, m) => folders.setPreviews(m[1], await json(req))],
  ['PUT', /^\/api\/folder-items\/([\w-]+)$/, async (req, m) => folders.updateItem(m[1], await json(req))],
  ['DELETE', /^\/api\/folder-items\/([\w-]+)$/, (req, m) => folders.removeItem(m[1])],
  ['GET', /^\/api\/channels$/, (req, m, url) => {
    const p = url.searchParams;
    const q = (p.get('q') || '').toLowerCase();
    const category = p.get('category') || '';
    const list = channelList();
    const all = list.filter((c) => (!q || `${c.name} ${c.handle}`.toLowerCase().includes(q)) && (!category || c.category === category));
    const offset = Number(p.get('offset')) || 0;
    return { total: all.length, followed: list.length, items: all.slice(offset, offset + (Number(p.get('limit')) || 120)) };
  }],
  // Aperçu d'une chaîne avant de la suivre (nom, @pseudo, lien de chaîne ou de vidéo).
  ['GET', /^\/api\/channels\/preview$/, async (req, m, url) => {
    const info = await channelPreview(url.searchParams.get('q') || '');
    const linked = state.channels.find((c) => c.channelId === info.channelId);
    return { ...info, linked: linked ? linked.id : '' };
  }],
  // Dernières vidéos d'une chaîne suivie, prises dans la bibliothèque (sans réseau).
  ['GET', /^\/api\/channels\/(\w+)\/videos$/, (req, m) => {
    const ch = state.channels.find((c) => c.id === m[1]);
    if (!ch) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    const names = new Set([ch.name, ch.handle].filter(Boolean).map((x) => String(x).toLowerCase()));
    const items = state.resources.filter((r) => r.type === 'video' && (names.has(String(r.author || '').toLowerCase()) || (r.tags || []).some((tg) => names.has(String(tg).toLowerCase()))));
    items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
    return { total: items.length, items: items.slice(0, 6) };
  }],
  // Actualise une seule chaîne : ses dernières vidéos (flux RSS) vont dans la bibliothèque.
  ['POST', /^\/api\/channels\/(\w+)\/refresh$/, async (req, m) => {
    const ch = state.channels.find((c) => c.id === m[1]);
    if (!ch) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    if (!ch.channelId) {
      const info = await findChannel(ch.handle);
      Object.assign(ch, { channelId: info.channelId, name: ch.name || info.name, avatar: ch.avatar || info.avatar });
    }
    const feed = await channelLatest(ch.channelId, 12000);
    let added = 0;
    for (const v of feed) {
      if (!v.title || !v.url || state.resources.some((r) => r.url === v.url)) continue;
      const r = { title: v.title, url: v.url, thumbnail: v.thumbnail, author: v.author || ch.name, description: [v.description, v.published].filter(Boolean).join(' · '), type: 'video', category: ch.category || web.guessCategory(v.title), tags: [ch.name || ch.handle, 'youtube'], source: 'exploration' };
      if (!quality.check(r).ok) continue;
      db.upsert(state, r, { fresh: true });
      added++;
    }
    ch.lastFetch = new Date().toISOString();
    persist();
    return { ok: true, added, found: feed.length, channel: ch };
  }],
  ['POST', /^\/api\/channels$/, async (req) => {
    const body = await json(req);
    const handle = String(body.handle || '').trim();
    if (!handle) throw Object.assign(new Error('Enter a @handle or channel URL'), { key: 'channelMissing' });
    const info = await findChannel(handle);
    if (state.channels.some((c) => c.channelId === info.channelId)) throw Object.assign(new Error('Channel already linked'), { key: 'channelExists' });
    const ch = { id: db.newId(), handle: info.handle || handle, name: info.name, avatar: info.avatar, channelId: info.channelId, category: body.category || '', subscribers: info.subscribers || '', lastFetch: null };
    state.channels.push(ch);
    db.upsert(state, { title: info.name, url: info.url, type: 'chaine', author: info.name, thumbnail: info.avatar, category: body.category || 'scripting', source: 'veille' });
    persist();
    return ch;
  }],
  ['DELETE', /^\/api\/channels\/(\w+)$/, (req, m) => {
    state.channels = state.channels.filter((c) => c.id !== m[1]);
    persist();
    return { ok: true };
  }],
  ['POST', /^\/api\/channels\/sync$/, () => crawler.start({ mode: 'sync' })],
  ['GET', /^\/api\/crawl$/, () => crawler.status],
  ['POST', /^\/api\/crawl$/, async (req) => crawler.start({ ...(await json(req)), apiKey: state.settings.youtubeApiKey, githubToken: state.settings.githubToken })],
  ['POST', /^\/api\/crawl\/stop$/, () => { crawler.stop(); return crawler.status; }],
  ['GET', /^\/api\/youtube$/, (req, m, url) => youtubeSearch(url.searchParams.get('q') || 'roblox studio', 2, state.settings.youtubeApiKey)],
  ['GET', /^\/api\/settings$/, () => ({ youtubeApiKey: state.settings.youtubeApiKey ? '••••' + state.settings.youtubeApiKey.slice(-4) : '', hasKey: Boolean(state.settings.youtubeApiKey), hasGithub: Boolean(state.settings.githubToken), autoSyncHours: state.settings.autoSyncHours || 0, lastAutoSync: state.settings.lastAutoSync || null, cloudUrl: state.settings.cloudUrl ?? CLOUD_DEFAULT, lastCloudSync: state.settings.lastCloudSync || null, lastCloudAdded: state.settings.lastCloudAdded ?? null, cloudUpdatedAt: state.settings.cloudUpdatedAt || null, lastLibSync: state.settings.lastLibSync || null, lastLibAdded: state.settings.lastLibAdded ?? null })],
  ['PUT', /^\/api\/settings$/, async (req) => {
    const b = await json(req);
    if (typeof b.youtubeApiKey === 'string') state.settings.youtubeApiKey = b.youtubeApiKey.trim();
    if (typeof b.githubToken === 'string') state.settings.githubToken = b.githubToken.trim();
    if (typeof b.cloudUrl === 'string') state.settings.cloudUrl = b.cloudUrl.trim();
    if (['en', 'fr', 'es', 'pt'].includes(b.lang)) state.settings.lang = b.lang;
    if (b.autoSyncHours !== undefined) state.settings.autoSyncHours = Math.max(0, Number(b.autoSyncHours) || 0);
    persist();
    return { ok: true };
  }],
  // Studio IA : images et sons générés avec les clés API de l'utilisateur (ouvert aux membres).
  ['GET', /^\/api\/gen$/, async () => {
    await gen.refreshShared();
    return { ...gen.status(state), quota: await gen.quota(state), kinds: Object.keys(gen.IMAGE_KINDS), items: gen.items(state) };
  }],
  // Limite d'images par jour et par ID (admins).
  ['PUT', /^\/api\/gen\/limits$/, async (req, m, url, session) => {
    if (session.role !== 'admin') throw Object.assign(new Error('Admin only'), { code: 403, key: 'adminOnly' });
    const b = await json(req);
    const n = (v) => (v === undefined || v === '' ? null : Number(v));
    cloud.must(await cloud.rpc('rovex_gen_set_limits', { p_key: session.cred, p_images: n(b.images), p_sounds: null, p_texts: n(b.texts) }));
    return { ok: true };
  }],
  // Prompt Booster : l'IA (Groq) réécrit une demande en prompt détaillé pour Claude + Rovex.
  ['GET', /^\/api\/gen\/boost$/, async () => {
    await gen.refreshShared();
    const q = await gen.quota(state);
    return { ...gen.status(state).text, quota: q && q.text, history: state.boosts || [] };
  }],
  ['POST', /^\/api\/gen\/enhance$/, async (req) => {
    const out = await gen.enhancePrompt(state, await json(req));
    persist();
    return out;
  }],
  ['POST', /^\/api\/gen\/image$/, async (req) => {
    const out = await gen.generateImage(state, await json(req));
    delete out.images;
    persist();
    return out;
  }],
  // Studio d'images : miniatures Roblox à fort CTR (thumbgen.js : clés gratuites de l'utilisateur gardées sur ce PC).
  ['GET', /^\/api\/gen\/thumb$/, async () => {
    await gen.refreshShared();
    return { ...thumbgen.status(state), genres: Object.keys(thumbgen.GENRES), palettes: thumbgen.PALETTES };
  }],
  ['PUT', /^\/api\/gen\/thumb\/keys$/, async (req) => thumbgen.setKeys({ ...(await json(req)), state })],
  ['POST', /^\/api\/gen\/thumb$/, async (req) => {
    const out = await thumbgen.generate(state, await json(req));
    persist();
    return out;
  }],
  ['POST', /^\/api\/gen\/thumb\/save$/, async (req) => {
    const out = thumbgen.saveFinal(state, await json(req));
    persist();
    return out;
  }],
  // Prompt Booster des images : une idée en vrac → un prompt d'image précis (quota de textes).
  ['POST', /^\/api\/gen\/enhance-image$/, async (req) => gen.enhanceImagePrompt(state, await json(req))],
  // Envoi d'une création sur Roblox (Roblox Studio connecté, ou clé Open Cloud de la page Roblox Studio).
  ['POST', /^\/api\/gen\/roblox$/, async (req) => {
    const b = await json(req);
    const r = state.resources.find((x) => x.id === String(b.id || '') && x.source === 'ai');
    if (!r) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    const out = await rbxupload.upload(state, { image: r.id, name: r.title });
    persist();
    return out;
  }],
  ['DELETE', /^\/api\/gen\/(\w+)$/, (req, m) => {
    const r = state.resources.find((x) => x.id === m[1] && x.source === 'ai');
    if (!r) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    try { if (r.file) fs.rmSync(path.join(db.MEDIA_DIR, r.file), { force: true }); } catch {}
    state.resources = state.resources.filter((x) => x !== r);
    persist();
    return { ok: true };
  }],
  // Version de l'app et mises à jour (app de bureau).
  // Conso de Rovex sur ce PC (page Journal des mises à jour).
  ['GET', /^\/api\/perf$/, (req, m, url) => perf.stats({ force: url.searchParams.get('force') === '1' })],
  ['POST', /^\/api\/perf\/show$/, async (req) => {
    agentLocal(req);
    const b = await json(req);
    const base = path.dirname(db.DATA_DIR);
    const file = path.resolve(base, String(b.path || ''));
    // seulement les dossiers de données de Rovex
    if (file !== base && !file.startsWith(base + path.sep)) throw Object.assign(new Error('Not allowed'), { code: 403 });
    let shown = false;
    try { shown = Boolean(await desktop.call('showItem', { file })); } catch {}
    return { shown, path: file };
  }],
  // Journal des erreurs (serveur + pages) : lu dans la page Journal des mises à jour.
  ['GET', /^\/api\/errors$/, () => ({ errors: errlog.all() })],
  ['POST', /^\/api\/errors$/, async (req) => {
    const b = await json(req);
    errlog.add('page', { message: String(b.message || ''), stack: String(b.stack || '') }, { page: String(b.page || '').slice(0, 60) });
    return { ok: true };
  }],
  ['DELETE', /^\/api\/errors$/, (req) => { agentLocal(req); return errlog.clear(); }],
  ['GET', /^\/api\/version$/, () => ({ version: APP_VERSION, desktop: Boolean(process.versions.electron), online: auth.online, update: global.rovexUpdate || null })],
  ['POST', /^\/api\/update\/check$/, async () => ({ ok: Boolean(await desktop.call('checkUpdates').catch(() => false)) })],
  ['POST', /^\/api\/update\/install$/, async () => { await desktop.call('installUpdate').catch(() => {}); return { ok: true }; }],
  ['GET', /^\/api\/export$/, () => ({ ...state, auth: undefined })],
  ['POST', /^\/api\/cloud\/sync$/, async () => {
    const lib = await librarySync().catch(() => ({ added: 0 }));
    const old = await cloudSync().catch(() => ({ added: 0, channels: 0 }));
    return { ...old, added: (lib.added || 0) + (old.added || 0) };
  }],
  // Skills : un par catégorie.
  ['GET', /^\/api\/skills$/, () => ({
    codeInstalled: skills.codeInstalled(), codeDir: skills.CODE_SKILLS,
    core: skills.getSkill(state, skills.CORE_ID),
    skills: (() => { const tot = skills.totalsAll(state); return skills.SKILL_CATS.map((c) => ({ ...skills.getSkill(state, c), totals: tot[c] })); })(),
  })],
  ['GET', /^\/api\/skills\/(\w+)$/, (req, m) => {
    if (m[1] === skills.CORE_ID) return { ...skills.getSkill(state, m[1]), defaultInstructions: skills.DEFAULTS[m[1]], defaultArt: '' };
    if (!skills.SKILL_CATS.includes(m[1])) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    return { ...skills.getSkill(state, m[1]), defaultInstructions: skills.DEFAULTS[m[1]], defaultArt: skills.ART[m[1]] || '', context: skills.context(state, m[1]), skillMd: skills.skillMd(state, m[1]) };
  }],
  ['PUT', /^\/api\/skills\/(\w+)$/, async (req, m, url, session) => {
    if (!skills.SKILL_CATS.includes(m[1]) && m[1] !== skills.CORE_ID) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    const b = await json(req);
    state.skills = state.skills || {};
    const cur = state.skills[m[1]] || {};
    // Consignes écrites pour une ancienne version des skills : remplacées par les nouveaux textes.
    if ((cur.v || 1) < skills.versionOf(m[1])) delete cur.instructions;
    cur.v = skills.versionOf(m[1]);
    if (b.reset) delete cur.instructions;
    if (typeof b.instructions === 'string') cur.instructions = b.instructions.trim() === skills.DEFAULTS[m[1]].trim() ? undefined : b.instructions;
    if (typeof b.enabled === 'boolean') cur.enabled = b.enabled;
    if (typeof b.art === 'string') cur.art = b.art.trim() === (skills.ART[m[1]] || '').trim() ? undefined : b.art;
    cur.updatedAt = new Date().toISOString();
    state.skills[m[1]] = cur;
    persist();
    syncCodeSkills();
    sharedPush(session);
    return skills.getSkill(state, m[1]);
  }],
  ['POST', /^\/api\/skills\/install-code$/, () => skills.installForClaudeCode(state)],
  ['POST', /^\/api\/clean$/, () => { const r = quality.purge(state); db.markCloudDirty(); persist(); return r; }],
  // Exemples d'apprentissage : les membres voient les exemples validés, l'admin voit tout.
  ['GET', /^\/api\/examples$/, (req, m, url, session) => (state.examples || []).filter((e) => session.role === 'admin' || e.status === 'validated')],
  ['POST', /^\/api\/examples$/, async (req, m, url, session) => {
    const e = db.normalizeExample(await json(req));
    state.examples = state.examples || [];
    state.examples.unshift(e);
    persist();
    syncCodeSkills();
    sharedPush(session);
    return e;
  }],
  ['PUT', /^\/api\/examples\/(\w+)$/, async (req, m, url, session) => {
    const i = (state.examples || []).findIndex((x) => x.id === m[1]);
    if (i < 0) throw Object.assign(new Error('Not found'), { code: 404, key: 'notFound' });
    state.examples[i] = db.normalizeExample({ ...state.examples[i], ...(await json(req)), id: m[1], createdAt: state.examples[i].createdAt });
    persist();
    syncCodeSkills();
    sharedPush(session);
    return state.examples[i];
  }],
  ['DELETE', /^\/api\/examples\/(\w+)$/, (req, m, url, session) => {
    state.examples = (state.examples || []).filter((x) => x.id !== m[1]);
    tombstone('examples', m[1]);
    persist();
    syncCodeSkills();
    sharedPush(session);
    return { ok: true };
  }],
  // Modèles de prompts perso (les modèles de base sont dans public/prompts.js).
  ['GET', /^\/api\/prompts$/, () => state.prompts || []],
  ['POST', /^\/api\/prompts$/, async (req, m, url, session) => {
    const b = await json(req);
    const title = String(b.title || '').trim().slice(0, 120);
    const text = String(b.text || '').trim().slice(0, 8000);
    if (!title || !text) throw Object.assign(new Error('Title and text required'), { code: 400, key: 'required' });
    const cat = db.CATEGORIES.some((c) => c.id === b.cat) ? b.cat : '';
    const p = { id: db.newId(), title, text, cat, kind: 'custom', createdAt: new Date().toISOString() };
    state.prompts = [p, ...(state.prompts || [])];
    persist();
    sharedPush(session);
    return p;
  }],
  ['DELETE', /^\/api\/prompts\/(\w+)$/, (req, m, url, session) => {
    state.prompts = (state.prompts || []).filter((x) => x.id !== m[1]);
    tombstone('prompts', m[1]);
    persist();
    sharedPush(session);
    return { ok: true };
  }],
  // Connexion Claude : état, outils activés, consignes, journal et test.
  ['GET', /^\/api\/mcp$/, (req, m, url, session) => {
    const log = mcp.activity().log || [];
    const last = log[0] ? Date.parse(log[0].t) : 0;
    const clients = mcp.clients();
    // État honnête : « active » = un client parle à Rovex maintenant ; « recent » = vu ou appel dans les 24 h ;
    // « linked » = Rovex est dans la config d'un Claude mais n'a jamais été lancé ; « none » = rien.
    const alive = clients.filter((c) => c.alive).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen));
    const lastSeen = clients.map((c) => c.lastSeen).sort().pop() || null;
    const recent = [lastSeen, log[0] && log[0].t].filter(Boolean).some((ts) => Date.now() - Date.parse(ts) < 24 * 3600e3);
    let linked = false;
    try { linked = claude.desktopStatus().linked || (fs.existsSync(claude.CODE_FILE) && /rovex-hub/.test(fs.readFileSync(claude.CODE_FILE, 'utf8'))); } catch {}
    const label = (n) => (/claude-ai|claude desktop|^claude$/i.test(n) ? 'Claude Desktop' : /claude-code|claude code/i.test(n) ? 'Claude Code' : /codex/i.test(n) ? 'Codex' : n);
    const base = {
      connected: alive.length > 0, state: alive.length ? 'active' : recent ? 'recent' : linked ? 'linked' : 'none',
      client: alive[0] ? label(alive[0].name) : null, lastSeen, clients, lastCall: log[0] ? log[0].t : null, log: log.slice(0, 30),
      url: `http://localhost:${PORT}/mcp`, mcpPath: path.join(__dirname, 'mcp.js'), desktopEntry: claude.entry(),
    };
    if (session.role !== 'admin') return base;
    const off = state.settings.mcpTools || {};
    return {
      ...base,
      tools: mcp.TOOLS.map((x) => ({ name: x.name, description: x.description, enabled: off[x.name] !== false })),
      instructions: state.settings.mcpInstructions || mcp.DEFAULT_INSTRUCTIONS,
      defaultInstructions: mcp.DEFAULT_INSTRUCTIONS,
    };
  }],
  ['PUT', /^\/api\/mcp$/, async (req) => {
    const b = await json(req);
    if (b.tools && typeof b.tools === 'object') state.settings.mcpTools = { ...(state.settings.mcpTools || {}), ...b.tools };
    if (typeof b.instructions === 'string') state.settings.mcpInstructions = b.instructions.trim() === mcp.DEFAULT_INSTRUCTIONS.trim() ? '' : b.instructions;
    persist();
    return { ok: true };
  }],
  // Niveau de Claude (visible par tous les connectés).
  ['GET', /^\/api\/level$/, () => {
    const lv = level.compute({ ...state, mcpStats: mcp.activity().stats });
    if (level.snapshot(state, lv)) persist();
    return { ...lv, history: state.levelHistory || [] };
  }],
  // Claude Desktop / Claude Code : détection et branchement.
  ['GET', /^\/api\/claude$/, async () => {
    const cl = mcp.clients();
    const pick = (re) => cl.filter((c) => re.test(c.name)).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))[0] || null;
    return {
      desktop: { ...claude.desktopStatus(), client: pick(/claude-ai|claude desktop|^claude$/i) },
      code: { ...(await claude.codeStatus()), client: pick(/claude-code|claude code/i) },
      codex: { ...(await claude.codexStatus()), client: pick(/codex/i) },
      auto: state.settings.autoConnectClaude !== false,
    };
  }],
  // Diagnostic guidé : chaque maillon entre Claude et Rovex, et quoi faire quand il manque (fix = action POST /api/claude/<fix>).
  ['GET', /^\/api\/claude\/diagnose$/, async () => {
    const cl = mcp.clients();
    const pick = (re) => cl.filter((c) => re.test(c.name)).sort((a, b) => b.lastSeen.localeCompare(a.lastSeen))[0] || null;
    const d = claude.desktopStatus();
    const c = await claude.codeStatus();
    const dc = pick(/claude-ai|claude desktop|^claude$/i);
    const cc = pick(/claude-code|claude code/i);
    let bridge = null;
    try { bridge = JSON.parse(fs.readFileSync(path.join(db.DATA_DIR, 'agent.json'), 'utf8')); } catch {}
    const log = mcp.activity().log || [];
    const last = log[0] ? log[0].t : null;
    const linkState = (x) => (x.linked && !x.outdated ? true : x.linked ? 'warn' : false);
    const checks = [
      { id: 'server', ok: true, detail: `http://localhost:${PORT}/mcp` },
      { id: 'desktopInstalled', ok: d.installed, detail: (d.configs.find((x) => x.exists) || d.configs.find((x) => x.dir) || {}).file || '' },
      { id: 'desktopLinked', ok: linkState(d), optional: !d.installed, fix: d.installed && (!d.linked || d.outdated) ? 'desktop' : null },
      { id: 'desktopActive', ok: Boolean(dc && dc.alive), optional: !d.linked, when: dc ? dc.lastSeen : null },
      { id: 'codeInstalled', ok: c.installed, optional: true, detail: c.version || '' },
      { id: 'codeLinked', ok: linkState(c), optional: !c.installed, fix: c.installed && (!c.linked || c.outdated) ? 'code' : null },
      { id: 'codeActive', ok: Boolean(cc && cc.alive), optional: !c.linked, when: cc ? cc.lastSeen : null },
      { id: 'bridge', ok: Boolean(bridge && bridge.port), detail: bridge && bridge.port ? `port ${bridge.port}` : '' },
      { id: 'lastCall', ok: Boolean(last) && Date.now() - Date.parse(last) < 7 * 24 * 3600e3, when: last, optional: !(dc || cc) },
    ];
    const others = cl.filter((x) => x !== dc && x !== cc).map((x) => ({ name: x.name, lastSeen: x.lastSeen, alive: x.alive }));
    return { checks, others, fixable: checks.some((x) => x.fix) };
  }],
  ['POST', /^\/api\/claude\/desktop$/, () => { state.settings.autoConnectClaude = true; persist(); return claude.linkDesktop(); }],
  ['DELETE', /^\/api\/claude\/desktop$/, () => { state.settings.autoConnectClaude = false; persist(); return claude.unlinkDesktop(); }],
  // Envoie un texte à Claude : nouvelle conversation pré-remplie (Claude Desktop, Claude Code ou claude.ai).
  ['POST', /^\/api\/claude\/send$/, async (req) => {
    const b = await json(req);
    const target = ['desktop', 'code', 'web'].includes(b.target) ? b.target : 'desktop';
    const max = target === 'code' ? 5000 : 14000; // au-delà, Claude coupe le texte pré-rempli
    const text = String(b.text || '').trim();
    if (!text) throw Object.assign(new Error('Nothing to send'), { key: 'genPrompt' });
    const q = encodeURIComponent(text.slice(0, max));
    const link = target === 'code' ? `claude-cli://open?q=${q}` : target === 'web' ? `https://claude.ai/new?q=${q}` : `claude://claude.ai/new?q=${q}`;
    let opened = false;
    let plain = false;
    if (desktop.available()) {
      try { opened = Boolean(await desktop.call('openExternal', { url: link })); } catch {
        // Lien refusé (trop long pour Windows) : on ouvre Claude sans texte, le prompt est dans le presse-papiers.
        const bare = target === 'code' ? 'claude-cli://open' : target === 'web' ? 'https://claude.ai/new' : 'claude://claude.ai/new';
        try { opened = Boolean(await desktop.call('openExternal', { url: bare })); plain = opened; } catch {}
      }
    }
    return { opened, plain, link, truncated: text.length > max };
  }],
  ['POST', /^\/api\/claude\/code$/, async () => {
    state.settings.autoConnectCode = true;
    persist();
    const st = await claude.linkCode();
    try { skills.installForClaudeCode(state); } catch {}
    return st;
  }],
  ['DELETE', /^\/api\/claude\/code$/, () => { state.settings.autoConnectCode = false; persist(); return claude.unlinkCode(); }],
  ['POST', /^\/api\/claude\/codex$/, () => claude.linkCodex()],
  ['DELETE', /^\/api\/claude\/codex$/, () => claude.unlinkCodex()],
  // Pont Roblox Studio : le JSON MCP de Studio, l'état de la connexion et les outils repassés à Claude.
  ['GET', /^\/api\/robloxstudio$/, () => robloxStudioInfo()],
  ['PUT', /^\/api\/robloxstudio$/, async (req) => {
    const b = await json(req);
    const cur = studio.readSettings();
    const next = { ...cur };
    if (typeof b.config === 'string') {
      agentLocal(req); // la config lance une commande sur ce PC : seulement depuis ce PC
      studio.parseConfig(b.config); // refuse un JSON invalide avant d'enregistrer
      next.config = b.config.trim();
    }
    if (typeof b.enabled === 'boolean') next.enabled = b.enabled;
    // Envoi d'images par Open Cloud (facultatif) : clé API Roblox et créateur (utilisateur ou groupe).
    if (typeof b.openCloudKey === 'string') next.openCloudKey = b.openCloudKey.trim() || undefined;
    if (b.creatorType === 'user' || b.creatorType === 'group') next.creatorType = b.creatorType;
    if (b.creatorId !== undefined) next.creatorId = String(b.creatorId).replace(/\D/g, '') || undefined;
    if (next.enabled && !next.config) next.config = JSON.stringify(studio.DEFAULT_CONFIG, null, 2);
    next.updatedAt = new Date().toISOString();
    studio.writeSettings(next);
    studio.sync();
    await studio.bridge.waitReady(10e3);
    return robloxStudioInfo();
  }],
  ['POST', /^\/api\/robloxstudio\/restart$/, async () => {
    studio.sync();
    studio.bridge.restart();
    await studio.bridge.waitReady(10e3);
    return robloxStudioInfo();
  }],
  // Places ouvertes dans Studio, avec leur fiche (version de Studio, publication, packs Rovex) et la place pilotée.
  ['GET', /^\/api\/robloxstudio\/places$/, async (req, m, url) => robloxStudioPlaces(url.searchParams.get('force') === '1')],
  // Choix de la place que Claude pilote quand plusieurs sont ouvertes.
  ['PUT', /^\/api\/robloxstudio\/active$/, async (req) => {
    const b = await json(req);
    const cur = studio.readSettings();
    if (b.id === null || b.id === '') delete cur.activeStudio;
    else cur.activeStudio = { id: String(b.id).slice(0, 200), name: String(b.name || '').slice(0, 200) };
    studio.writeSettings(cur);
    // Serveur MCP de Studio qui sait changer de Studio actif : on le lui dit aussi.
    const setter = cur.activeStudio && place.toolOf(/^set_active_studio$/);
    if (setter) {
      const p = (setter.inputSchema && setter.inputSchema.properties) || {};
      const k = Object.keys(p).find((x) => /studio_?id|^id$/i.test(x)) || 'studio_id';
      try { await place.callTool(setter, { [k]: cur.activeStudio.id }, 10e3); } catch {}
    }
    return robloxStudioPlaces(false);
  }],
  // « Tester la connexion » : étapes lues sans rien changer dans la place (pont, outils, places, fiche de la place).
  ['POST', /^\/api\/robloxstudio\/test$/, async () => robloxStudioTest()],
  // Personnalisation de l'app (gardée sur ce PC) : thème, fond d'écran, police, CSS libre.
  ['GET', /^\/api\/custom$/, () => ({ custom: state.settings.custom || null, devMode: Boolean(state.settings.devMode) })],
  ['PUT', /^\/api\/custom$/, async (req) => {
    const b = await json(req);
    if (b.custom && typeof b.custom === 'object') {
      const c = JSON.parse(JSON.stringify(b.custom));
      c.css = String(c.css || '').slice(0, 100000);
      // L'ancien fond importé est supprimé quand on en choisit un autre.
      const old = state.settings.custom && state.settings.custom.bg && state.settings.custom.bg.src;
      if (old && old.startsWith('/media/bg-') && (!c.bg || c.bg.src !== old)) { try { fs.rmSync(path.join(db.MEDIA_DIR, path.basename(old)), { force: true }); } catch {} }
      state.settings.custom = c;
    }
    if (b.reset) state.settings.custom = null;
    persist();
    return { custom: state.settings.custom || null };
  }],
  // Fond d'écran importé (image, GIF ou vidéo), servi depuis les médias de l'app.
  ['POST', /^\/api\/custom\/background$/, async (req) => {
    // Type d'après le fichier envoyé, sinon d'après son extension (Windows ne donne pas toujours le type).
    const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/x-m4v': 'mp4' };
    const name = decodeURIComponent(String(req.headers['x-file-name'] || ''));
    const byName = (name.match(/\.(png|jpe?g|gif|webp|mp4|m4v|webm|mov)$/i) || [])[1];
    const ext = TYPES[String(req.headers['content-type'] || '').split(';')[0]] || (byName && byName.toLowerCase().replace('jpeg', 'jpg').replace('m4v', 'mp4'));
    if (!ext) throw Object.assign(new Error('Use a PNG, JPG, GIF, WEBP, MP4, MOV or WEBM file'), { key: 'bgType' });
    const max = 1024 * 1024 * 1024;
    if (Number(req.headers['content-length']) > max) throw Object.assign(new Error('File too large (1 GB max)'), { key: 'bgTooBig' });
    const file = `bg-${Date.now()}.${ext}`;
    fs.mkdirSync(db.MEDIA_DIR, { recursive: true });
    // Écrit au fil de l'eau (une vidéo peut être lourde), sans tout garder en mémoire.
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(path.join(db.MEDIA_DIR, file));
      let size = 0;
      req.on('data', (c) => { size += c.length; if (size > max) { req.destroy(); out.destroy(); reject(Object.assign(new Error('File too large (1 GB max)'), { key: 'bgTooBig' })); } });
      req.on('error', reject);
      out.on('error', reject);
      out.on('finish', resolve);
      req.pipe(out);
    }).catch((e) => { try { fs.rmSync(path.join(db.MEDIA_DIR, file), { force: true }); } catch {} throw e; });
    return { src: `/media/${file}`, type: ['mp4', 'webm', 'mov'].includes(ext) ? 'video' : 'image' };
  }],
  // Mode développeur (admins) : outils dev_* pour Claude et page Développeur.
  ['PUT', /^\/api\/devmode$/, async (req) => { state.settings.devMode = Boolean((await json(req)).on); persist(); return { devMode: state.settings.devMode }; }],
  // Textures VFX : la liste (de base + ajoutées par l'admin) et leurs miniatures Roblox.
  ['GET', /^\/api\/textures$/, () => {
    const list = textures.all(state);
    const cache = textures.readThumbs();
    return { groups: textures.groups(list), items: list.map((t) => ({ ...t, thumb: (cache[t.id] || {}).url || '' })) };
  }],
  ['POST', /^\/api\/textures\/thumbs$/, async (req) => textures.thumbs(((await json(req)).ids || []).map(String).slice(0, 400))],
  ['POST', /^\/api\/textures\/import$/, async (req, m, url, session) => {
    const b = await json(req);
    const section = String(b.section || 'Ajoutées').slice(0, 60);
    const found = textures.parse(String(b.text || ''), { source: 'custom', section });
    if (!found.length) throw Object.assign(new Error('No texture ID found'), { key: 'txNone' });
    const cur = (state.textures && state.textures.items) || [];
    const known = new Set([...textures.BUILTIN, ...cur].map((t) => t.id));
    const fresh = found.filter((t) => !known.has(t.id));
    state.textures = { items: cur.concat(fresh), updatedAt: new Date().toISOString() };
    persist();
    sharedPush(session);
    return { added: fresh.length, total: textures.all(state).length };
  }],
  // La place ouverte dans Studio : scripts (lire / modifier) et réglages du jeu (valeurs du code).
  // Packs d'assets Rovex importés dans ReplicatedStorage.RovexAssets de chaque place ouverte.
  ['GET', /^\/api\/robloxstudio\/assets$/, () => rbxassets.status()],
  // Montre les fichiers .rbxm des packs (import à la main : Insert from File… dans Studio).
  ['POST', /^\/api\/robloxstudio\/assets\/folder$/, async (req) => {
    agentLocal(req);
    const file = path.join(__dirname, 'roblox-assets', rbxassets.PACKS[0].file);
    let shown = false;
    try { shown = Boolean(await desktop.call('showItem', { file })); } catch {}
    return { shown, path: path.dirname(file) };
  }],
  ['PUT', /^\/api\/robloxstudio\/assets$/, async (req) => rbxassets.setAuto((await json(req)).auto)],
  ['POST', /^\/api\/robloxstudio\/assets$/, async (req) => {
    const b = await json(req);
    place.ensureReady();
    const list = b.studioId ? (await place.studios(true)).filter((s) => s.id === String(b.studioId)).concat([{ id: String(b.studioId) }]).slice(0, 1) : await place.studios(true);
    if (!list.length) throw Object.assign(new Error('No place open in Roblox Studio'), { key: 'rsNoPlace' });
    const out = [];
    for (const s of list) {
      try { const r = await rbxassets.run(s.id, s.name, { force: b.force !== false }); out.push({ id: s.id, ok: true, report: r.report, items: (r.summary || []).length, scriptsRemoved: r.scriptsRemoved || 0 }); }
      catch (e) { out.push({ id: s.id, ok: false, error: e.message, key: e.key || '', vars: e.vars }); }
      probeCache.delete(s.id);
    }
    return { places: out };
  }],
  ['GET', /^\/api\/place\/studios$/, async (req, m, url) => {
    const list = await place.studios(url.searchParams.get('force') === '1');
    return { ready: studio.bridge.state === 'ready', studios: list, active: (studio.bridge.activeStudio() || {}).id || '' };
  }],
  ['GET', /^\/api\/place\/scripts$/, (req, m, url) => place.scripts(url.searchParams.get('s') || '')],
  ['POST', /^\/api\/place\/read$/, async (req) => { const b = await json(req); return place.readScript(b.s || '', b.path); }],
  ['POST', /^\/api\/place\/write$/, async (req) => { const b = await json(req); return place.writeScript(b.s || '', b.path, b.source); }],
  ['GET', /^\/api\/place\/values$/, (req, m, url) => place.values(url.searchParams.get('s') || '', url.searchParams.get('force') === '1')],
  ['POST', /^\/api\/place\/value$/, async (req) => { const b = await json(req); return place.setValue(b.s || '', b); }],
  ['POST', /^\/api\/mcp\/test$/, async (req) => {
    const q = String((await json(req)).query || '').slice(0, 200);
    return mcp.call('search_resources', { query: q, limit: 8 });
  }],
  ['GET', /^\/api\/admin\/codes$/, (req, m, url, session) => auth.list(session)],
  ['POST', /^\/api\/admin\/codes$/, async (req, m, url, session) => auth.create(await json(req), session)],
  ['PUT', /^\/api\/admin\/codes\/(\w+)$/, async (req, m, url, session) => auth.update(m[1], await json(req), session)],
  ['POST', /^\/api\/admin\/codes\/(\w+)\/kick$/, (req, m, url, session) => auth.kick(m[1], session)],
  ['DELETE', /^\/api\/admin\/codes\/(\w+)$/, async (req, m, url, session) => { await auth.remove(m[1], session); return { ok: true }; }],
  ['GET', /^\/api\/admin\/info$/, (req, m, url, session) => ({
    host: HOST, port: PORT, shared: HOST !== '127.0.0.1', online: auth.online, offline: Boolean(session.offline), master: Boolean(session.master),
    addresses: Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${PORT}`),
    keyFile: KEY_FILE, download: DOWNLOAD_URL, lastShared: state.settings.lastSharedSync || null,
  })],
  ['POST', /^\/api\/admin\/reset-key$/, async (req, m, url, session) => ({ key: await auth.resetMasterKey(session) })],
];

// Routes accessibles à un ID d'accès simple (lecture seule). Tout le reste est réservé à l'admin.
// Ce que les membres peuvent faire en plus de lire : brancher Claude sur leur PC, tester la recherche,
// mettre à jour l'app, utiliser la génération IA.
// ---------- Chat Claude (Claude Desktop relié par MCP, abonnement de l'utilisateur) ----------
// Seulement depuis ce PC : en mode partagé, un autre appareil ne parle pas au Claude d'ici.
const agentLocal = (req) => {
  if (!isLoopback(req)) throw Object.assign(new Error('Only on this PC'), { key: 'chatLocalOnly', code: 403 });
};
routes.push(
  ['GET', /^\/api\/agents$/, (req) => { agentLocal(req); return agents.view(); }],
  // Équipe IA : les IA branchées par MCP se parlent et s'échangent des tâches ; l'utilisateur y est « user ».
  ['GET', /^\/api\/team$/, (req) => { agentLocal(req); return { ...team.view(), mcpUrl: `http://127.0.0.1:${PORT}/mcp`, stdio: claude.entry() }; }],
  ['POST', /^\/api\/team\/prompt$/, async (req) => { agentLocal(req); const b = await json(req); return { text: mcp.teamPrompt(String(b.name || 'Agent').slice(0, 40), String(b.role || '').slice(0, 80)) }; }],
  ['POST', /^\/api\/team\/send$/, async (req) => { agentLocal(req); return team.send(await json(req), 'user'); }],
  ['POST', /^\/api\/team\/tasks$/, async (req) => { agentLocal(req); return team.createTask(await json(req), 'user'); }],
  ['PUT', /^\/api\/team\/tasks\/([\w-]+)$/, async (req, m) => { agentLocal(req); return team.updateTask({ ...(await json(req)), id: m[1] }, 'user'); }],
  ['DELETE', /^\/api\/team\/tasks\/([\w-]+)$/, (req, m) => { agentLocal(req); return team.removeTask(m[1]); }],
  ['DELETE', /^\/api\/team\/agents\/([\w-]+)$/, (req, m) => { agentLocal(req); return team.removeAgent(m[1]); }],
  ['POST', /^\/api\/team\/clear$/, (req) => { agentLocal(req); return team.clear(); }],
  ['GET', /^\/api\/agents\/prompt$/, (req) => { agentLocal(req); return { text: mcp.CHAT_PROMPT }; }],
  // Avec les images de référence (et les images clés des vidéos), le message peut peser plusieurs Mo.
  ['POST', /^\/api\/agents\/send$/, async (req) => { agentLocal(req); return agents.send(JSON.parse((await readBody(req, 40 * 1024 * 1024)).toString('utf8') || '{}')); }],
  // Blender (add-on Claude Blender MCP sur ce PC).
  ['GET', /^\/api\/blender$/, async (req, m, url) => { agentLocal(req); return blender.status({ scan: url.searchParams.get('scan') === '1' }); }],
  ['PUT', /^\/api\/blender$/, async (req) => { agentLocal(req); blender.writeSettings(await json(req)); return blender.status(); }],
  ['POST', /^\/api\/blender\/addon$/, async (req) => {
    agentLocal(req);
    // Montre le zip de l'add-on dans l'explorateur, prêt pour « Install from Disk… » dans Blender.
    let shown = false;
    try { shown = Boolean(await desktop.call('showItem', { file: blender.ADDON_ZIP })); } catch {}
    return { shown, path: blender.ADDON_ZIP };
  }],
  ['POST', /^\/api\/agents\/clear$/, (req) => { agentLocal(req); return agents.clear(); }],
  // Éditeur vidéo (projets, médias et exports sur ce PC ; rendus faits par la fenêtre de l'app).
  ['GET', /^\/api\/video$/, (req) => { agentLocal(req); return { projects: video.list() }; }],
  ['POST', /^\/api\/video$/, async (req) => { agentLocal(req); return video.create(await json(req)); }],
  ['GET', /^\/api\/video\/keys$/, (req) => { agentLocal(req); return video.keysView(); }],
  ['PUT', /^\/api\/video\/keys$/, async (req) => { agentLocal(req); return video.setKeys(await json(req)); }],
  ['POST', /^\/api\/video\/search$/, async (req) => { agentLocal(req); return video.search(await json(req)); }],
  ['GET', /^\/api\/video\/jobs\/next$/, (req) => { agentLocal(req); return video.nextJob(); }],
  ['POST', /^\/api\/video\/jobs\/([\w-]+)\/progress$/, async (req, m) => { agentLocal(req); return video.jobProgress(m[1], (await json(req)).progress); }],
  ['POST', /^\/api\/video\/jobs\/([\w-]+)\/done$/, async (req, m) => {
    agentLocal(req);
    const b = JSON.parse((await readBody(req, 60 * 1024 * 1024)).toString('utf8') || '{}');
    return video.jobDone(m[1], b.error ? null : { frames: Array.isArray(b.frames) ? b.frames.slice(0, 24) : [], errors: b.errors || {}, ...(b.track && { track: JSON.stringify(b.track).length < 20000 ? b.track : { count: b.track.count } }) }, b.error);
  }],
  ['GET', /^\/api\/video\/([\w-]+)$/, (req, m, url) => {
    agentLocal(req);
    const p = video.load(m[1]);
    return url.searchParams.get('rev') && Number(url.searchParams.get('rev')) === p.rev ? { same: true, rev: p.rev } : p;
  }],
  ['DELETE', /^\/api\/video\/([\w-]+)$/, (req, m) => { agentLocal(req); return video.remove(m[1]); }],
  ['POST', /^\/api\/video\/([\w-]+)\/edit$/, async (req, m) => { agentLocal(req); const b = await json(req); return video.edit(m[1], b.ops, b.rev); }],
  ['POST', /^\/api\/video\/([\w-]+)\/upload$/, async (req, m, url) => { agentLocal(req); return video.importMedia(m[1], { buf: await readBody(req, 1024 * 1024 * 1024), name: url.searchParams.get('name') || 'media' }); }],
  ['POST', /^\/api\/video\/([\w-]+)\/import$/, async (req, m) => { agentLocal(req); return video.importMedia(m[1], { url: (await json(req)).url }); }],
  ['POST', /^\/api\/video\/([\w-]+)\/library$/, async (req, m) => { agentLocal(req); return video.importFound(m[1], (await json(req)).result); }],
  ['POST', /^\/api\/video\/([\w-]+)\/exports$/, async (req, m, url) => {
    agentLocal(req);
    const x = video.saveExport(m[1], await readBody(req, 2 * 1024 * 1024 * 1024), url.searchParams.get('ext'), { width: url.searchParams.get('w'), height: url.searchParams.get('h'), duration: url.searchParams.get('d'), fps: url.searchParams.get('fps') });
    const job = url.searchParams.get('job');
    if (job) try { video.jobDone(job, x); } catch {}
    return { ...x, project: m[1] };
  }],
  ['POST', /^\/api\/video\/([\w-]+)\/exports\/([^/]+)\/show$/, async (req, m) => {
    agentLocal(req);
    const f = video.exportPath(m[1], decodeURIComponent(m[2]));
    if (!f) throw Object.assign(new Error('Not found'), { key: 'notFound', code: 404 });
    let shown = false;
    try { shown = Boolean(await desktop.call('showItem', { file: f })); } catch {}
    return { shown, path: f };
  }],
);

const MEMBER_ACTIONS = [/^\/api\/video(\/.*)?$/, /^\/api\/team(\/(prompt|send|clear|tasks(\/[\w-]+)?|agents\/[\w-]+))?$/, /^\/api\/lessons(\/[\w-]+(\/(frames|analyze))?)?$/, /^\/api\/meshy(\/thumb\/[\w-]+)?$/, /^\/api\/cowork(\/[\w-]+(\/(sync|nodes|files|members)(\/[\w-]+)?)?)?$/, /^\/api\/folders(\/[\w-]+(\/(items|upload))?)?$/, /^\/api\/folder-items\/[\w-]+(\/previews)?$/, /^\/api\/agents(\/[\w-]+)?$/, /^\/api\/blender(\/addon)?$/, /^\/api\/custom(\/background)?$/, /^\/api\/textures\/thumbs$/, /^\/api\/place\/(read|write|value)$/, /^\/api\/robloxstudio(\/restart|\/test|\/active|\/assets(\/folder)?)?$/, /^\/api\/claude\/(desktop|code|codex|send)$/, /^\/api\/mcp\/test$/, /^\/api\/update\/(check|install)$/, /^\/api\/perf\/show$/, /^\/api\/errors$/, /^\/api\/gen(\/.*)?$/];
// Chaînes vues par l'interface : une seule fiche par chaîne (même channelId ou même @pseudo, on garde la plus complète),
// les plus suivies d'abord ; les fiches sans nombre d'abonnés vont à la fin. state.channels n'est pas modifié.
function channelSubs(c) {
  const m = String(c.subscribers || '').match(/([\d.,]+)\s*([KMB])?/i);
  return m ? parseFloat(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1) || 0 : -1;
}
function channelList() {
  const keysOf = (c) => {
    const k = [c.channelId && 'id:' + c.channelId, c.handle && 'h:' + String(c.handle).trim().toLowerCase()].filter(Boolean);
    return k.length ? k : ['x:' + c.id];
  };
  const score = (c) => (c.channelId ? 2 : 0) + (c.subscribers ? 1 : 0);
  const byKey = new Map();
  for (const c of state.channels || []) {
    const keys = keysOf(c);
    const prev = keys.map((k) => byKey.get(k)).find(Boolean);
    const keep = prev && score(prev) >= score(c) ? prev : c;
    for (const k of [...keys, ...(prev ? keysOf(prev) : [])]) byKey.set(k, keep);
  }
  const seen = new Set();
  const out = [];
  for (const c of byKey.values()) if (!seen.has(c)) { seen.add(c); out.push(c); }
  // Ordre d'origine gardé à égalité (tri stable).
  const order = new Map((state.channels || []).map((c, i) => [c, i]));
  out.sort((a, b) => order.get(a) - order.get(b));
  return out.sort((a, b) => channelSubs(b) - channelSubs(a));
}

const USER_ROUTES = [/^\/api\/custom$/, /^\/api\/textures$/, /^\/api\/place\/(studios|scripts|values)$/, /^\/api\/robloxstudio(\/assets|\/places)?$/, /^\/api\/claude$/, /^\/api\/claude\/diagnose$/, /^\/api\/version$/, /^\/api\/perf$/, /^\/api\/errors$/, /^\/api\/prompts$/, /^\/api\/skills$/, /^\/api\/skills\/\w+$/, /^\/api\/level$/, /^\/api\/meta$/, /^\/api\/stats$/, /^\/api\/resources$/, /^\/api\/channels$/, /^\/api\/channels\/preview$/, /^\/api\/channels\/\w+\/videos$/, /^\/api\/youtube$/, /^\/api\/crawl$/, /^\/api\/examples$/, /^\/api\/mcp$/];

const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
const clientIp = (req) => req.socket.remoteAddress || '';
const isLoopback = (req) => /^(::1|127\.0\.0\.1|::ffff:127\.0\.0\.1)$/.test(clientIp(req)) && !req.headers['x-forwarded-for'];

function setSession(res, token, expiresAt) {
  const maxAge = token ? Math.max(0, Math.floor((Date.parse(expiresAt) - Date.now()) / 1000)) : 0;
  res.setHeader('Set-Cookie', `rdh_session=${token || ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}`);
}

async function authRoutes(req, res, url) {
  if (url.pathname === '/api/login' && req.method === 'POST') {
    try {
      const s = await auth.login((await json(req)).code, clientIp(req));
      setSession(res, s.token, s.expiresAt);
      sharedPull().catch(() => {});
      librarySync().catch(() => {});
      return send(res, 200, { role: s.role, label: s.label, expiresAt: s.expiresAt });
    } catch (e) { return send(res, failStatus(e, req), { error: e.message, key: e.key }); }
  }
  if (url.pathname === '/api/logout' && req.method === 'POST') {
    auth.logout(cookies(req).rdh_session);
    setSession(res, '');
    return send(res, 200, { ok: true });
  }
  if (url.pathname === '/api/session') {
    const s = auth.check(cookies(req).rdh_session);
    const kick = !s && auth.kickReason(cookies(req).rdh_session);
    return send(res, 200, s ? { loggedIn: true, role: s.role, label: s.label, expiresAt: s.expiresAt, permanent: Boolean(s.permanent || !s.codeId), master: Boolean(s.master), offline: Boolean(s.offline) } : { loggedIn: false, kicked: kick || undefined });
  }
  return false;
}

// Récupère les trouvailles de l'algo cloud (GitHub Actions) et les ajoute à la base.
let cloudBusy = false;
async function cloudSync() {
  const src = state.settings.cloudUrl ?? CLOUD_DEFAULT;
  if (!src) throw Object.assign(new Error('No cloud source configured'), { key: 'cloudNone' });
  if (cloudBusy) throw Object.assign(new Error('Sync already running'), { key: 'cloudBusy' });
  if (crawler.status.running) throw Object.assign(new Error('Wait for the running exploration to finish'), { key: 'cloudCrawling' });
  cloudBusy = true;
  try {
    const token = state.settings.githubToken;
    const res = await fetch(src, { headers: { 'User-Agent': 'roblox-dev-hub', ...(token && { Authorization: `token ${token}` }) }, signal: AbortSignal.timeout(120000) });
    if (res.status === 404) throw Object.assign(new Error('Cloud file not found'), { key: 'cloudMissing' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const cloud = await res.json();
    const urls = new Set(state.resources.map((r) => r.url).filter(Boolean));
    let added = 0;
    for (const r of cloud.resources || []) {
      if (!r.url || urls.has(r.url)) continue;
      const social = r.type === 'video' || (r.tags || []).some((x) => x === 'youtube' || x === 'reddit');
      if (social ? !quality.check(r).ok : quality.isBanned(r)) continue;
      urls.add(r.url);
      state.resources.push(db.normalize({ ...r, id: undefined, source: 'cloud', favorite: false }));
      added++;
    }
    const ids = new Set(state.channels.map((c) => c.channelId).filter(Boolean));
    // Aussi par @pseudo : une fiche de départ sans channelId ne doit pas être doublée par la chaîne partagée.
    const handles = new Set(state.channels.map((c) => String(c.handle || '').trim().toLowerCase()).filter((h) => h.startsWith('@')));
    let chans = 0;
    for (const c of cloud.channels || []) {
      const h = String(c.handle || '').trim().toLowerCase();
      if (!c.channelId || ids.has(c.channelId) || (h && handles.has(h)) || c.category === 'gameplay') continue;
      ids.add(c.channelId);
      if (h) handles.add(h);
      state.channels.push({ ...c, id: db.newId() });
      chans++;
    }
    if (added) db.markCloudDirty();
    Object.assign(state.settings, { lastCloudSync: new Date().toISOString(), lastCloudAdded: added, cloudUpdatedAt: cloud.updatedAt || null });
    persist();
    return { added, channels: chans, total: (cloud.resources || []).length, cloudUpdatedAt: cloud.updatedAt };
  } finally {
    cloudBusy = false;
  }
}

// Une requête qui plante renvoie une erreur 500 et va au journal, sans jamais arrêter le serveur.
const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    errlog.add('server', e, { kind: 'request', page: String(req.url || '').slice(0, 60) });
    try { if (!res.headersSent) send(res, 500, { error: e.message || 'Server error' }); else res.destroy(); } catch {}
  });
});
async function handle(req, res) {
  let url;
  try { url = new URL(req.url, 'http://localhost'); } catch { return send(res, 400, { error: 'Bad request' }); }
  // Protection : on refuse les requêtes d'écriture venant d'un autre site.
  if (req.method !== 'GET' && req.headers.origin) {
    let host = '';
    try { host = new URL(req.headers.origin).host; } catch {}
    if (host !== req.headers.host) return send(res, 403, { error: 'Origin refused', key: 'forbidden' });
  }
  if (url.pathname === '/mcp') {
    // Endpoint MCP « Streamable HTTP » (réponses JSON simples, pas de flux SSE).
    // Libre depuis ce PC ; depuis ailleurs, il faut « Authorization: Bearer <ID ou clé admin> ».
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const local = isLoopback(req) && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '');
    if (!local && !auth.checkCode(bearer)) return send(res, 401, { error: 'Access ID required', key: 'loginRequired' });
    if (req.method !== 'POST') { res.writeHead(405, { Allow: 'POST' }); return res.end(); }
    let msg;
    try { msg = JSON.parse((await readBody(req, 5 * 1024 * 1024)).toString('utf8')); }
    catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
    const out = Array.isArray(msg) ? (await Promise.all(msg.map(mcp.handle))).filter(Boolean) : await mcp.handle(msg);
    if (!out || (Array.isArray(out) && !out.length)) { res.writeHead(202); return res.end(); }
    return send(res, 200, out);
  }
  // mcp.js (Claude Desktop sur ce PC) : clé du dossier des données, jamais depuis un autre appareil.
  if (url.pathname.startsWith('/agent/')) {
    if (!isLoopback(req) || !agents.keyOk(req.headers['x-rovex-agent-key'])) return send(res, 403, { error: 'Forbidden', key: 'forbidden' });
    if (req.method === 'GET' && url.pathname === '/agent/inbox') return agents.inbox(url.searchParams, res);
    const fn = { '/agent/reply': agents.reply, '/agent/status': agents.status }[url.pathname];
    if (!fn || req.method !== 'POST') return send(res, 404, { error: 'Unknown route', key: 'notFound' });
    try { return send(res, 200, fn(await json(req))); } catch (e) { return send(res, failStatus(e, req), { error: e.message, key: e.key }); }
  }
  if (url.pathname.startsWith('/api/')) {
    refresh();
    if (await authRoutes(req, res, url) !== false) return;
    const bearer = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const session = auth.check(cookies(req).rdh_session) || auth.checkCode(bearer);
    if (session && url.pathname === '/api/admin/reset-key' && session.codeId) return send(res, 403, { error: 'Only the main admin key can do this', key: 'masterOnly' });
    if (!session) {
      // Session fermée parce que l'ID s'est connecté sur un autre appareil : on le dit à l'écran de connexion.
      const kick = auth.kickReason(cookies(req).rdh_session);
      if (kick) return send(res, 401, { error: 'This ID is now used on another device', key: 'otherDevice', vars: { device: kick.device || '?' } });
      return send(res, 401, { error: 'Sign in with your access ID', key: 'loginRequired' });
    }
    const memberAction = MEMBER_ACTIONS.some((re) => re.test(url.pathname));
    if (session.role !== 'admin' && !memberAction && !(req.method === 'GET' && USER_ROUTES.some((re) => re.test(url.pathname)))) {
      return send(res, 403, { error: 'Admin only', key: 'adminOnly' });
    }
    // Flux en direct du Chat Claude (messages, Claudes connectés, autorisations).
    if (req.method === 'GET' && url.pathname === '/api/agents/events') {
      if (!isLoopback(req)) return send(res, 403, { error: 'Only on this PC', key: 'chatLocalOnly' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
      res.write(`data: ${JSON.stringify({ type: 'state', claude: agents.state() })}\n\n`);
      const off = agents.subscribe((ev) => res.write(`data: ${JSON.stringify(ev)}\n\n`));
      const ping = setInterval(() => res.write(': ping\n\n'), 15e3);
      req.on('close', () => { clearInterval(ping); off(); });
      return;
    }
    // Zip de l'add-on Blender en téléchargement (navigateur ; dans l'app, il est aussi montré dans l'explorateur).
    if (req.method === 'GET' && url.pathname === '/api/blender/addon') {
      if (!isLoopback(req)) return send(res, 403, { error: 'Only on this PC', key: 'chatLocalOnly' });
      if (!fs.existsSync(blender.ADDON_ZIP)) return send(res, 404, { error: 'Not found', key: 'notFound' });
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${path.basename(blender.ADDON_ZIP)}"` });
      return fs.createReadStream(blender.ADDON_ZIP).pipe(res);
    }
    // Miniature d'un modèle Meshy.
    const myThumb = req.method === 'GET' && url.pathname.match(/^\/api\/meshy\/thumb\/([\w-]+)$/);
    if (myThumb) {
      const f = meshy.thumbOf(myThumb[1]);
      return f ? serveFile(req, res, f) : send(res, 404, { error: 'Not found', key: 'notFound' });
    }
    // Image d'une carte du co-work (gardée en cache sur ce PC).
    const cwFile = req.method === 'GET' && url.pathname.match(/^\/api\/cowork\/([\w-]+)\/files\/([\w-]+)$/);
    if (cwFile) {
      try { return serveFile(req, res, await cowork.file(session, cwFile[1], cwFile[2])); }
      catch (e) { return send(res, failStatus(e, req), { error: e.message, key: e.key }); }
    }
    const zipM = url.pathname.match(/^\/api\/skills\/(\w+)\/zip$/);
    if (zipM && session.role === 'admin' && skills.SKILL_CATS.includes(zipM[1])) {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="rovex-${zipM[1]}.zip"` });
      return res.end(skills.skillZip(state, zipM[1]));
    }
    for (const [method, re, fn] of routes) {
      const m = url.pathname.match(re);
      if (m && method === req.method) {
        try { return send(res, 200, await fn(req, m, url, session)); }
        catch (e) { return send(res, failStatus(e, req), { error: e.message, key: e.key, vars: e.vars }); }
      }
    }
    return send(res, 404, { error: 'Unknown route', key: 'notFound' });
  }
  // Lien temporaire vers une image, pour que Roblox Studio (sur ce PC) puisse l'envoyer sur Roblox.
  if (url.pathname.startsWith('/share/')) {
    const f = isLoopback(req) && rbxupload.sharedFile(url.pathname.split('/')[2] || '');
    return f && fs.existsSync(f) ? serveFile(req, res, f) : send(res, 404, { error: 'Not found', key: 'notFound' });
  }
  if (url.pathname.startsWith('/media/')) {
    if (!auth.check(cookies(req).rdh_session)) return send(res, 401, { error: 'Sign-in required', key: 'loginRequired' });
    const f = safeJoin(db.MEDIA_DIR, url.pathname.slice(7));
    return f ? serveFile(req, res, f) : send(res, 403, { error: 'Forbidden', key: 'forbidden' });
  }
  // The Forge (éditeur d'images et VFX) : liste des extensions livrées avec l'app.
  if (url.pathname === '/forge/api/extensions') {
    const dir = path.join(PUBLIC, 'forge', 'extensions');
    let list = [];
    try { list = fs.readdirSync(dir).filter((n) => n.endsWith('.js')).sort().map((file) => ({ file, source: fs.readFileSync(path.join(dir, file), 'utf8') })); } catch {}
    return send(res, 200, list);
  }
  const f = safeJoin(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname.slice(1));
  return f ? serveFile(req, res, f) : send(res, 403, { error: 'Forbidden', key: 'forbidden' });
}

// Code HTTP d'une erreur de route ; les vraies erreurs de code (TypeError…) vont aussi au journal.
const BUG = /^(TypeError|ReferenceError|RangeError|SyntaxError)$/;
function failStatus(e, req) {
  if (e && BUG.test(e.name) && !(e.name === 'SyntaxError' && /JSON/.test(e.message))) errlog.add('server', e, { kind: 'route', page: String(req.url || '').slice(0, 60) });
  return Number.isInteger(e && e.code) && e.code >= 400 && e.code < 600 ? e.code : 400;
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE' && !process.versions.electron) {
    console.log(`\n  Rovex Hub is already running  →  http://localhost:${PORT}\n`);
    process.exit(0);
  }
  if (process.versions.electron) { desktop.failed(e); return readyFail(e); }
  throw e;
});

// L'app de bureau attend que le serveur écoute avant d'ouvrir sa fenêtre.
let readyOk, readyFail;
module.exports.ready = new Promise((res, rej) => { readyOk = res; readyFail = rej; });
module.exports.ready.catch(() => {});
module.exports.PORT = PORT;

server.listen(PORT, HOST, () => {
  console.log(`\n  Rovex Hub ready  →  http://localhost:${PORT}`);
  if (HOST !== '127.0.0.1') {
    for (const i of Object.values(os.networkInterfaces()).flat()) if (i && i.family === 'IPv4' && !i.internal) console.log(`  Shared mode          →  http://${i.address}:${PORT}`);
  }
  console.log(`\n  Admin key (permanent) / Clé admin : ${auth.masterKey()}`);
  console.log(`  (saved in ${KEY_FILE})\n  Ctrl+C to stop\n`);
  readyOk(PORT);
  desktop.ready(PORT);
  try { agents.init(PORT); } catch (e) { console.log('  Claude chat: ' + e.message); }
  db.warm(state);
  rbxassets.start();
  autoConnectClaude();
  sharedPull().catch(() => {});
});

// ---------- Contenu partagé en ligne : exemples, skills et prompts des admins ----------
// Les membres reçoivent ce que les admins publient ; les deux admins restent synchronisés.
const DOWNLOAD_URL = 'https://github.com/djylaneee-ship-it/Portfolio/releases/latest';
function tombstone(kind, id) {
  state.sharedDeleted = state.sharedDeleted || { examples: {}, prompts: {} };
  state.sharedDeleted[kind] = state.sharedDeleted[kind] || {};
  state.sharedDeleted[kind][id] = Date.now();
}
// Bibliothèque en ligne : les nouveautés trouvées par l'exploration (toutes les 5 minutes, par paquets).
let libBusy = false;
let urlCache = { set: null, size: 0 };
async function librarySync() {
  const c = auth.online && state.auth && state.auth.lastCred;
  if (!c || libBusy) return { added: 0 };
  libBusy = true;
  try {
    // Le numéro de suivi est rangé avec les ressources en ligne (cloud-library.json) : toujours cohérents.
    let since = Number(state.cloudSeq ?? state.settings.libSeq ?? 0);
    // Les liens déjà connus : gardés d'une synchro à l'autre (refaits seulement si la bibliothèque a changé ailleurs).
    if (!urlCache.set || urlCache.size !== state.resources.length) urlCache = { set: new Set(state.resources.map((r) => r.url).filter(Boolean)), size: state.resources.length };
    const urls = urlCache.set;
    let added = 0;
    for (let i = 0; i < 500; i++) {
      const out = cloud.must(await cloud.rpc('rovex_lib_since', { p_code: c.code, p_since: since, p_limit: 2000 }, 60000));
      const items = out.items || [];
      for (const r of items) {
        since = Math.max(since, Number(r.seq) || 0);
        if (!r.url || urls.has(r.url) || quality.isBanned(r)) continue;
        urls.add(r.url);
        const { seq, ...rest } = r;
        state.resources.push(db.normalize({ ...rest, id: undefined, source: 'cloud', favorite: false }));
        added++;
      }
      urlCache.size = state.resources.length;
      state.cloudSeq = since;
      state.settings.libSeq = since;
      if (added) db.markCloudDirty();
      if (items.length < 2000) break;
      if (i % 20 === 19) persist(); // gros premier téléchargement : on enregistre en route
    }
    Object.assign(state.settings, { lastLibSync: new Date().toISOString(), lastLibAdded: added, libLast: since });
    persist();
    return { added, last: since };
  } finally {
    libBusy = false;
  }
}
setInterval(() => librarySync().catch(() => {}), 5 * 60e3);
setTimeout(() => librarySync().catch(() => {}), 15e3);

async function sharedPull() {
  const c = auth.online && state.auth && state.auth.lastCred;
  if (!c) return false;
  const changed = await cloud.pull(state, c.code);
  state.settings.lastSharedSync = new Date().toISOString();
  persist();
  if (changed) syncCodeSkills();
  return changed;
}
// Fiches des places (en parallèle, 8 s au plus chacune ; gardées 20 s).
let probeCache = new Map();
async function robloxStudioPlaces(force) {
  const ready = studio.bridge.state === 'ready';
  const list = ready ? await place.studios(force).catch(() => []) : [];
  const assets = rbxassets.status();
  const active = studio.bridge.activeStudio();
  const places = await Promise.all(list.map(async (p) => {
    const c = probeCache.get(p.id);
    let info = null;
    let error = null;
    if (!force && c && Date.now() - c.at < 20e3) ({ info, error } = c);
    else {
      try { info = await place.probe(p.id, { timeout: 8e3, tries: 1 }); } catch (e) { error = { message: e.message, key: e.key || '' }; }
      probeCache.set(p.id, { at: Date.now(), info, error });
    }
    const imp = assets.places.find((x) => x.id === p.id) || null;
    return { ...p, info, error, import: imp, active: Boolean(active && active.id === p.id) };
  }));
  return {
    ready, state: studio.bridge.state, places, active: active || null, multiple: places.length > 1,
    listError: ready && !places.length ? place.studiosError() : null,
    assetsVersion: assets.version, assetsAuto: assets.auto,
  };
}

async function robloxStudioTest() {
  const steps = [];
  const t0 = Date.now();
  const step = async (id, fn) => {
    const s0 = Date.now();
    try { const r = await fn(); steps.push({ id, ok: true, ms: Date.now() - s0, ...r }); return true; }
    catch (e) { steps.push({ id, ok: false, ms: Date.now() - s0, error: e.message, key: e.key || '' }); return false; }
  };
  const fail = (key, msg) => { throw Object.assign(new Error(msg), { key }); };
  const ok1 = await step('bridge', async () => {
    const s = studio.readSettings();
    if (!s.enabled) fail('rsOff', 'The Roblox Studio bridge is off');
    if (studio.bridge.state === 'starting') await studio.bridge.waitReady(8e3);
    const st = studio.bridge.status();
    if (st.state !== 'ready') fail(st.errorKey || 'rsNotConnected', st.error || 'Roblox Studio is not connected');
    return { detail: [st.server && st.server.name, st.server && st.server.version].filter(Boolean).join(' ') };
  });
  let ok2 = false;
  if (ok1) {
    ok2 = await step('tools', async () => {
      const names = studio.bridge.tools.map((x) => x.name);
      if (!names.length) fail('rsNoTools', 'Roblox Studio gave no tools');
      if (!place.toolOf(/^(execute_luau|run_code)$/)) fail('rsNoLuau', 'This Roblox Studio server cannot run Luau');
      return { detail: String(names.length), n: names.length };
    });
  }
  let list = [];
  if (ok2) {
    await step('places', async () => {
      list = await place.studios(true);
      if (!list.length) fail(place.studiosError() || 'rsNoPlace', 'No place open in Roblox Studio');
      return { detail: list.map((x) => x.name).join(', '), n: list.length };
    });
  }
  if (list.length) {
    const active = studio.bridge.activeStudio();
    const target = (active && list.find((x) => x.id === active.id)) || list[0];
    await step('probe', async () => {
      const r = await place.probe(target.id);
      probeCache.set(target.id, { at: Date.now(), info: r, error: null });
      return { detail: r.name, info: r, place: target.name };
    });
  }
  return { ok: steps.length === 4 && steps.every((x) => x.ok), ms: Date.now() - t0, steps };
}

function robloxStudioInfo() {
  const s = studio.readSettings();
  return {
    active: studio.bridge.activeStudio(),
    enabled: Boolean(s.enabled),
    config: s.config || JSON.stringify(studio.DEFAULT_CONFIG, null, 2),
    defaultConfig: JSON.stringify(studio.DEFAULT_CONFIG, null, 2),
    status: studio.bridge.status(),
    prefix: studio.PREFIX,
    hasOpenCloud: Boolean(s.openCloudKey),
    creatorType: s.creatorType || 'user',
    creatorId: s.creatorId || '',
  };
}
try { studio.sync(); } catch {}
process.on('exit', () => studio.bridge.kill());

let pushTimer = null;
function sharedPush(session) {
  if (!auth.online || !session || session.role !== 'admin' || !session.cred) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    cloud.push(state, session.cred).then(() => { state.settings.lastSharedSync = new Date().toISOString(); persist(); }).catch(() => {});
  }, 3000);
}
setInterval(() => sharedPull().catch(() => {}), 15 * 60e3);

// Les skills installés dans Claude Code sont réécrits quand un skill ou un exemple change.
function syncCodeSkills() {
  try { if (skills.codeInstalled()) skills.installForClaudeCode(state); } catch {}
}

// Au démarrage : si Claude Desktop est installé, on y branche Rovex Hub automatiquement
// (sauf si l'admin l'a débranché). Claude Code est branché aussi s'il est présent.
async function autoConnectClaude() {
  if (state.settings.autoConnectClaude === false || process.env.ROVEX_NO_AUTOCONNECT) return;
  try {
    const st = claude.desktopStatus();
    if (st.installed && (!st.linked || st.outdated)) {
      claude.linkDesktop();
      console.log('  Claude Desktop detected: Rovex Hub added. Restart Claude Desktop to use it.');
    } else if (st.linked) {
      console.log('  Claude Desktop: Rovex Hub connected.');
    }
  } catch (e) { console.log('  Claude Desktop: ' + e.message); }
  try {
    // Claude Code : ajouté (ou réparé, ex. l'ancien branchement par adresse http) sauf si l'utilisateur l'a retiré.
    const code = await claude.codeStatus();
    if (code.installed && state.settings.autoConnectCode !== false && (!code.linked || code.outdated)) {
      await claude.linkCode();
      console.log('  Claude Code detected: Rovex Hub added.');
    }
    if (code.installed) {
      skills.installForClaudeCode(state);
      console.log('  Claude Code: Rovex skills installed in ' + skills.CODE_SKILLS);
    }
  } catch {}
}


// Mise à jour automatique : récupère les nouvelles vidéos des chaînes suivies à intervalle régulier.
setInterval(() => {
  const h = state.settings.autoSyncHours;
  if (!h || crawler.status.running || !state.channels.length) return;
  const last = state.settings.lastAutoSync ? Date.parse(state.settings.lastAutoSync) : 0;
  if (Date.now() - last < h * 3600e3) return;
  state.settings.lastAutoSync = new Date().toISOString();
  crawler.start({ mode: 'sync' });
}, 60e3);

// Source cloud : récupère les trouvailles de l'algo GitHub toutes les 30 minutes.
setInterval(() => { if (state.settings.cloudUrl !== '') cloudSync().catch(() => {}); }, 30 * 60e3);
setTimeout(() => { if (state.settings.cloudUrl !== '') cloudSync().catch(() => {}); }, 10e3);
setInterval(() => auth.sweep(), 3600e3);
