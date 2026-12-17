// Éditeur vidéo (page Éditeur vidéo, outils MCP video_*) : projets de montage façon InVideo.
// Un projet = réglages (taille, fps) + pistes + médias importés + clips posés sur la timeline (vidéo, image, son,
// texte, couleur, effet en code). Projets dans data/video/<id>.json, fichiers dans media/video/<id>/.
// Le rendu (aperçu, images pour Claude, export MP4/WebM) se fait dans la fenêtre de l'app (public/video-engine.js) :
// Claude demande un rendu par une « tâche » que l'app ouverte prend et renvoie (jobs ci-dessous).
// Banques de médias libres : Openverse (sons, musiques, images, sans clé), Pixabay (vidéos, images), Pexels (vidéos,
// photos), Freesound (bruitages), Jamendo (musiques) avec la clé gratuite de l'utilisateur (data/video-keys.json).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const db = require('./db');

const PROJ_DIR = path.join(db.DATA_DIR, 'video');
const MEDIA_ROOT = path.join(db.MEDIA_DIR, 'video');
const KEYS_FILE = path.join(db.DATA_DIR, 'video-keys.json');
const MAX_FILE = 1024 * 1024 * 1024; // 1 Go par fichier importé

const err = (key, message, code = 400, vars) => Object.assign(new Error(message), { key, code, vars });
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); };
const newId = (n = 6) => crypto.randomBytes(n).toString('hex');
const now = () => new Date().toISOString();
const clip = (s, n) => String(s ?? '').slice(0, n);
const numIn = (v, lo, hi, d) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const round = (x, n = 3) => Math.round(x * 10 ** n) / 10 ** n;
const fileName = (s) => String(s || 'file').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-80) || 'file';
const validId = (id) => /^[a-f0-9]{8,16}$/.test(String(id || ''));

// ---------- Formats, pistes, effets ----------
const FORMATS = { '16:9': [1920, 1080], '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350], '4:3': [1440, 1080] };
const TRANSITIONS = ['none', 'fade', 'fade-black', 'fade-white', 'slide-left', 'slide-right', 'slide-up', 'slide-down', 'zoom-in', 'zoom-out', 'blur', 'wipe-left', 'wipe-right', 'wipe-up', 'circle', 'spin', 'glitch', 'flash'];
const ANIMATIONS = ['none', 'zoom-in', 'zoom-out', 'pan-left', 'pan-right', 'pan-up', 'pan-down', 'kenburns', 'shake', 'pulse', 'spin', 'float', 'sway'];
const TEXT_ANIMS = ['none', 'typewriter', 'pop', 'fade-up', 'slide-up', 'slide-left', 'bounce', 'wave', 'zoom', 'flicker', 'word-by-word'];
const BLENDS = ['normal', 'screen', 'multiply', 'overlay', 'lighter', 'darken', 'lighten', 'color-dodge', 'difference', 'soft-light', 'hard-light'];
const FITS = ['cover', 'contain', 'fill', 'none'];
const KINDS = ['video', 'image', 'audio', 'text', 'color', 'effect', 'shape', 'particles', 'null', 'camera', 'light', 'adjust', 'comp'];
// Filtres CSS prêts à l'emploi (Claude peut aussi écrire son propre filtre CSS).
const FILTERS = {
  cinema: 'contrast(1.15) saturate(1.1) brightness(0.95)', bw: 'grayscale(1) contrast(1.2)', vintage: 'sepia(0.45) contrast(1.05) saturate(0.85) brightness(1.05)',
  vivid: 'saturate(1.6) contrast(1.1)', cold: 'hue-rotate(-12deg) saturate(1.1) brightness(1.02)', warm: 'sepia(0.25) saturate(1.3) hue-rotate(-8deg)',
  dream: 'blur(1.5px) brightness(1.15) saturate(1.2)', noir: 'grayscale(1) contrast(1.6) brightness(0.85)', fade: 'contrast(0.85) brightness(1.1) saturate(0.8)',
  neon: 'saturate(2) contrast(1.3) hue-rotate(15deg)',
};
const defaultTracks = () => [
  { id: 'T1', kind: 'video', name: 'Text' }, { id: 'V2', kind: 'video', name: 'Overlay' }, { id: 'V1', kind: 'video', name: 'Main' },
  { id: 'A1', kind: 'audio', name: 'Music' }, { id: 'A2', kind: 'audio', name: 'Sound FX' },
];
const SAFE_FILTER = /^[\w\s().,%#+-]*$/;
const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20}|transparent)$/i;
const color = (v, d) => (typeof v === 'string' && SAFE_COLOR.test(v.trim()) ? v.trim() : d);

// ---------- Projets ----------
const projFile = (id) => path.join(PROJ_DIR, id + '.json');
const mediaDir = (id) => path.join(MEDIA_ROOT, id);
const durationOf = (p) => round(p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0), 3);

function load(id) {
  if (!validId(id)) throw err('notFound', 'Video project not found', 404);
  const p = readJson(projFile(id), null);
  if (!p) throw err('notFound', 'Video project not found', 404);
  return p;
}
function save(p) {
  p.rev = (p.rev || 0) + 1;
  p.updatedAt = now();
  p.duration = durationOf(p);
  writeJson(projFile(p.id), p);
  return p;
}
// Projet trouvé par id ou par nom (pour Claude).
function find(ref) {
  const s = String(ref || '').trim();
  if (validId(s) && fs.existsSync(projFile(s))) return load(s);
  const hit = list().find((p) => p.name.toLowerCase() === s.toLowerCase());
  if (hit) return load(hit.id);
  throw err('vdNoProject', `No video project "${s}". Projects: ${list().map((p) => `${p.name} (${p.id})`).join(', ') || 'none'}.`, 404);
}

function list() {
  let files = [];
  try { files = fs.readdirSync(PROJ_DIR).filter((f) => f.endsWith('.json')); } catch {}
  return files.map((f) => readJson(path.join(PROJ_DIR, f), null)).filter(Boolean)
    .map((p) => ({ id: p.id, name: p.name, width: p.width, height: p.height, fps: p.fps, duration: p.duration || 0, clips: p.clips.length, media: p.media.length, cover: cover(p), updatedAt: p.updatedAt, exports: (p.exports || []).length }))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
}
// Image de couverture : la première image ou vidéo de la timeline.
function cover(p) {
  const c = p.clips.filter((x) => x.kind === 'image' || x.kind === 'video').sort((a, b) => a.start - b.start)[0];
  const m = c && p.media.find((x) => x.id === c.media);
  return m ? { url: m.url, kind: m.kind } : null;
}

function create(a = {}) {
  const [w, h] = FORMATS[a.format] || [numIn(a.width, 144, 3840, 1920), numIn(a.height, 144, 3840, 1080)];
  const p = {
    id: newId(), name: clip(a.name, 80).trim() || 'Untitled video', width: Math.round(w / 2) * 2, height: Math.round(h / 2) * 2,
    fps: [24, 25, 30, 50, 60].includes(Number(a.fps)) ? Number(a.fps) : 30, background: color(a.background, '#000000'),
    tracks: defaultTracks(), media: [], clips: [], exports: [], createdAt: now(), rev: 0,
  };
  fs.mkdirSync(mediaDir(p.id), { recursive: true });
  return save(p);
}

function remove(id) {
  const p = load(id);
  fs.rmSync(projFile(p.id), { force: true });
  fs.rmSync(mediaDir(p.id), { recursive: true, force: true });
  return { ok: true };
}

// ---------- Clips : valeurs propres et bornées ----------
// ---------- Motion design (façon After Effects) : images clés, expressions, masques, effets, 3D ----------
const EASES = ['linear', 'hold', 'ease', 'easeIn', 'easeOut', 'fast', 'back', 'backIn', 'bounce', 'elastic', 'spring'];
const LOOPS = ['cycle', 'pingpong', 'offset', 'continue'];
// Effets de calque : sur GPU (motion-gl.js) ou en canvas 2D (video-engine.js).
const FX_TYPES = [
  'colorCorrect', 'levels', 'chromaKey', 'lumaKey', 'invert', 'posterize', 'pixelate', 'tint', 'duotone', 'wave', 'turbulent', 'bulge', 'twirl',
  'rgbSplit', 'glitch', 'mirror', 'kaleidoscope', 'noise', 'fractalNoise', 'threshold',
  'glow', 'blur', 'directionalBlur', 'radialBlur', 'dropShadow', 'stroke', 'fill', 'gradientRamp', 'vignette', 'lightning', 'lensFlare', 'echo',
];
const MATTES = ['alpha', 'alpha-inverted', 'luma', 'luma-inverted'];
const MASK_MODES = ['add', 'subtract', 'intersect'];
const SHAPES = ['rect', 'ellipse', 'polygon', 'star', 'line', 'path'];
const PARTICLE_SHAPES = ['circle', 'square', 'star', 'ring', 'spark', 'soft', 'smoke', 'glow', 'image'];
const LIGHTS = ['point', 'parallel', 'ambient', 'spot'];
const SELECTOR_SHAPES = ['square', 'rampUp', 'rampDown', 'triangle', 'round', 'smooth'];
const PROP_PATH = /^(?:(?:fx|masks|animators)\.\d{1,2}\.)?[a-zA-Z][a-zA-Z0-9]{0,30}$/;
const FIELD = /^[a-zA-Z][a-zA-Z0-9]{0,30}$/;
const finite = (v, lim = 1e6) => { const x = Number(v); return Number.isFinite(x) ? Math.min(lim, Math.max(-lim, x)) : null; };
// Points d'un tracé : [[x, y], …] (200 au plus).
const points = (v) => (Array.isArray(v) ? v.slice(0, 200).map((q) => (Array.isArray(q) ? [finite(q[0]) ?? 0, finite(q[1]) ?? 0] : null)).filter(Boolean) : []);
// Réglages libres d'un effet / masque / animateur : nombres, booléens, couleurs, mots courts.
function freeObj(o, max = 40) {
  const out = {};
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (const [k, v] of Object.entries(o).slice(0, max)) {
    if (!FIELD.test(k)) continue;
    if (typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'number' && Number.isFinite(v)) out[k] = finite(v);
    else if (typeof v === 'string' && (SAFE_COLOR.test(v.trim()) || /^[\w-]{1,30}$/.test(v))) out[k] = v.trim().slice(0, 60);
    else if (k === 'points') out[k] = points(v);
  }
  return out;
}
// Valeur d'une image clé : nombre, couleur, liste de nombres ou de points.
function keyValue(v) {
  if (typeof v === 'number') return finite(v);
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'string') return SAFE_COLOR.test(v.trim()) ? v.trim() : null;
  if (Array.isArray(v)) return v.length && Array.isArray(v[0]) ? points(v) : v.slice(0, 400).map((x) => finite(x) ?? 0);
  return null;
}
function keyList(v) {
  const arr = Array.isArray(v) ? v : v && Array.isArray(v.k) ? v.k : [];
  const out = [];
  for (const k of arr.slice(0, 500)) {
    if (!k || typeof k !== 'object') continue;
    const val = keyValue(k.v);
    if (val === null) continue;
    const key = { t: round(numIn(k.t, -36000, 36000, 0), 4), v: val };
    if (Array.isArray(k.e) && k.e.length === 4 && k.e.every((x) => Number.isFinite(Number(x)))) key.e = k.e.map((x) => round(numIn(x, -5, 5, 0), 4));
    else if (EASES.includes(k.e)) key.e = k.e;
    out.push(key);
  }
  return out.sort((a, b) => a.t - b.t);
}
// Copie les champs « motion » valides de o vers out.
function motionFields(p, o, out, kind) {
  // Images clés : { chemin: [{ t, v, e }] } (t en secondes depuis le début du clip).
  const keys = {};
  if (o.keys && typeof o.keys === 'object') for (const [path, v] of Object.entries(o.keys).slice(0, 80)) {
    if (!PROP_PATH.test(path)) continue;
    const list = keyList(v);
    if (list.length) keys[path] = list;
  }
  const loops = {};
  const rawLoops = { ...(o.loops || {}) };
  if (o.keys && typeof o.keys === 'object') for (const [path, v] of Object.entries(o.keys)) if (v && v.loop) rawLoops[path] = v.loop;
  for (const [path, v] of Object.entries(rawLoops).slice(0, 80)) if (keys[path] && LOOPS.includes(v)) loops[path] = v;
  const expr = {};
  if (o.expr && typeof o.expr === 'object') for (const [path, v] of Object.entries(o.expr).slice(0, 60)) if (PROP_PATH.test(path) && typeof v === 'string' && v.trim()) expr[path] = v.slice(0, 4000);
  if (Object.keys(keys).length) out.keys = keys;
  if (Object.keys(loops).length) out.loops = loops;
  if (Object.keys(expr).length) out.expr = expr;
  if (kind === 'audio') return;
  // Transformation 3D, point d'ancrage, parentage.
  out.threeD = Boolean(o.threeD);
  out.z = numIn(o.z, -100000, 100000, 0);
  out.rotX = numIn(o.rotX, -3600, 3600, 0);
  out.rotY = numIn(o.rotY, -3600, 3600, 0);
  out.scaleX = numIn(o.scaleX, -20, 20, 1);
  out.scaleY = numIn(o.scaleY, -20, 20, 1);
  out.anchorX = numIn(o.anchorX, -20000, 20000, 0);
  out.anchorY = numIn(o.anchorY, -20000, 20000, 0);
  out.parent = typeof o.parent === 'string' && /^[a-f0-9]{6,16}$/.test(o.parent) && o.parent !== out.id ? o.parent : '';
  out.motionBlur = Boolean(o.motionBlur);
  out.shutter = numIn(o.shutter, 0, 720, 180);
  // Cache de piste : un autre calque sert de cache (alpha ou luminance).
  out.matte = o.matte && typeof o.matte === 'object' && /^[a-f0-9]{6,16}$/.test(o.matte.layer || '') && o.matte.layer !== out.id ? { layer: o.matte.layer, mode: MATTES.includes(o.matte.mode) ? o.matte.mode : 'alpha' } : null;
  out.masks = (Array.isArray(o.masks) ? o.masks.slice(0, 8) : []).map((m) => {
    const r = freeObj(m, 20);
    r.shape = SHAPES.includes(m.shape) ? m.shape : 'rect';
    r.mode = MASK_MODES.includes(m.mode) ? m.mode : 'add';
    if (m.points) r.points = points(m.points);
    return r;
  });
  out.fx = (Array.isArray(o.fx) ? o.fx.slice(0, 16) : []).filter((f) => f && FX_TYPES.includes(f.type)).map((f) => ({ ...freeObj(f, 40), type: f.type }));
  if (kind === 'text') {
    out.tracking = numIn(o.tracking, -200, 2000, 0);
    out.animators = (Array.isArray(o.animators) ? o.animators.slice(0, 8) : []).map((a) => {
      const r = freeObj(a, 30);
      r.shape = SELECTOR_SHAPES.includes(a.shape) ? a.shape : 'square';
      r.basedOn = ['characters', 'words', 'lines'].includes(a.basedOn) ? a.basedOn : 'characters';
      if (r.fill !== undefined && !SAFE_COLOR.test(String(r.fill))) delete r.fill;
      return r;
    });
  }
  if (kind === 'shape') {
    out.shape = SHAPES.includes(o.shape) ? o.shape : 'rect';
    out.w = numIn(o.w, 0, 20000, 400);
    out.h = numIn(o.h, 0, 20000, 400);
    out.radius = numIn(o.radius, 0, 10000, 0);
    out.sides = Math.round(numIn(o.sides, 3, 64, 5));
    out.inner = numIn(o.inner, 0, 1, 0.5);
    out.points = points(o.points);
    out.d = typeof o.d === 'string' && /^[MmLlHhVvCcSsQqTtAaZz0-9\s.,eE+-]*$/.test(o.d) ? o.d.slice(0, 20000) : '';
    out.smooth = Boolean(o.smooth);
    out.closed = o.closed !== false;
    out.fill = color(o.fill, o.fill === '' ? '' : '#ffffff');
    out.fill2 = color(o.fill2, '');
    out.gradAngle = numIn(o.gradAngle, -360, 360, 90);
    out.gradType = o.gradType === 'radial' ? 'radial' : 'linear';
    out.stroke = color(o.stroke, '');
    out.stroke2 = color(o.stroke2, '');
    out.strokeWidth = numIn(o.strokeWidth, 0, 500, o.stroke ? 8 : 0);
    out.lineCap = ['butt', 'round', 'square'].includes(o.lineCap) ? o.lineCap : 'round';
    out.dash = Array.isArray(o.dash) ? o.dash.slice(0, 8).map((x) => numIn(x, 0, 5000, 0)) : [];
    out.dashOffset = numIn(o.dashOffset, -1e5, 1e5, 0);
    out.trimStart = numIn(o.trimStart, 0, 100, 0);
    out.trimEnd = numIn(o.trimEnd, 0, 100, 100);
    out.trimOffset = numIn(o.trimOffset, -36000, 36000, 0);
    out.repeat = Math.round(numIn(o.repeat, 1, 100, 1));
    out.repeatX = numIn(o.repeatX, -5000, 5000, 0);
    out.repeatY = numIn(o.repeatY, -5000, 5000, 0);
    out.repeatRotation = numIn(o.repeatRotation, -3600, 3600, 0);
    out.repeatScale = numIn(o.repeatScale, 0, 10, 1);
    out.repeatOpacity = numIn(o.repeatOpacity, 0, 1, 1);
  }
  if (kind === 'particles') {
    const r = freeObj(o, 200);
    for (const k of ['rate', 'life', 'lifeVar', 'seed', 'gravity', 'emitX', 'emitY', 'emitW', 'emitH', 'direction', 'spread', 'speed', 'speedVar', 'size', 'sizeEnd', 'sizeVar', 'opacityStart', 'opacityEnd', 'turbulence', 'turbFreq', 'drag', 'burst', 'spin', 'glow'])
      if (r[k] !== undefined && typeof r[k] === 'number') out[k] = r[k];
    out.rate = numIn(o.rate, 0, 2000, 60);
    out.life = numIn(o.life, 0.05, 30, 2);
    out.particle = PARTICLE_SHAPES.includes(o.particle) ? o.particle : 'circle';
    out.color = color(o.color, '#ffffff');
    out.colorEnd = color(o.colorEnd, '');
    out.randomRotation = Boolean(o.randomRotation);
    out.fit = 'none';
  }
  if (kind === 'camera') {
    for (const k of ['x', 'y', 'poiX', 'poiY']) out[k] = numIn(o[k], -20, 20, 0.5);
    out.z = numIn(o.z, -100000, 100000, -Math.round(p.width * 1.3889));
    out.poiZ = numIn(o.poiZ, -100000, 100000, 0);
    out.zoom = numIn(o.zoom, 10, 100000, Math.round(p.width * 1.3889));
    out.roll = numIn(o.roll, -3600, 3600, 0);
    out.dof = Boolean(o.dof);
    out.focus = numIn(o.focus, 1, 100000, out.zoom);
    out.aperture = numIn(o.aperture, 0, 500, 25);
  }
  if (kind === 'light') {
    out.lightType = LIGHTS.includes(o.lightType) ? o.lightType : 'point';
    out.color = color(o.color, '#ffffff');
    out.intensity = numIn(o.intensity, 0, 10, 1);
    out.x = numIn(o.x, -20, 20, 0.5);
    out.y = numIn(o.y, -20, 20, 0.3);
    out.z = numIn(o.z, -100000, 100000, -600);
    for (const k of ['poiX', 'poiY']) out[k] = numIn(o[k], -20, 20, 0.5);
    out.poiZ = numIn(o.poiZ, -100000, 100000, 0);
    out.cone = numIn(o.cone, 1, 180, 60);
  }
}
// Décale les images clés (couper un clip : la 2e moitié commence plus tard dans l'animation).
function shiftKeys(c, dt) {
  if (!c.keys) return;
  for (const path of Object.keys(c.keys)) c.keys[path] = c.keys[path].map((k) => ({ ...k, t: round(k.t - dt, 4) }));
}

function transition(t, d) {
  if (!t) return d;
  if (typeof t === 'string') t = { type: t };
  const type = TRANSITIONS.includes(t.type) ? t.type : 'none';
  return type === 'none' ? null : { type, duration: numIn(t.duration, 0.05, 5, 0.5) };
}
function normClip(p, c, base = {}) {
  const o = { ...base, ...c };
  const kind = KINDS.includes(o.kind) ? o.kind : base.kind;
  if (!kind) throw err('vdBadClip', `Clip kind must be one of ${KINDS.join(', ')}`);
  const out = { id: base.id || newId(5), kind, track: '', name: clip(o.name, 80) };
  const visual = kind !== 'audio';
  const tr = p.tracks.find((t) => t.id === o.track);
  out.track = tr && (tr.kind === 'audio') === !visual ? tr.id : (p.tracks.find((t) => (t.kind === 'audio') === !visual && (visual ? t.id === (['text', 'camera', 'light', 'null'].includes(kind) ? 'T1' : 'V1') : true)) || p.tracks.find((t) => (t.kind === 'audio') === !visual) || {}).id;
  if (!out.track) throw err('vdNoTrack', 'No track for this clip');
  out.start = round(numIn(o.start, 0, 36000, 0));
  let m = null;
  // Particules : image facultative (sprite de chaque particule).
  if (kind === 'particles' && o.media) {
    m = p.media.find((x) => x.id === o.media && x.kind === 'image');
    if (!m) throw err('vdNoMedia', `Image media "${o.media}" not found in this project`);
    out.media = m.id;
    m = null;
  }
  // Composition imbriquée : un autre projet de l'éditeur dessiné comme un calque.
  if (kind === 'comp') {
    if (!validId(o.comp) || o.comp === p.id || !fs.existsSync(projFile(o.comp))) throw err('vdNoComp', `Project "${o.comp}" not found (use another project id from video_projects)`);
    out.comp = o.comp;
  }
  if (['video', 'image', 'audio'].includes(kind)) {
    m = p.media.find((x) => x.id === o.media);
    if (!m) throw err('vdNoMedia', `Media "${o.media}" not found in this project. Media: ${p.media.map((x) => `${x.id} (${x.kind} ${x.name})`).join(', ') || 'none'}.`);
    if ((kind === 'image') !== (m.kind === 'image') || (kind === 'audio' && m.kind === 'image')) throw err('vdBadClip', `Media ${m.id} is ${m.kind}: use kind "${m.kind === 'image' ? 'image' : m.kind}"`);
    out.media = m.id;
    if (!out.name) out.name = m.name;
  }
  if (kind === 'video' || kind === 'audio') {
    out.in = round(numIn(o.in, 0, 36000, 0));
    out.speed = numIn(o.speed, 0.25, 4, 1);
    out.volume = numIn(o.volume, 0, 2, 1);
    out.fadeIn = numIn(o.fadeIn, 0, 30, 0);
    out.fadeOut = numIn(o.fadeOut, 0, 30, 0);
    out.muted = Boolean(o.muted);
    out.loop = Boolean(o.loop);
  }
  const rest = m && m.duration ? Math.max(0.1, (m.duration - (out.in || 0)) / (out.speed || 1)) : 0;
  out.duration = round(numIn(o.duration, 0.05, 36000, rest && !out.loop ? Math.min(rest, kind === 'audio' ? 36000 : 3600) : kind === 'audio' ? 10 : 5));
  if (rest && !out.loop && out.duration > rest + 0.01) out.duration = round(rest);
  if (visual) {
    out.x = numIn(o.x, -2, 3, 0.5);
    out.y = numIn(o.y, -2, 3, 0.5);
    out.scale = numIn(o.scale, 0.01, 20, 1);
    out.rotation = numIn(o.rotation, -3600, 3600, 0);
    out.opacity = numIn(o.opacity, 0, 1, 1);
    out.fit = FITS.includes(o.fit) ? o.fit : kind === 'text' || kind === 'effect' ? 'none' : 'cover';
    out.filter = typeof o.filter === 'string' && SAFE_FILTER.test(o.filter) ? (FILTERS[o.filter] || o.filter).slice(0, 300) : '';
    out.blend = BLENDS.includes(o.blend) ? o.blend : 'normal';
    out.animation = ANIMATIONS.includes(o.animation) ? o.animation : 'none';
    out.animStrength = numIn(o.animStrength, 0, 5, 1);
    out.transitionIn = transition(o.transitionIn, null);
    out.transitionOut = transition(o.transitionOut, null);
  }
  if (kind === 'text') {
    out.text = clip(o.text, 2000) || 'Text';
    out.font = clip(o.font, 60).replace(/[^\w\s'-]/g, '') || 'Inter';
    out.size = numIn(o.size, 6, 800, Math.round(p.height / 12));
    out.weight = [300, 400, 500, 600, 700, 800, 900].includes(Number(o.weight)) ? Number(o.weight) : 800;
    out.color = color(o.color, '#ffffff');
    out.stroke = color(o.stroke, '');
    out.strokeWidth = numIn(o.strokeWidth, 0, 60, o.stroke ? 6 : 0);
    out.shadow = numIn(o.shadow, 0, 100, 12);
    out.shadowColor = color(o.shadowColor, 'rgba(0,0,0,0.6)');
    out.bg = color(o.bg, '');
    out.align = ['left', 'center', 'right'].includes(o.align) ? o.align : 'center';
    out.textAnim = TEXT_ANIMS.includes(o.textAnim) ? o.textAnim : 'none';
    out.maxWidth = numIn(o.maxWidth, 0.1, 1, 0.9);
    out.lineHeight = numIn(o.lineHeight, 0.6, 3, 1.15);
    out.italic = Boolean(o.italic);
    out.upper = Boolean(o.upper);
  }
  if (kind === 'color') {
    out.color = color(o.color, '#111111');
    out.color2 = color(o.color2, '');
    out.angle = numIn(o.angle, -360, 360, 90);
    out.gradType = o.gradType === 'radial' ? 'radial' : 'linear';
    out.fit = 'fill';
  }
  if (kind === 'effect') {
    out.code = clip(o.code, 20000);
    out.params = o.params && typeof o.params === 'object' && !Array.isArray(o.params) ? JSON.parse(JSON.stringify(o.params).slice(0, 4000)) : {};
  }
  motionFields(p, o, out, kind);
  return out;
}

// Fin de la dernière vidéo / du dernier son sur une piste (pour poser un clip « à la suite »).
const trackEnd = (p, track) => round(p.clips.filter((c) => c.track === track).reduce((m, c) => Math.max(m, c.start + c.duration), 0));

// Modifications de la timeline (interface et Claude) : une liste d'opérations, appliquées dans l'ordre.
function edit(id, ops, baseRev) {
  const p = load(id);
  if (baseRev !== undefined && baseRev !== null && Number(baseRev) !== p.rev) throw err('vdChanged', 'The project changed meanwhile (reload it)', 409);
  if (!Array.isArray(ops) || !ops.length) throw err('vdNoOps', 'Give a list of operations (ops)');
  if (ops.length > 300) throw err('vdNoOps', 'At most 300 operations at once');
  const done = [];
  for (const o of ops) done.push(applyOp(p, o || {}));
  save(p);
  return { project: p, done };
}

function applyOp(p, o) {
  const c = o.id && p.clips.find((x) => x.id === o.id);
  const need = () => { if (!c) throw err('vdNoClip', `Clip "${o.id}" not found. Clips: ${p.clips.map((x) => x.id).join(', ') || 'none'}.`); return c; };
  switch (o.op) {
    case 'add': {
      const raw = o.clip || {};
      const n = normClip(p, { ...raw, start: raw.start ?? 0 });
      if (raw.start === undefined || raw.start === 'end') n.start = trackEnd(p, n.track);
      p.clips.push(n);
      return { op: 'add', id: n.id, track: n.track, start: n.start, duration: n.duration };
    }
    case 'update': {
      const cur = need();
      const n = normClip(p, o.set || {}, cur);
      for (const k of ['keys', 'expr', 'loops']) delete cur[k];
      Object.assign(cur, n);
      return { op: 'update', id: cur.id };
    }
    case 'remove': {
      need();
      p.clips = p.clips.filter((x) => x.id !== o.id);
      return { op: 'remove', id: o.id };
    }
    case 'move': {
      const cur = need();
      Object.assign(cur, normClip(p, { start: o.start ?? cur.start, track: o.track ?? cur.track }, cur));
      return { op: 'move', id: cur.id, start: cur.start, track: cur.track };
    }
    case 'split': {
      const cur = need();
      const at = Number(o.at);
      if (!(at > cur.start + 0.05 && at < cur.start + cur.duration - 0.05)) throw err('vdSplit', 'Split time must be inside the clip');
      const left = at - cur.start;
      const b = { ...JSON.parse(JSON.stringify(cur)), id: newId(5), start: round(at), duration: round(cur.duration - left), transitionIn: null };
      if (b.in !== undefined) b.in = round(b.in + left * (b.speed || 1));
      cur.duration = round(left);
      cur.transitionOut = null;
      if (cur.fadeOut !== undefined) { b.fadeIn = 0; cur.fadeOut = 0; }
      shiftKeys(b, left);
      p.clips.push(b);
      return { op: 'split', id: cur.id, newId: b.id };
    }
    case 'duplicate': {
      const cur = need();
      const b = { ...JSON.parse(JSON.stringify(cur)), id: newId(5), start: round(o.start ?? cur.start + cur.duration) };
      p.clips.push(b);
      return { op: 'duplicate', id: b.id };
    }
    // Transition entre deux clips d'une même piste : B recouvre la fin de A (les clips suivants reculent d'autant).
    case 'transition': {
      const a = p.clips.find((x) => x.id === o.from);
      const b = p.clips.find((x) => x.id === o.to);
      if (!a || !b) throw err('vdNoClip', 'Transition needs two clip ids (from, to)');
      const tr = transition({ type: o.type || 'fade', duration: o.duration }, null);
      const d = tr ? Math.min(tr.duration, a.duration / 2, b.duration / 2) : 0;
      const target = round(a.start + a.duration - d);
      const shift = round(b.start - target);
      if (b.track !== a.track) b.start = target;
      else if (shift > 0) {
        const from = b.start - 0.001;
        for (const x of p.clips) if (x.track === b.track && x.start >= from) x.start = round(x.start - shift);
      }
      b.transitionIn = tr ? { ...tr, duration: round(d) } : null;
      return { op: 'transition', from: a.id, to: b.id, start: b.start };
    }
    case 'project': {
      const s = o.set || {};
      if (s.name !== undefined) p.name = clip(s.name, 80).trim() || p.name;
      if (s.format && FORMATS[s.format]) [p.width, p.height] = FORMATS[s.format];
      if (s.width) p.width = Math.round(numIn(s.width, 144, 3840, p.width) / 2) * 2;
      if (s.height) p.height = Math.round(numIn(s.height, 144, 3840, p.height) / 2) * 2;
      if ([24, 25, 30, 50, 60].includes(Number(s.fps))) p.fps = Number(s.fps);
      if (s.background) p.background = color(s.background, p.background);
      return { op: 'project' };
    }
    case 'add_track': {
      const kind = o.kind === 'audio' ? 'audio' : 'video';
      const pre = kind === 'audio' ? 'A' : 'V';
      let n = 1;
      while (p.tracks.some((t) => t.id === pre + n)) n++;
      const t = { id: pre + n, kind, name: clip(o.name, 40) || (kind === 'audio' ? 'Audio ' : 'Layer ') + n };
      // Une piste vidéo ajoutée va au-dessus des autres (en haut de la liste) ; une piste son, en bas.
      if (kind === 'video') p.tracks.unshift(t); else p.tracks.push(t);
      return { op: 'add_track', id: t.id };
    }
    case 'track': {
      const t = p.tracks.find((x) => x.id === o.id);
      if (!t) throw err('vdNoTrack', 'Track not found');
      if (o.name !== undefined) t.name = clip(o.name, 40);
      for (const k of ['hidden', 'muted', 'locked']) if (o[k] !== undefined) t[k] = Boolean(o[k]);
      return { op: 'track', id: t.id };
    }
    case 'remove_track': {
      if (p.tracks.length <= 1) throw err('vdNoTrack', 'Keep at least one track');
      p.tracks = p.tracks.filter((x) => x.id !== o.id);
      p.clips = p.clips.filter((x) => x.track !== o.id);
      return { op: 'remove_track', id: o.id };
    }
    case 'reorder_tracks': {
      const ids = Array.isArray(o.ids) ? o.ids : Array.isArray(o.order) ? o.order : [];
      p.tracks.sort((a, b) => (ids.indexOf(a.id) + 1 || 999) - (ids.indexOf(b.id) + 1 || 999));
      return { op: 'reorder_tracks' };
    }
    case 'remove_media': {
      const m = p.media.find((x) => x.id === o.media);
      if (!m) throw err('vdNoMedia', 'Media not found');
      p.media = p.media.filter((x) => x !== m);
      p.clips = p.clips.filter((x) => x.media !== m.id);
      fs.rmSync(path.join(mediaDir(p.id), m.file), { force: true });
      return { op: 'remove_media', media: m.id };
    }
    case 'media': {
      // Infos lues par l'interface (durée, taille) quand le serveur n'a pas su les lire.
      const m = p.media.find((x) => x.id === o.media);
      if (!m) throw err('vdNoMedia', 'Media not found');
      if (o.duration !== undefined) m.duration = round(numIn(o.duration, 0, 360000, m.duration || 0));
      if (o.width) m.width = Math.round(numIn(o.width, 1, 20000, 0));
      if (o.height) m.height = Math.round(numIn(o.height, 1, 20000, 0));
      if (o.name) m.name = clip(o.name, 80);
      // Enveloppe du son (niveau 0-100, 20 valeurs par seconde) : forme d'onde et expression audio().
      if (Array.isArray(o.env)) m.env = o.env.slice(0, 20 * 3600).map((x) => Math.round(numIn(x, 0, 100, 0)));
      // Clips posés avec une durée devinée : raccourcis à la vraie longueur du fichier.
      if (m.duration) for (const c of p.clips) if (c.media === m.id && !c.loop) c.duration = round(Math.max(0.1, Math.min(c.duration, (m.duration - (c.in || 0)) / (c.speed || 1))));
      return { op: 'media', media: m.id };
    }
    // Images clés et expressions d'une propriété (path : « opacity », « fx.0.amount », « masks.0.points »…).
    case 'key': {
      const cur = need();
      const path = String(o.path || '');
      if (!PROP_PATH.test(path)) throw err('vdBadKey', `Bad property path "${path}"`);
      const keys = JSON.parse(JSON.stringify(cur.keys || {}));
      const expr = { ...(cur.expr || {}) };
      const loops = { ...(cur.loops || {}) };
      if (o.keys !== undefined) { if (o.keys) keys[path] = o.keys; else delete keys[path]; }
      if (o.t !== undefined) {
        const t = round(Number(o.t) || 0, 4);
        const list = (keys[path] || []).filter((k) => Math.abs(k.t - t) > 0.0005);
        if (!o.remove) list.push({ t, v: o.v, e: o.e });
        keys[path] = list;
        if (!list.length) delete keys[path];
      }
      if (o.expr !== undefined) { if (o.expr) expr[path] = o.expr; else delete expr[path]; }
      if (o.loop !== undefined) { if (o.loop) loops[path] = o.loop; else delete loops[path]; }
      const n = normClip(p, { keys, expr, loops }, cur);
      for (const k of ['keys', 'expr', 'loops']) delete cur[k];
      Object.assign(cur, n);
      return { op: 'key', id: cur.id, path, keys: (cur.keys && cur.keys[path] || []).length };
    }
    case 'clear': {
      p.clips = [];
      return { op: 'clear' };
    }
    default:
      throw err('vdBadOp', `Unknown operation "${o.op}"`);
  }
}

// ---------- Médias ----------
const KIND_OF_EXT = {
  '.mp4': 'video', '.webm': 'video', '.mov': 'video', '.m4v': 'video', '.mkv': 'video',
  '.mp3': 'audio', '.wav': 'audio', '.ogg': 'audio', '.oga': 'audio', '.m4a': 'audio', '.aac': 'audio', '.flac': 'audio', '.opus': 'audio',
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image', '.svg': 'image', '.bmp': 'image',
};
const EXT_OF_TYPE = { 'video/mp4': '.mp4', 'video/webm': '.webm', 'video/quicktime': '.mov', 'audio/mpeg': '.mp3', 'audio/mp3': '.mp3', 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/wave': '.wav', 'audio/ogg': '.ogg', 'audio/mp4': '.m4a', 'audio/x-m4a': '.m4a', 'audio/aac': '.aac', 'audio/flac': '.flac', 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg' };

function addMedia(p, buf, name, source) {
  let ext = path.extname(String(name || '')).toLowerCase();
  if (!KIND_OF_EXT[ext]) ext = sniffExt(buf) || ext;
  const kind = KIND_OF_EXT[ext];
  if (!kind) throw err('vdBadFile', 'Unsupported file: use a video (mp4, webm, mov), a sound (mp3, wav, ogg, m4a) or an image (png, jpg, gif, webp, svg)');
  if (buf.length > MAX_FILE) throw err('tooBig', 'File too large (1 GB max)');
  const id = newId(5);
  const base = fileName(path.basename(String(name || 'media'), path.extname(String(name || '')))).slice(0, 50);
  const file = `${id}-${base}${ext}`;
  fs.mkdirSync(mediaDir(p.id), { recursive: true });
  fs.writeFileSync(path.join(mediaDir(p.id), file), buf);
  const info = probe(buf, ext);
  const m = {
    id, kind, name: clip(path.basename(String(name || file), ext) || file, 80), file, url: `/media/video/${p.id}/${file}`, size: buf.length,
    ...(info.duration && { duration: round(info.duration) }), ...(info.width && { width: info.width, height: info.height }),
    ...(kind === 'image' && !info.duration && { duration: 0 }), addedAt: now(),
    ...(source && { source: { site: clip(source.site, 40), page: clip(source.page, 500), author: clip(source.author, 120), license: clip(source.license, 200), title: clip(source.title, 200) } }),
  };
  p.media.push(m);
  return m;
}

function sniffExt(b) {
  const s = (i, n) => b.slice(i, i + n).toString('latin1');
  if (s(4, 4) === 'ftyp') return /^M4A|^M4B/.test(s(8, 4)) ? '.m4a' : /^qt/.test(s(8, 4)) ? '.mov' : '.mp4';
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return '.webm';
  if (s(0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return '.mp3';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WAVE') return '.wav';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return '.webp';
  if (s(0, 4) === 'OggS') return '.ogg';
  if (s(0, 4) === 'fLaC') return '.flac';
  if (b[0] === 0x89 && s(1, 3) === 'PNG') return '.png';
  if (b[0] === 0xff && b[1] === 0xd8) return '.jpg';
  if (s(0, 3) === 'GIF') return '.gif';
  if (/<svg[\s>]/i.test(s(0, 400))) return '.svg';
  return '';
}

// Durée et taille lues dans l'en-tête du fichier (MP4/MOV/M4A, WAV, MP3, PNG, JPEG, GIF, WebP).
// WebM : l'interface le lit à l'ouverture du projet (op « media »).
function probe(b, ext) {
  try {
    if (['.mp4', '.mov', '.m4v', '.m4a'].includes(ext)) return probeMp4(b);
    if (ext === '.wav') return probeWav(b);
    if (ext === '.mp3') return probeMp3(b);
    if (ext === '.png') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    if (ext === '.gif') return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    if (ext === '.jpg' || ext === '.jpeg') return probeJpeg(b);
    if (ext === '.webp') return probeWebp(b);
    if (ext === '.ogg' || ext === '.opus') return probeOgg(b);
  } catch {}
  return {};
}
// OGG (Vorbis ou Opus) : position de la dernière page / fréquence.
function probeOgg(b) {
  const v = b.indexOf('\x01vorbis');
  const rate = v >= 0 ? b.readUInt32LE(v + 12) : b.indexOf('OpusHead') >= 0 ? 48000 : 0;
  const last = b.lastIndexOf('OggS');
  if (!rate || last < 0) return {};
  const gran = Number(b.readBigUInt64LE(last + 6));
  return gran > 0 ? { duration: gran / rate } : {};
}
function boxes(b, start, end, cb) {
  let i = start;
  while (i + 8 <= end) {
    let size = b.readUInt32BE(i);
    const type = b.toString('latin1', i + 4, i + 8);
    let head = 8;
    if (size === 1) { size = Number(b.readBigUInt64BE(i + 8)); head = 16; } else if (size === 0) size = end - i;
    if (size < head) break;
    if (cb(type, i + head, Math.min(end, i + size)) === false) return;
    i += size;
  }
}
function probeMp4(b) {
  const out = {};
  boxes(b, 0, b.length, (type, s, e) => {
    if (type !== 'moov') return;
    boxes(b, s, e, (t2, s2, e2) => {
      if (t2 === 'mvhd') {
        const v = b[s2];
        const ts = v === 1 ? b.readUInt32BE(s2 + 20) : b.readUInt32BE(s2 + 12);
        const du = v === 1 ? Number(b.readBigUInt64BE(s2 + 24)) : b.readUInt32BE(s2 + 16);
        if (ts) out.duration = du / ts;
      }
      if (t2 === 'trak') {
        boxes(b, s2, e2, (t3, s3) => {
          if (t3 !== 'tkhd') return;
          const off = b[s3] === 1 ? 88 : 76;
          const w = b.readUInt32BE(s3 + off) / 65536;
          const h = b.readUInt32BE(s3 + off + 4) / 65536;
          if (w > (out.width || 0)) { out.width = Math.round(w); out.height = Math.round(h); }
        });
      }
    });
    return false;
  });
  return out;
}
function probeWav(b) {
  let rate = 0;
  let i = 12;
  while (i + 8 <= b.length) {
    const id = b.toString('latin1', i, i + 4);
    const size = b.readUInt32LE(i + 4);
    if (id === 'fmt ') rate = b.readUInt32LE(i + 16);
    if (id === 'data' && rate) return { duration: Math.min(size, b.length - i - 8) / rate };
    i += 8 + size + (size % 2);
  }
  return {};
}
function probeMp3(b) {
  let i = 0;
  if (b.toString('latin1', 0, 3) === 'ID3') i = 10 + ((b[6] & 0x7f) << 21 | (b[7] & 0x7f) << 14 | (b[8] & 0x7f) << 7 | (b[9] & 0x7f));
  while (i < b.length - 4 && !(b[i] === 0xff && (b[i + 1] & 0xe0) === 0xe0)) i++;
  if (i >= b.length - 4) return {};
  const ver = (b[i + 1] >> 3) & 3; // 3 = MPEG1, 2 = MPEG2, 0 = MPEG2.5
  const layer = (b[i + 1] >> 1) & 3; // 1 = Layer III
  const bi = b[i + 2] >> 4;
  const si = (b[i + 2] >> 2) & 3;
  const RATES = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  const BR1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
  const BR2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
  const sr = (RATES[ver] || [])[si];
  const kbps = (ver === 3 ? BR1 : BR2)[bi];
  if (!sr || !kbps || layer !== 1) return {};
  const spf = ver === 3 ? 1152 : 576;
  const mono = (b[i + 3] >> 6) === 3;
  const side = ver === 3 ? (mono ? 17 : 32) : (mono ? 9 : 17);
  const x = i + 4 + side;
  const tag = b.toString('latin1', x, x + 4);
  if ((tag === 'Xing' || tag === 'Info') && (b.readUInt32BE(x + 4) & 1)) return { duration: b.readUInt32BE(x + 8) * spf / sr };
  if (b.toString('latin1', i + 36, i + 40) === 'VBRI') return { duration: b.readUInt32BE(i + 36 + 14) * spf / sr };
  return { duration: (b.length - i) * 8 / (kbps * 1000) };
}
function probeJpeg(b) {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
    i += 2 + b.readUInt16BE(i + 2);
  }
  return {};
}
function probeWebp(b) {
  const t = b.toString('latin1', 12, 16);
  if (t === 'VP8X') return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
  if (t === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
  if (t === 'VP8L') { const n = b.readUInt32LE(21); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 }; }
  return {};
}

// Import d'un fichier : envoyé par l'interface, chemin sur ce PC (Claude, sorties Python…) ou lien internet.
async function importMedia(id, { buf, name, filePath, url, source }) {
  const p = load(id);
  if (filePath) {
    const f = path.resolve(String(filePath));
    let st;
    try { st = fs.statSync(f); } catch { throw err('vdNoFile', `File not found: ${f}`, 404); }
    if (!st.isFile()) throw err('vdNoFile', `Not a file: ${f}`);
    if (st.size > MAX_FILE) throw err('tooBig', 'File too large (1 GB max)');
    buf = fs.readFileSync(f);
    name = name || path.basename(f);
  } else if (url) {
    const r = await safeDownload(url);
    buf = r.buf;
    name = name || r.name;
  }
  if (!buf || !buf.length) throw err('vdBadFile', 'Empty file');
  const m = addMedia(p, buf, name, source);
  save(p);
  return { media: m, rev: p.rev };
}

// Téléchargement prudent : http(s) seulement, jamais vers ce PC ou le réseau local (même après une redirection).
function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const s = ip.toLowerCase();
  return s === '::1' || s === '::' || s.startsWith('fc') || s.startsWith('fd') || s.startsWith('fe80') || (s.startsWith('::ffff:') && privateIp(s.slice(7)));
}
async function checkHost(u) {
  if (!/^https?:$/.test(u.protocol)) throw err('vdBadUrl', 'Only http(s) links');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(host)) throw err('vdBadUrl', 'Local addresses are not allowed');
  const addrs = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (!addrs.length) throw err('vdBadUrl', `Cannot reach ${host}`);
  if (addrs.some((a) => privateIp(a.address))) throw err('vdBadUrl', 'Local addresses are not allowed');
}
async function safeDownload(link, headers = {}) {
  let u;
  try { u = new URL(String(link)); } catch { throw err('vdBadUrl', 'Invalid link'); }
  for (let hop = 0; hop < 6; hop++) {
    await checkHost(u);
    let r;
    try { r = await fetch(u, { redirect: 'manual', headers: { 'User-Agent': 'RovexHub/2 (video editor)', ...headers }, signal: AbortSignal.timeout(180e3) }); } catch (e) { throw err('vdDownload', `Download failed: ${e.message}`); }
    if (r.status >= 300 && r.status < 400 && r.headers.get('location')) { u = new URL(r.headers.get('location'), u); continue; }
    if (!r.ok) throw err('vdDownload', `Download failed (HTTP ${r.status})`);
    if (Number(r.headers.get('content-length')) > MAX_FILE) throw err('tooBig', 'File too large (1 GB max)');
    const buf = Buffer.from(await r.arrayBuffer());
    const type = (r.headers.get('content-type') || '').split(';')[0].trim();
    let name = decodeURIComponent(path.basename(u.pathname)) || 'media';
    if (!KIND_OF_EXT[path.extname(name).toLowerCase()] && EXT_OF_TYPE[type]) name += EXT_OF_TYPE[type];
    return { buf, name, type };
  }
  throw err('vdDownload', 'Too many redirects');
}

// ---------- Exports ----------
function saveExport(id, buf, ext, meta = {}) {
  const p = load(id);
  const e = ext === 'webm' ? 'webm' : 'mp4';
  if (!buf || buf.length < 100) throw err('vdExportEmpty', 'The export is empty');
  const dir = path.join(mediaDir(p.id), 'exports');
  fs.mkdirSync(dir, { recursive: true });
  const file = `${fileName(p.name)}-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.${e}`;
  fs.writeFileSync(path.join(dir, file), buf);
  const x = { file, path: path.join(dir, file), url: `/media/video/${p.id}/exports/${file}`, size: buf.length, format: e, duration: round(numIn(meta.duration, 0.05, 36000, p.duration), 2), width: Math.round(numIn(meta.width, 16, 8000, p.width)), height: Math.round(numIn(meta.height, 16, 8000, p.height)), fps: Math.round(numIn(meta.fps, 1, 120, p.fps)), at: now() };
  p.exports = [x, ...(p.exports || [])].slice(0, 30);
  save(p);
  return x;
}
const exportPath = (id, file) => {
  const p = load(id);
  const x = (p.exports || []).find((e) => e.file === path.basename(String(file || '')));
  return x && fs.existsSync(path.join(mediaDir(p.id), 'exports', x.file)) ? path.join(mediaDir(p.id), 'exports', x.file) : null;
};

// ---------- Rendus demandés par Claude (pris par la fenêtre de l'app) ----------
const jobs = new Map();
const jobWaiters = new Map();
function addJob(kind, project, opts = {}) {
  const j = { id: newId(6), kind, project, opts, status: 'queued', progress: 0, createdAt: Date.now() };
  jobs.set(j.id, j);
  for (const [id, x] of jobs) if (Date.now() - x.createdAt > 3600e3) jobs.delete(id);
  return j;
}
// L'app demande s'il y a un rendu à faire (une seule fenêtre le prend).
function nextJob() {
  const j = [...jobs.values()].find((x) => x.status === 'queued' || (x.status === 'running' && Date.now() - x.beat > 30e3));
  if (!j) return { job: null };
  j.status = 'running';
  j.beat = Date.now();
  return { job: { id: j.id, kind: j.kind, project: j.project, opts: j.opts } };
}
function jobProgress(id, progress) {
  const j = jobs.get(id);
  if (!j) throw err('notFound', 'Job not found', 404);
  j.beat = Date.now();
  j.progress = numIn(progress, 0, 1, j.progress);
  return { ok: true, cancel: j.status === 'cancelled' };
}
function jobDone(id, result, error) {
  const j = jobs.get(id);
  if (!j) throw err('notFound', 'Job not found', 404);
  j.status = error ? 'error' : 'done';
  j.result = result;
  j.error = error ? clip(error, 500) : undefined;
  j.progress = 1;
  (jobWaiters.get(id) || []).forEach((f) => f());
  jobWaiters.delete(id);
  return { ok: true };
}
function jobView(j) {
  return { id: j.id, kind: j.kind, status: j.status, progress: round(j.progress, 2), ...(j.error && { error: j.error }), ...(j.status === 'done' && j.kind === 'export' && { export: j.result }) };
}
// Attend la fin d'un rendu (au plus ms) ; sinon renvoie l'état courant.
function waitJob(id, ms) {
  const j = jobs.get(id);
  if (!j) return Promise.reject(err('notFound', 'Job not found', 404));
  if (j.status === 'done' || j.status === 'error') return Promise.resolve(j);
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(j), ms);
    jobWaiters.set(id, [...(jobWaiters.get(id) || []), () => { clearTimeout(t); resolve(j); }]);
  });
}
const getJob = (id) => { const j = jobs.get(String(id)); if (!j) throw err('notFound', 'Job not found (rendering jobs are kept 1 hour)', 404); return j; };

// ---------- Banques de médias ----------
const SOURCES = {
  openverse: { name: 'Openverse', kinds: ['music', 'sfx', 'image'], key: false, site: 'https://openverse.org' },
  pixabay: { name: 'Pixabay', kinds: ['video', 'image'], key: true, site: 'https://pixabay.com/api/docs/' },
  pexels: { name: 'Pexels', kinds: ['video', 'image'], key: true, site: 'https://www.pexels.com/api/' },
  freesound: { name: 'Freesound', kinds: ['sfx', 'music'], key: true, site: 'https://freesound.org/apiv2/apply/' },
  jamendo: { name: 'Jamendo', kinds: ['music'], key: true, site: 'https://devportal.jamendo.com/' },
};
// Sites utiles à ouvrir dans le navigateur (téléchargement à la main puis glisser dans l'éditeur).
const SITES = [
  ['Pixabay Music', 'https://pixabay.com/music/'], ['Pixabay Sound Effects', 'https://pixabay.com/sound-effects/'], ['Pixabay Videos', 'https://pixabay.com/videos/'],
  ['Mixkit', 'https://mixkit.co/'], ['Pexels Videos', 'https://www.pexels.com/videos/'], ['Coverr', 'https://coverr.co/'], ['Videvo', 'https://www.videvo.net/'],
  ['YouTube Audio Library', 'https://studio.youtube.com/channel/UC/music'], ['Free Music Archive', 'https://freemusicarchive.org/'], ['Freesound', 'https://freesound.org/'],
  ['Zapsplat', 'https://www.zapsplat.com/'], ['Uppbeat', 'https://uppbeat.io/'], ['Unsplash', 'https://unsplash.com/'], ['Google Fonts', 'https://fonts.google.com/'],
];
const keys = () => readJson(KEYS_FILE, {});
function keysView() {
  const k = keys();
  return { sources: Object.entries(SOURCES).map(([id, s]) => ({ id, name: s.name, kinds: s.kinds, needsKey: s.key, hasKey: !s.key || Boolean(k[id]), site: s.site })), sites: SITES.map(([name, url]) => ({ name, url })) };
}
function setKeys(b) {
  const k = keys();
  for (const id of Object.keys(SOURCES)) {
    if (b[id] === undefined) continue;
    const v = String(b[id] || '').trim();
    if (v && !/^[\w.-]{6,200}$/.test(v)) throw err('vdKeyBad', `This does not look like a ${SOURCES[id].name} key`);
    if (v) k[id] = v; else delete k[id];
  }
  writeJson(KEYS_FILE, k);
  return keysView();
}

// Derniers résultats de recherche, retrouvés par leur id pour l'import (« pixabay-video:123 »).
const found = new Map();
function remember(items) {
  for (const it of items) { found.delete(it.id); found.set(it.id, it); }
  while (found.size > 800) found.delete(found.keys().next().value);
  return items;
}

async function getJson(url, headers = {}) {
  let r;
  try { r = await fetch(url, { headers: { 'User-Agent': 'RovexHub/2 (video editor)', Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(20e3) }); } catch (e) { throw err('vdSourceDown', `Cannot reach ${new URL(url).hostname}`); }
  if (r.status === 401 || r.status === 403) throw err('vdSourceKey', `${new URL(url).hostname} refused the key (check it in the video editor)`, 401);
  if (r.status === 429) throw err('vdSourceBusy', `${new URL(url).hostname}: too many searches, wait a minute`, 429);
  if (!r.ok) throw err('vdSourceDown', `${new URL(url).hostname} error ${r.status}`, 502);
  return r.json();
}

// Recherche dans une banque. kind : music, sfx, video, image. Résultats au même format pour toutes les banques.
async function search({ source = '', kind = 'video', query = '', page = 1 } = {}) {
  const q = clip(query, 100).trim();
  if (!q) throw err('vdNoQuery', 'Type what you are looking for');
  const k = keys();
  const kinds = ['music', 'sfx', 'video', 'image'];
  if (!kinds.includes(kind)) kind = 'video';
  const order = source ? [source] : Object.keys(SOURCES).filter((s) => SOURCES[s].kinds.includes(kind) && (!SOURCES[s].key || k[s]));
  if (!order.length) throw err('vdNoSource', `No library for ${kind} yet: add a free key (Pixabay or Pexels for videos) in the video editor's Libraries panel`);
  const pg = Math.max(1, Math.min(20, Number(page) || 1));
  const results = [];
  const errors = [];
  await Promise.all(order.map(async (s) => {
    try {
      if (!SOURCES[s]) throw err('vdNoSource', `Unknown library ${s}`);
      if (SOURCES[s].key && !k[s]) throw err('vdSourceKey', `Add your free ${SOURCES[s].name} key first`);
      if (!SOURCES[s].kinds.includes(kind)) return;
      results.push(...await SEARCH[s](q, kind, pg, k[s]));
    } catch (e) { errors.push({ source: s, error: e.message }); }
  }));
  if (!results.length && errors.length) throw err(errors[0].error.includes('key') ? 'vdSourceKey' : 'vdSourceDown', errors.map((e) => e.error).join(' · '));
  return { kind, query: q, page: pg, results: remember(results), ...(errors.length && { errors }) };
}

const SEARCH = {
  async openverse(q, kind, page) {
    if (kind === 'image') {
      const j = await getJson(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=20&page=${page}`);
      return (j.results || []).map((r) => ({ id: `openverse-image:${r.id}`, source: 'openverse', kind: 'image', title: r.title || q, author: r.creator || '', license: `CC ${String(r.license || '').toUpperCase()} ${r.license_version || ''}`.trim(), thumb: r.thumbnail || r.url, preview: r.url, download: r.url, page: r.foreign_landing_url || '', width: r.width, height: r.height }));
    }
    const cat = kind === 'sfx' ? '&category=sound_effect' : '&category=music';
    const j = await getJson(`https://api.openverse.org/v1/audio/?q=${encodeURIComponent(q)}&page_size=20&page=${page}${cat}`);
    return (j.results || []).filter((r) => r.url).map((r) => ({ id: `openverse-audio:${r.id}`, source: 'openverse', kind, title: r.title || q, author: r.creator || '', license: `CC ${String(r.license || '').toUpperCase()} ${r.license_version || ''}`.trim(), duration: r.duration ? r.duration / 1000 : undefined, thumb: r.thumbnail || '', preview: r.url, download: r.url, page: r.foreign_landing_url || '' }));
  },
  async pixabay(q, kind, page, key) {
    if (kind === 'video') {
      const j = await getJson(`https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&per_page=20&page=${page}&safesearch=true`);
      return (j.hits || []).map((h) => {
        const v = h.videos || {};
        const best = v.large && v.large.url ? v.large : v.medium && v.medium.url ? v.medium : v.small || {};
        return { id: `pixabay-video:${h.id}`, source: 'pixabay', kind: 'video', title: h.tags || q, author: h.user || '', license: 'Pixabay Content License', duration: h.duration, thumb: (v.medium && v.medium.thumbnail) || (v.small && v.small.thumbnail) || '', preview: (v.tiny && v.tiny.url) || (v.small && v.small.url) || best.url, download: best.url, page: h.pageURL, width: best.width, height: best.height };
      });
    }
    const j = await getJson(`https://pixabay.com/api/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(q)}&per_page=20&page=${page}&safesearch=true&image_type=all`);
    return (j.hits || []).map((h) => ({ id: `pixabay-image:${h.id}`, source: 'pixabay', kind: 'image', title: h.tags || q, author: h.user || '', license: 'Pixabay Content License', thumb: h.webformatURL || h.previewURL, preview: h.webformatURL, download: h.largeImageURL || h.webformatURL, page: h.pageURL, width: h.imageWidth, height: h.imageHeight }));
  },
  async pexels(q, kind, page, key) {
    const h = { Authorization: key };
    if (kind === 'video') {
      const j = await getJson(`https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=20&page=${page}`, h);
      return (j.videos || []).map((v) => {
        const files = (v.video_files || []).filter((f) => f.file_type === 'video/mp4' && f.link).sort((a, b) => (b.width || 0) - (a.width || 0));
        const best = files.find((f) => (f.width || 0) <= 1920) || files[0] || {};
        const small = files.slice().reverse().find((f) => (f.width || 0) >= 480) || best;
        return { id: `pexels-video:${v.id}`, source: 'pexels', kind: 'video', title: (v.url || '').split('/').filter(Boolean).pop()?.replace(/-\d+$/, '').replace(/-/g, ' ') || q, author: (v.user && v.user.name) || '', license: 'Pexels License', duration: v.duration, thumb: v.image, preview: small.link, download: best.link, page: v.url, width: best.width, height: best.height };
      });
    }
    const j = await getJson(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=20&page=${page}`, h);
    return (j.photos || []).map((p) => ({ id: `pexels-image:${p.id}`, source: 'pexels', kind: 'image', title: p.alt || q, author: p.photographer || '', license: 'Pexels License', thumb: p.src && p.src.medium, preview: p.src && p.src.large, download: p.src && (p.src.large2x || p.src.original), page: p.url, width: p.width, height: p.height }));
  },
  async freesound(q, kind, page, key) {
    const filter = kind === 'music' ? '&filter=duration:[30 TO 600]' : '&filter=duration:[0 TO 30]';
    const j = await getJson(`https://freesound.org/apiv2/search/text/?query=${encodeURIComponent(q)}&page=${page}&page_size=20&fields=id,name,username,license,duration,previews,images,url${filter}&token=${encodeURIComponent(key)}`);
    return (j.results || []).map((r) => {
      const pv = r.previews || {};
      return { id: `freesound-audio:${r.id}`, source: 'freesound', kind, title: r.name, author: r.username || '', license: String(r.license || '').replace(/^https?:\/\/creativecommons\.org\/(licenses|publicdomain)\//, 'CC ').replace(/\/$/, ''), duration: r.duration, thumb: r.images && (r.images.waveform_m || r.images.spectral_m) || '', preview: pv['preview-lq-mp3'] || pv['preview-hq-mp3'], download: pv['preview-hq-mp3'] || pv['preview-lq-mp3'], page: r.url };
    });
  },
  async jamendo(q, kind, page, key) {
    const j = await getJson(`https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(key)}&format=json&limit=20&offset=${(page - 1) * 20}&search=${encodeURIComponent(q)}&audioformat=mp32&include=licenses`);
    return (j.results || []).filter((r) => r.audio).map((r) => ({ id: `jamendo-audio:${r.id}`, source: 'jamendo', kind: 'music', title: r.name, author: r.artist_name || '', license: r.license_ccurl ? r.license_ccurl.replace(/^https?:\/\/creativecommons\.org\/licenses\//, 'CC ').replace(/\/$/, '') : 'Jamendo', duration: r.duration, thumb: r.image || r.album_image || '', preview: r.audio, download: (r.audiodownload_allowed !== false && r.audiodownload) || r.audio, page: r.shareurl || '' }));
  },
};

// Import d'un résultat de recherche dans un projet (le fichier est téléchargé sur ce PC).
async function importFound(id, resultId) {
  const r = found.get(String(resultId));
  if (!r) throw err('vdNoResult', `Search result "${resultId}" not found: search again (results are kept for this session)`, 404);
  if (!r.download) throw err('vdDownload', 'This result has no downloadable file');
  const ext = path.extname(new URL(r.download).pathname).toLowerCase();
  const name = `${fileName(r.title).slice(0, 40)}${KIND_OF_EXT[ext] ? ext : ''}`;
  const { buf, type } = await safeDownload(r.download);
  return importMedia(id, { buf, name: KIND_OF_EXT[ext] ? name : name + (EXT_OF_TYPE[type] || ''), source: { site: SOURCES[r.source].name, page: r.page, author: r.author, license: r.license, title: r.title } });
}

module.exports = {
  list, create, load, find, remove, edit, importMedia, importFound, saveExport, exportPath, search, keysView, setKeys, cover,
  addJob, nextJob, jobProgress, jobDone, jobView, waitJob, getJob, durationOf, mediaDir,
  FORMATS, TRANSITIONS, ANIMATIONS, TEXT_ANIMS, BLENDS, FILTERS, KINDS, SOURCES, FX_TYPES, EASES,
};

// ---------- Référence motion design pour Claude (outil video_reference) ----------
const EXPORT_PRESETS = {
  'youtube-1080': { w: 1920, h: 1080, fps: 30, mbps: 16 }, 'youtube-1080-60': { w: 1920, h: 1080, fps: 60, mbps: 24 }, 'youtube-4k': { w: 3840, h: 2160, fps: 30, mbps: 45 },
  tiktok: { w: 1080, h: 1920, fps: 30, mbps: 14 }, reels: { w: 1080, h: 1920, fps: 30, mbps: 12 }, shorts: { w: 1080, h: 1920, fps: 60, mbps: 16 },
  'instagram-square': { w: 1080, h: 1080, fps: 30, mbps: 10 }, 'instagram-portrait': { w: 1080, h: 1350, fps: 30, mbps: 10 }, x: { w: 1280, h: 720, fps: 30, mbps: 8 }, discord: { w: 1280, h: 720, fps: 30, mbps: 4 },
};
function motionReference(topic = '') {
  const parts = {
    keyframes: `KEYFRAMES (like After Effects). Any numeric/color/array setting can be animated: clip.keys = { "<path>": [{t, v, e}] } with t in seconds from the clip start, v the value, e the ease of the segment that STARTS at this key: ${EASES.join(', ')} or a cubic-bezier [x1,y1,x2,y2] (CSS-like speed curve, y may overshoot: [0.3,1.6,0.5,1] = overshoot). Paths: "x", "opacity", "rotation", "scale", "z", "rotY", "volume", "size", "tracking", "trimEnd", "fx.0.radius" (effect 0), "masks.1.points" (mask 1 shape = rotoscoping), "animators.0.offset" (text animator 0), "time" (time remap of a video: v = seconds inside the file). Values: number, color "#rrggbb" (interpolated), arrays (points [[x,y],...] interpolated point by point).
Loop after the last key: clip.loops = {"rotation": "cycle"|"pingpong"|"offset"|"continue"} (AE loopOut). Or keys {"x": {k:[...], loop:"pingpong"}}.
Op to set one key: {op:"key", id, path, t, v, e?} · remove: {op:"key", id, path, t, remove:true} · replace all: {op:"key", id, path, keys:[...]|null} · expression: {op:"key", id, path, expr:"wiggle(2,20)"|null} · loop: {op:"key", id, path, loop:"cycle"|null}. Or {op:"update", id, set:{keys:{...}, expr:{...}, loops:{...}}} (replaces the whole object).
Split keeps keys aligned (2nd half keys are shifted).`,
    expressions: `EXPRESSIONS (AE-style, safe sandbox, no eval). clip.expr = {"<path>": "formula"}. Result replaces the value (after keyframes).
Variables: value (keyed/base value), time (comp seconds), t (seconds since clip start), p (0-1 progress of the clip), duration, inPoint, outPoint, frame, fps, width, height, index, PI, E.
Functions: sin cos tan asin acos atan atan2 sqrt pow exp log abs floor ceil round min max sign hypot (also as Math.sin…), clamp(v,a,b), mod, fract, lerp/mix(a,b,k), linear(t,tMin,tMax,v1,v2) / ease / easeIn / easeOut (AE signatures, also with 3 args), smoothstep, step, degreesToRadians, radiansToDegrees, length(a,b), random(max) / random(min,max) (stable per frame), seedRandom(n), noise(x), wiggle(freq, amp, octaves?, mult?, t?), valueAtTime(time), loopOut("cycle"|"pingpong"|"offset"|"continue"), audio(ref?, smooth?) = loudness 0-1 of all sounds (or a clip id, track id like "A1", media id or name) at this time, posterizeTime(fps). Arrays [a,b], indexing, ternary ?:, && || !, comparisons, multi-line "a = 2; value * a". thisComp.width/height work.
Examples: "wiggle(2, 0.01)" on x (shake, x is 0-1) · "value + time * 90" on rotation · "value * (1 + audio(0, 0.05) * 0.4)" on scale (pulse on the beat) · "loopOut('pingpong')" · "0.5 + 0.3 * sin(time * 2)" · "posterizeTime(8); wiggle(8, 4)" on rotation (stop-motion).`,
    layers: `LAYER KINDS (clip.kind): video, image, audio, text, color, effect (JS code), shape, particles, null (invisible, for parenting / tracking), camera, light, adjust (adjustment layer: its fx and filter apply to everything below it), comp (precomp: another video project id drawn as a layer, comp:"<id>").
Stacking: tracks listed first are drawn on top. Camera: the topmost active camera is used. A layer used as a track matte is hidden.
TRANSFORM (all visual kinds): x, y (0-1 of the frame), scale, scaleX, scaleY (negative = flip), rotation (deg), opacity, anchorX/anchorY (px, anchor point offset from the layer center), parent (clip id: the layer follows the parent's position/rotation/scale; x,y become relative: 0.5,0.5 = on the parent), motionBlur (true; shutter 0-720, default 180), blend.
3D: threeD:true + z (px, + = farther), rotX, rotY (deg). Seen through the camera with perspective, lit by lights, sorted by depth, depth of field.
CAMERA: {kind:"camera", x, y, z (default -1.39*width = AE 50mm), poiX, poiY, poiZ (point of interest), zoom (focal in px, default 1.39*width), roll, dof:true, focus (distance px), aperture (blur amount)}. Animate x/z/poiX for dolly, orbit, push-in, parallax (3D layers at different z).
LIGHT: {kind:"light", lightType: point|parallel|ambient|spot, color, intensity 0-5, x, y, z, poiX, poiY, poiZ, cone (spot, deg)}. Without any light, 3D layers are fully lit.
TRACK MATTE: matte:{layer:"<clip id>", mode: alpha|alpha-inverted|luma|luma-inverted} (the matte layer is hidden, its shape cuts this layer: text filled with video, reveals, wipes).
MASKS: masks:[{shape: rect|ellipse|polygon|star|path, mode: add|subtract|intersect, x, y, w, h (0-1 of the frame, layer at rest: the mask follows the layer), rotation, radius, points [[x,y],...] (path, 0-1), smooth (curved path), feather (px), expansion (px), opacity, invert, on}]. Animate "masks.0.points" for rotoscoping (same number of points in each key), "masks.0.w" for reveals.`,
    shapes: `SHAPE LAYERS: {kind:"shape", shape: rect|ellipse|polygon|star|line|path, w, h, radius (rect corners), sides, inner (star inner radius 0-1), points [[x,y] px from the layer center] + smooth + closed (path), d (SVG path data, e.g. pasted from Illustrator/Figma), fill (color or "" = none), fill2 + gradType linear|radial + gradAngle (gradient), stroke, stroke2, strokeWidth, lineCap, dash [on,off], dashOffset, trimStart/trimEnd (0-100 %, animate trimEnd 0→100 = draw-on / write-on), trimOffset (deg), repeater: repeat (copies), repeatX, repeatY, repeatRotation, repeatScale, repeatOpacity}.`,
    particles: `PARTICLES (like CC Particle World / Trapcode, deterministic so scrubbing works): {kind:"particles", rate (per s), burst (all at once, e.g. 300 for an explosion), life (s), lifeVar 0-1, emitX, emitY (0-1), emitW, emitH (0-2: emitter area), direction (deg, -90 = up), spread (deg), speed (px/s), speedVar, gravity (px/s², + = down), drag, turbulence (px), turbFreq, size, sizeEnd, sizeVar, opacityStart, opacityEnd, color, colorEnd, particle: circle|square|star|ring|spark|soft|smoke|glow|image (image = media sprite), spin (deg/s), randomRotation, glow:true (additive), seed}. Recipes: sparks (spark, gravity 700, speed 650), embers (glow, turbulence 60), smoke (smoke, size 140→380, opacity .45→0), snow (soft, direction 90, emitY -0.05, emitW 1.2), confetti (square, burst 260, gravity 900, spin 400), magic dust (star, spread 360, glow).`,
    effects: `EFFECTS: clip.fx = [{type, ...params, on?}] applied in order (GPU when possible). Animate a param with keys "fx.<i>.<param>".
${Object.entries({
  colorCorrect: 'brightness, contrast, saturation, vibrance (-1..1), hue (deg), gamma, exposure (stops), temperature, tint (-1..1) — Lumetri-like grade',
  levels: 'inBlack, inWhite, gammaL, outBlack, outWhite (0-1)', tint: 'color, amount', duotone: 'dark, light (colors)', invert: 'amount', fill: 'color, opacity',
  chromaKey: 'keyColor (#00ff00 green screen), tolerance, softness, spill (spill suppression) — like Keylight', lumaKey: 'threshold, softness, invert (0/1)', threshold: 'threshold, softness (keeps bright parts)',
  blur: 'radius px (Gaussian)', directionalBlur: 'angle, length', radialBlur: 'amount, cx, cy (zoom blur)',
  wave: 'amplitude, wavelength, speed, angle (Wave Warp)', turbulent: 'amount, size, speed, complexity (Turbulent Displace: heat haze, liquid, smoke distortion)', bulge: 'cx, cy, radius, amount', twirl: 'cx, cy, radius, angle', mirror: 'mode 0-3', kaleidoscope: 'segments, angle, cx, cy',
  glow: 'radius, intensity, threshold, softness, color (optional tint)', lensFlare: 'x, y, brightness, color',
  dropShadow: 'color, opacity, angle, distance, softness', stroke: 'color, width (outline around the layer shape)', vignette: 'amount, size', rgbSplit: 'amount, angle (chromatic aberration)', glitch: 'amount, speed, blocks', noise: 'amount, colored', posterize: 'levels', pixelate: 'size',
  fractalNoise: 'scale, complexity, evolution (animate it), contrast, brightness, color1, color2, turbulent (0/1) — clouds, smoke, fog, energy textures (use on a color/adjust layer + blend screen)',
  gradientRamp: 'color1, color2, x1, y1, x2, y2, keepAlpha', lightning: 'x1, y1, x2, y2, speed, chaos, branches, width, glow, color, core (Advanced Lightning)', echo: 'count, delay (s), decay (trails)',
}).map(([k, v]) => `- ${k}: ${v}`).join('\n')}
Plus the CSS "filter" string on any layer, blend modes, and "effect" layers (JS canvas code) for anything custom.`,
    text: `TEXT ANIMATION: tracking (px letter spacing, animatable), textAnim presets, and AE-style text animators: animators:[{start, end, offset (0-100 %), shape: square|rampUp|rampDown|triangle|round|smooth, smooth (0-100, square edges), basedOn: characters|words|lines, amount (0-100), x, y (px), scale, rotation, opacity, blur (px), tracking, fill (color)}]. The properties apply fully inside the range. Recipes: typewriter = {shape:"square", start:0, end:100, opacity:0} + keys "animators.0.start" 0→100; cascade = {shape:"rampUp", start:0, end:35, opacity:0, y:60, blur:10} + keys "animators.0.offset" -35→100; wave = expr on "animators.0.offset". Combine with fx (glow, dropShadow, stroke) and track mattes.`,
    tracking: `MOTION TRACKING / STABILIZATION: video_track {project, clip (video clip id), x, y (0-1 of the frame where the feature is at "time"), time, to?, mode: "null" (creates a null layer that follows: parent layers to it), "follow" (target: clip id gets x/y keys = the point + its current offset), "stabilize" (inverse keys on the video, scale ×1.1)}. Pick a high-contrast point (corner, logo, eye). Check with video_frames. For 3D camera tracking or AI rotoscoping (not built in): animate "masks.N.points", or make mattes outside (e.g. rembg in Python) and import them as a luma/alpha matte layer.`,
    audio: `AUDIO: volume is animatable (keys "volume", 0-2), fadeIn/fadeOut. The app computes each sound's loudness envelope (waveform on the timeline); expressions read it with audio(ref, smooth): "value * (1 + audio() * 0.4)" on scale = beat pulse; on opacity, on fx.0.intensity (glow on the beat). Time remap a video with keys "time" (slow motion, freeze, reverse: v goes down).`,
    export: `EXPORT: video_export {format mp4|webm, preset: ${Object.keys(EXPORT_PRESETS).join(', ')} (sets resolution from the project width, fps, bitrate), or scale (0.25-4 × project size), fps (24, 25, 30, 50, 60), bitrate (Mb/s), from/to (seconds: work area)}. The preset aspect must match the project format (9:16 for tiktok/reels/shorts: set it with {op:"project", set:{format:"9:16"}} first). Real-time render in the app window; MP4 = H.264 + AAC.`,
  };
  const key = Object.keys(parts).find((k) => k === topic);
  return { topic: key || 'all', reference: key ? parts[key] : Object.values(parts).join('\n\n'), topics: Object.keys(parts) };
}
module.exports.motionReference = motionReference;
module.exports.EXPORT_PRESETS = EXPORT_PRESETS;
