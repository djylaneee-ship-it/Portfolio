// Miniatures Roblox à fort CTR (Studio d'images) : la scène est générée par une IA d'images gratuite avec un tiers
// laissé vide, puis Rovex pose le titre dans la fenêtre (texte toujours juste, modifiable, traduisible).
// Fournisseurs, dans l'ordre : le compte Cloudflare gratuit de l'utilisateur (Workers AI, FLUX.2 klein 4B, vrai 16:9),
// sa clé Pollinations gratuite, puis le générateur partagé de Rovex (gen.js, fonction rovex-gen, limite par ID).
// Les clés restent sur ce PC (data/thumbgen.json), jamais dans le code.
// ROVEX_THUMB_URL / ROVEX_POLLI_URL : autres adresses (faux serveurs de test qui renvoient une image).
const fs = require('fs');
const path = require('path');
const db = require('./db');
const gen = require('./gen');

const CF_BASE = (process.env.ROVEX_THUMB_URL || 'https://api.cloudflare.com/client/v4').replace(/\/$/, '');
const POLLI_BASE = (process.env.ROVEX_POLLI_URL || 'https://gen.pollinations.ai').replace(/\/$/, '');
const CF_MODEL = '@cf/black-forest-labs/flux-2-klein-4b';
const SETTINGS = path.join(db.DATA_DIR, 'thumbgen.json');

const err = (key, message, extra = {}) => Object.assign(new Error(message), { key, code: 400, ...extra });
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function settings() {
  const s = readJson(SETTINGS, {});
  return { cfAccount: String(s.cfAccount || ''), cfToken: String(s.cfToken || ''), polliKey: String(s.polliKey || '') };
}
const mask = (v) => (v ? v.slice(0, 4) + '…' + v.slice(-3) : '');

function status(state) {
  const s = settings();
  return {
    cloudflare: { set: Boolean(s.cfAccount && s.cfToken), account: mask(s.cfAccount), model: CF_MODEL },
    pollinations: { set: Boolean(s.polliKey), key: mask(s.polliKey) },
    shared: gen.status(state || {}).available,
  };
}

// Enregistre les clés (champ vide = on garde l'ancienne valeur ; clear = on efface ce fournisseur).
function setKeys(b = {}) {
  const cur = settings();
  const next = { ...cur };
  if (b.clear === 'cloudflare') { next.cfAccount = ''; next.cfToken = ''; }
  if (b.clear === 'pollinations') next.polliKey = '';
  if (b.cfAccount !== undefined && String(b.cfAccount).trim()) {
    const v = String(b.cfAccount).trim();
    if (!/^[a-f0-9]{32}$/i.test(v)) throw err('thumbCfAccountBad', 'A Cloudflare account ID has 32 letters and digits (0-9, a-f)');
    next.cfAccount = v;
  }
  if (b.cfToken !== undefined && String(b.cfToken).trim()) {
    const v = String(b.cfToken).trim();
    if (!/^[\w-]{20,}$/.test(v)) throw err('thumbCfTokenBad', 'This does not look like a Cloudflare API token');
    next.cfToken = v;
  }
  if (b.polliKey !== undefined && String(b.polliKey).trim()) {
    const v = String(b.polliKey).trim();
    if (!/^(sk|pk)_[\w-]{8,}$/.test(v)) throw err('thumbPolliBad', 'A Pollinations key starts with sk_ (or pk_)');
    next.polliKey = v;
  }
  fs.mkdirSync(path.dirname(SETTINGS), { recursive: true });
  fs.writeFileSync(SETTINGS, JSON.stringify(next, null, 1));
  return status(b.state);
}

// ---------- Gabarit de prompt (recherche CTR : un point focal, visage grand et expressif, tiers vide pour le titre) ----------
const GENRES = {
  simulator: { palette: 'bright yellow, orange and sky blue', emotion: 'amazed', action: 'bursting out of a pile of coins and gems', label: 'simulator' },
  obby: { palette: 'lime green, magenta and cyan', emotion: 'scared', action: 'jumping over a lava gap', label: 'obby (obstacle course)' },
  horror: { palette: 'deep teal and black with one red accent', emotion: 'terrified', action: 'running from a monster in the dark', label: 'horror' },
  tycoon: { palette: 'gold, emerald green and white', emotion: 'proud', action: 'standing in front of a huge glowing factory', label: 'tycoon' },
  combat: { palette: 'electric purple and fiery orange', emotion: 'furious', action: 'swinging a glowing sword with a shockwave', label: 'combat / RPG' },
  td: { palette: 'royal blue, red and gold', emotion: 'determined', action: 'commanding towers against a giant boss', label: 'tower defense' },
  other: { palette: 'vivid saturated complementary colors', emotion: 'excited', action: 'in the middle of the main action of the game', label: 'adventure' },
};
const PALETTES = {
  vivid: 'bright yellow, orange and sky blue',
  neon: 'lime green, magenta and cyan',
  dark: 'deep teal and black with one red accent',
  gold: 'gold, emerald green and white',
  fire: 'electric purple and fiery orange',
  royal: 'royal blue, red and gold',
};
const EMOTIONS = ['amazed', 'scared', 'triumphant', 'furious', 'determined', 'excited'];

const clean = (v, max) => String(v || '').replace(/[\r\n"]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

function buildPrompt(o) {
  const g = GENRES[o.genre] || GENRES.other;
  const game = clean(o.game, 60) || 'a Roblox game';
  const character = clean(o.character, 160) || 'a cool Roblox avatar';
  const scene = clean(o.scene, 300) || `a typical ${g.label} scene`;
  const palette = PALETTES[o.palette] || g.palette;
  const emotion = o.emotion || g.emotion;
  const action = clean(o.action, 160) || g.action;
  if (o.format === 'icon') {
    return [
      `Roblox game icon for "${game}" (${g.label}). Square 1:1, one single subject: ${character}, close-up (head and shoulders) with an exaggerated ${emotion} expression, centered, filling 80% of the frame.`,
      `Context: ${scene}.`,
      `Chunky bold shapes, very thick dark outline around the silhouette, glossy Roblox GFX render, saturated ${palette}, simple radial-gradient background, high contrast, instantly readable at 150x150 px.`,
      'No text, no letters, no logo, no border.',
    ].join('\n');
  }
  const hero = o.side === 'right' ? 'right' : 'left';
  const free = hero === 'left' ? 'right' : 'left';
  return [
    `Roblox game thumbnail for "${game}", a ${g.label} experience. 16:9 widescreen key art, high-end Roblox GFX render (Blender Cycles look): blocky Roblox avatar proportions, smooth glossy plastic materials, soft global illumination, crisp details.`,
    `Hero: ${character}, a Roblox avatar, large in frame (about 45% of the image height), on the ${hero} third, face clearly visible and turned toward the camera, exaggerated ${emotion} expression (wide eyes, open mouth, raised eyebrows), mid-action: ${action}.`,
    `Scene: ${scene}, simplified background with one secondary element, slight depth-of-field blur behind the hero, no clutter, no small details.`,
    'Lighting: strong rim light separating the hero from the background, bright key light on the face, cinematic volumetric light rays.',
    `Color: ${palette}; saturated complementary colors, hero colors contrasting with the background, high contrast, vivid but clean.`,
    `Composition: one clear focal point, readable as a 300 px wide tile, a calm low-detail empty area on the ${free} third (plain sky, glow or wall) kept free for a title.`,
    'Nothing written anywhere: no text, no letters, no numbers, no logo, no watermark, no UI, no border.',
  ].join('\n');
}

// ---------- Fournisseurs ----------
const isImage = (b) => b && b.length > 200 && ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8) || (b[0] === 0x52 && b[1] === 0x49));
const FILTER_RE = /nsfw|flagged|safety|moderat|inappropriate|content policy|prohibited/i;
const QUOTA_RE = /neuron|quota|allocation|daily|limit|rate/i;

async function viaCloudflare(s, prompt, w, h) {
  const fd = new FormData();
  fd.append('prompt', prompt.slice(0, 2000));
  fd.append('width', String(w));
  fd.append('height', String(h));
  let res;
  try {
    res = await fetch(`${CF_BASE}/accounts/${encodeURIComponent(s.cfAccount)}/ai/run/${CF_MODEL}`, {
      method: 'POST', headers: { Authorization: `Bearer ${s.cfToken}` }, body: fd, signal: AbortSignal.timeout(60e3),
    });
  } catch (e) {
    throw err('thumbDown', e.name === 'TimeoutError' ? 'Cloudflare took too long (60 s)' : 'Cannot reach Cloudflare', { retry: true });
  }
  const text = await res.text();
  let j = {};
  try { j = JSON.parse(text); } catch {}
  const msg = ((j.errors || [])[0] || {}).message || j.error || text.slice(0, 200) || res.statusText;
  if (res.status === 401 || res.status === 403) throw err('thumbCfKey', 'Cloudflare refused your account ID or token', { skip: true });
  if (res.status === 429 || (res.status >= 400 && res.status < 500 && QUOTA_RE.test(msg) && !FILTER_RE.test(msg))) throw err('thumbQuota', 'Today\'s free Cloudflare quota is used up', { skip: true });
  if (res.status >= 400 && res.status < 500 && FILTER_RE.test(msg)) throw err('thumbFiltered', 'The image AI refused this prompt', { stop: true });
  if (!res.ok) throw err('thumbFailed', `Cloudflare error ${res.status}: ${msg}`, { retry: res.status >= 500 });
  const b64 = (j.result && j.result.image) || j.image || '';
  const buf = Buffer.from(String(b64), 'base64');
  if (!isImage(buf)) throw err('thumbEmpty', 'Cloudflare sent back no image', { retry: true });
  return { buf, provider: 'cloudflare', model: CF_MODEL };
}

async function viaPollinations(s, prompt, w, h, seed) {
  const q = new URLSearchParams({ model: 'flux', width: String(w), height: String(h), seed: String(seed), nologo: 'true', private: 'true' });
  let res;
  try {
    res = await fetch(`${POLLI_BASE}/image/${encodeURIComponent(prompt.slice(0, 1500))}?${q}`, {
      headers: { Authorization: `Bearer ${s.polliKey}` }, signal: AbortSignal.timeout(120e3),
    });
  } catch (e) {
    throw err('thumbDown', e.name === 'TimeoutError' ? 'Pollinations took too long (120 s)' : 'Cannot reach Pollinations', { retry: true });
  }
  if (res.status === 401 || res.status === 403) throw err('thumbPolliKey', 'Pollinations refused your key', { skip: true });
  if (res.status === 402 || res.status === 429) throw err('thumbQuota', 'Pollinations free limit reached', { skip: true });
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok) {
    const msg = buf.toString('utf8').slice(0, 200);
    if (FILTER_RE.test(msg)) throw err('thumbFiltered', 'The image AI refused this prompt', { stop: true });
    throw err('thumbFailed', `Pollinations error ${res.status}`, { retry: res.status >= 500 });
  }
  if (!isImage(buf)) throw err('thumbEmpty', 'Pollinations sent back no image', { retry: true });
  return { buf, provider: 'pollinations', model: 'flux' };
}

async function viaShared(state, prompt, format) {
  const out = await gen.sharedImage(state, { prompt, size: format === 'icon' ? '1024x1024' : '1536x1024', n: 1 });
  return { buf: out.images[0], provider: 'rovex', model: out.model, quota: out.quota };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// Une variante : chaque fournisseur à son tour (un nouvel essai après 2 s si c'est passager), puis le suivant.
async function oneVariant(state, s, prompt, o, seed, skipped, notes) {
  const icon = o.format === 'icon';
  const [w, h] = o.w ? [o.w, o.h] : icon ? [1024, 1024] : [1024, 576];
  const chain = [];
  if (s.cfAccount && s.cfToken) chain.push(['cloudflare', () => viaCloudflare(s, prompt, w, h)]);
  if (s.polliKey) chain.push(['pollinations', () => viaPollinations(s, prompt, o.w || (icon ? 1024 : 1344), o.h || (icon ? 1024 : 768), seed)]);
  if (!o.noShared) chain.push(['rovex', () => viaShared(state, prompt, o.format)]);
  let last = null;
  let first = null; // erreur du premier fournisseur (clé refusée, quota…), plus parlante que « générateur Rovex pas prêt »
  for (const [name, call] of chain) {
    if (skipped.has(name)) { first = first || skipped.get(name); continue; }
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return await call(); } catch (e) {
        last = e;
        if (e.stop) throw e;
        if (name !== 'rovex') first = first || e;
        if (e.skip) { skipped.set(name, e); notes.add(e.key); break; }
        if (!e.retry || attempt) { notes.add(e.key || 'thumbFailed'); break; }
        await wait(2000);
      }
    }
  }
  const rovexOff = last && ['genShared', 'cloudDown', 'loginRequired'].includes(last.key);
  throw (rovexOff && first) || last || err('thumbFailed', 'No image generator answered');
}

async function generate(state, a = {}) {
  const format = a.format === 'icon' ? 'icon' : 'thumbnail';
  const o = {
    format, genre: GENRES[a.genre] ? a.genre : 'other', game: a.game, scene: a.scene, character: a.character,
    action: a.action, palette: PALETTES[a.palette] ? a.palette : '',
  };
  if (!clean(o.game, 60) && !clean(o.scene, 300) && !clean(o.character, 160)) throw err('thumbEmptyForm', 'Give at least the game name, the scene or the character');
  const n = Math.max(1, Math.min(4, Number(a.count) || 4));
  const s = settings();
  const skipped = new Map();
  const notes = new Set();
  const base = Math.floor(Math.random() * 1e6);
  const g = GENRES[o.genre];
  // Variantes : héros à gauche puis à droite, émotions différentes (la personnalisation de Roblox teste jusqu'à 5 miniatures).
  const plans = Array.from({ length: n }, (_, i) => ({
    side: i % 2 ? 'right' : 'left',
    emotion: i === 0 ? g.emotion : EMOTIONS.filter((x) => x !== g.emotion)[(i - 1) % (EMOTIONS.length - 1)],
    seed: base + i * 7919,
  }));
  const results = [];
  let stopErr = null;
  // Deux à la fois : rapide sans saturer les services gratuits.
  for (let i = 0; i < plans.length; i += 2) {
    const batch = plans.slice(i, i + 2);
    const outs = await Promise.allSettled(batch.map((p) => {
      const prompt = buildPrompt({ ...o, side: p.side, emotion: p.emotion });
      return oneVariant(state, s, prompt, o, p.seed, skipped, notes).then((r) => ({ ...r, ...p, prompt }));
    }));
    for (const r of outs) {
      if (r.status === 'fulfilled') results.push(r.value);
      else if (!stopErr) stopErr = r.reason;
    }
    if (stopErr && stopErr.stop) break;
  }
  if (!results.length) throw stopErr || err('thumbFailed', 'No image generator answered');
  const title = clean(a.game, 50) || clean(a.character, 50) || 'Roblox';
  const kind = format === 'icon' ? 'icon' : 'thumbnail';
  const label = clean(a.label, 30) || kind;
  const items = results.map((r, i) => {
    const saved = gen.save(state, r.buf, { title: `${title} · ${label} ${i + 1}`, category: 'gfx', kind, prompt: r.prompt, tags: ['ctr'] });
    return { ...saved, side: r.side, emotion: r.emotion, provider: r.provider, model: r.model, prompt: r.prompt };
  });
  const quota = (results.find((r) => r.quota) || {}).quota;
  return { format, items, provider: results[0].provider, model: results[0].model, notes: [...notes], quota, failed: n - results.length };
}

// Images libres du Studio (gen.js) avec les clés gratuites de l'utilisateur : Cloudflare, puis Pollinations.
const hasKeys = () => { const s = settings(); return Boolean((s.cfAccount && s.cfToken) || s.polliKey); };
async function ownImages(prompt, size = '1024x1024', n = 1) {
  const s = settings();
  const [w, h] = String(size).split('x').map((v) => Math.round((Number(v) || 1024) / 16) * 16);
  const skipped = new Map();
  const notes = new Set();
  const base = Math.floor(Math.random() * 1e6);
  const out = [];
  for (let i = 0; i < Math.max(1, Math.min(4, n)); i++) {
    out.push(await oneVariant(null, s, prompt, { format: w === h ? 'icon' : 'thumbnail', w, h, noShared: true }, base + i * 7919, skipped, notes));
  }
  return out;
}

// Image finale composée dans la fenêtre (titre posé par Rovex) : rangée dans la galerie.
function saveFinal(state, b = {}) {
  const m = String(b.data || '').match(/^data:image\/(png|jpeg);base64,(.+)$/);
  if (!m) throw err('thumbSaveBad', 'Invalid image');
  const buf = Buffer.from(m[2], 'base64');
  if (!isImage(buf) || buf.length > 4.5 * 1024 * 1024) throw err('thumbSaveBad', 'Invalid image');
  const kind = b.format === 'icon' ? 'icon' : 'thumbnail';
  return gen.save(state, buf, { title: clean(b.title, 70) || 'Roblox thumbnail', category: 'gfx', kind, prompt: clean(b.prompt, 2000), tags: ['ctr', 'final'] });
}

module.exports = { status, setKeys, generate, saveFinal, buildPrompt, hasKeys, ownImages, GENRES, PALETTES, CF_MODEL };
