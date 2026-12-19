// Modèle de données du VFX Studio : calques, images clés, interpolation et transformations.
// Module sans dépendance au DOM (testable dans Node).
import { uid, clamp } from '../core.js';
import { BLEND_MODES } from '../constants.js';

export const VFX_BLEND_MODES = [
  ...BLEND_MODES,
  { value: 'lighter', label: 'Addition (linéaire)' }
];

export const TRANSFORM_CHANNELS = ['x', 'y', 'scale', 'rotation', 'opacity'];
export const CHANNEL_LABELS = {
  x: 'Position X',
  y: 'Position Y',
  scale: 'Échelle',
  rotation: 'Rotation',
  opacity: 'Opacité'
};
export const CHANNEL_UNITS = { x: ' px', y: ' px', scale: ' %', rotation: ' °', opacity: ' %' };
export const CHANNEL_DEFAULTS = { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 };
// Bornes des valeurs stockées (l’échelle et l’opacité sont affichées en % dans l’interface).
export const CHANNEL_RANGES = {
  x: [-100000, 100000],
  y: [-100000, 100000],
  scale: [0.01, 20],
  rotation: [-3600, 3600],
  opacity: [0, 1]
};

export const LOOP_MODES = [
  { value: 'loop', label: 'Boucle' },
  { value: 'pingpong', label: 'Aller-retour' },
  { value: 'once', label: 'Une fois' }
];

export const MAX_VFX_HISTORY = 40;

// ---------------------------------------------------------------------------
// Courbes d’interpolation
// ---------------------------------------------------------------------------
export const EASINGS = {
  linear: (t) => t,
  easeIn: (t) => t * t * t,
  easeOut: (t) => 1 - (1 - t) ** 3,
  easeInOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2),
  back: (t) => {
    const c1 = 1.70158;
    const c3 = c1 + 1;
    return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
  },
  bounce: (t) => {
    const n1 = 7.5625;
    const d1 = 2.75;
    if (t < 1 / d1) return n1 * t * t;
    if (t < 2 / d1) return n1 * (t - 1.5 / d1) ** 2 + 0.75;
    if (t < 2.5 / d1) return n1 * (t - 2.25 / d1) ** 2 + 0.9375;
    return n1 * (t - 2.625 / d1) ** 2 + 0.984375;
  },
  hold: () => 0
};

export const EASING_OPTIONS = [
  { value: 'linear', label: 'Linéaire' },
  { value: 'easeIn', label: 'Entrée douce' },
  { value: 'easeOut', label: 'Sortie douce' },
  { value: 'easeInOut', label: 'Entrée-sortie' },
  { value: 'back', label: 'Rebond arrière' },
  { value: 'bounce', label: 'Rebond' },
  { value: 'hold', label: 'Maintien' }
];

export function easeValue(name, t) {
  const fn = EASINGS[name] || EASINGS.easeInOut;
  return fn(clamp(t, 0, 1));
}

// ---------------------------------------------------------------------------
// Transformations et images clés
// ---------------------------------------------------------------------------
export function makeTransform(overrides = {}) {
  return { ...CHANNEL_DEFAULTS, ...overrides };
}

export function makeTracks(source = null) {
  const out = {};
  for (const ch of TRANSFORM_CHANNELS) {
    const list = source && Array.isArray(source[ch]) ? source[ch] : [];
    out[ch] = list
      .filter((k) => k && Number.isFinite(Number(k.frame)) && Number.isFinite(Number(k.value)))
      .map((k) => ({
        frame: Math.round(Number(k.frame)),
        value: Number(k.value),
        easing: EASINGS[k.easing] ? k.easing : 'easeInOut'
      }))
      .sort((a, b) => a.frame - b.frame);
  }
  return out;
}

export function cloneTracks(tracks) {
  return makeTracks(tracks);
}

function normalizeKeyframe(kf) {
  return {
    frame: Math.round(Number(kf.frame)),
    value: Number(kf.value),
    easing: EASINGS[kf.easing] ? kf.easing : 'easeInOut'
  };
}

// Valeur d’une courbe à une image donnée (avant la première clé : première valeur ; après la dernière : dernière valeur).
export function sampleTrack(track, frame, fallback = 0) {
  if (!track || !track.length) return fallback;
  if (frame <= track[0].frame) return track[0].value;
  const last = track[track.length - 1];
  if (frame >= last.frame) return last.value;
  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (frame >= a.frame && frame <= b.frame) {
      if (b.frame === a.frame) return b.value;
      if (a.easing === 'hold') return a.value;
      const t = (frame - a.frame) / (b.frame - a.frame);
      const e = easeValue(a.easing, t);
      return a.value + (b.value - a.value) * e;
    }
  }
  return last.value;
}

export function evaluateTransform(layer, frame) {
  const base = layer?.transform || {};
  const out = {};
  for (const ch of TRANSFORM_CHANNELS) {
    const fallback = Number.isFinite(base[ch]) ? base[ch] : CHANNEL_DEFAULTS[ch];
    const track = layer?.tracks?.[ch];
    out[ch] = track && track.length ? sampleTrack(track, frame, fallback) : fallback;
  }
  return out;
}

export function channelHasTrack(layer, channel) {
  return Boolean(layer?.tracks?.[channel]?.length);
}

export function keyframeAt(layer, channel, frame) {
  const track = layer?.tracks?.[channel];
  if (!track) return null;
  return track.find((k) => k.frame === frame) || null;
}

export function layerKeyframeFrames(layer) {
  const set = new Set();
  for (const ch of TRANSFORM_CHANNELS) {
    for (const k of layer?.tracks?.[ch] || []) set.add(k.frame);
  }
  return [...set].sort((a, b) => a - b);
}

// Toutes les fonctions ci-dessous remplacent layer.tracks par une copie (les instantanés d’historique restent intacts).
export function setKeyframe(layer, channel, frame, value, easing = null) {
  if (!TRANSFORM_CHANNELS.includes(channel)) return null;
  const tracks = cloneTracks(layer.tracks);
  const track = tracks[channel] || (tracks[channel] = []);
  const f = Math.round(frame);
  const v = Number(value);
  if (!Number.isFinite(v)) return null;
  const idx = track.findIndex((k) => k.frame === f);
  if (idx >= 0) {
    track[idx] = { ...track[idx], value: v, easing: easing && EASINGS[easing] ? easing : track[idx].easing };
  } else {
    track.push({ frame: f, value: v, easing: easing && EASINGS[easing] ? easing : 'easeInOut' });
    track.sort((a, b) => a.frame - b.frame);
  }
  layer.tracks = tracks;
  return track.find((k) => k.frame === f);
}

export function removeKeyframe(layer, channel, frame) {
  const track = layer?.tracks?.[channel];
  if (!track || !track.some((k) => k.frame === frame)) return false;
  const tracks = cloneTracks(layer.tracks);
  tracks[channel] = tracks[channel].filter((k) => k.frame !== frame);
  layer.tracks = tracks;
  return true;
}

export function moveKeyframe(layer, channel, fromFrame, toFrame) {
  const from = Math.round(fromFrame);
  const to = Math.round(toFrame);
  if (from === to) return false;
  const track = layer?.tracks?.[channel];
  const kf = track?.find((k) => k.frame === from);
  if (!kf) return false;
  const tracks = cloneTracks(layer.tracks);
  const remaining = tracks[channel].filter((k) => k.frame !== from);
  const existing = remaining.find((k) => k.frame === to);
  if (existing) existing.value = kf.value;
  else remaining.push({ ...kf, frame: to });
  remaining.sort((a, b) => a.frame - b.frame);
  tracks[channel] = remaining;
  layer.tracks = tracks;
  return true;
}

export function setKeyframeEasing(layer, channel, frame, easing) {
  if (!EASINGS[easing]) return false;
  const kf = keyframeAt(layer, channel, frame);
  if (!kf) return false;
  setKeyframe(layer, channel, frame, kf.value, easing);
  return true;
}

export function toggleKeyframeAt(layer, channel, frame, fallbackValue = null) {
  if (keyframeAt(layer, channel, frame)) {
    removeKeyframe(layer, channel, frame);
    return false;
  }
  const value = fallbackValue ?? evaluateTransform(layer, frame)[channel];
  setKeyframe(layer, channel, frame, value);
  return true;
}

// Modifie la valeur d’un canal à une image : si le canal est animé, on pose une image clé ; sinon on règle la valeur de base.
export function setChannelValueAtFrame(layer, channel, frame, value, { baseFrame = null } = {}) {
  if (!TRANSFORM_CHANNELS.includes(channel)) return 'none';
  const v = clamp(Number(value), CHANNEL_RANGES[channel][0], CHANNEL_RANGES[channel][1]);
  if (!Number.isFinite(v)) return 'none';
  if (channelHasTrack(layer, channel)) {
    setKeyframe(layer, channel, frame, v);
    return 'keyframe';
  }
  if (baseFrame != null && frame !== baseFrame) {
    // Le calque n’était pas animé : la première modification à une autre image crée une animation entre l’origine et cette image.
    setKeyframe(layer, channel, baseFrame, layer.transform?.[channel] ?? CHANNEL_DEFAULTS[channel]);
    setKeyframe(layer, channel, frame, v);
    return 'keyframe';
  }
  layer.transform = { ...makeTransform(layer.transform), [channel]: v };
  return 'base';
}

export function setBaseChannel(layer, channel, value) {
  const v = clamp(Number(value), CHANNEL_RANGES[channel][0], CHANNEL_RANGES[channel][1]);
  if (!Number.isFinite(v)) return;
  layer.transform = { ...makeTransform(layer.transform), [channel]: v };
}

// ---------------------------------------------------------------------------
// Calques
// ---------------------------------------------------------------------------
export function normalizeVfxParams(raw = {}) {
  const params = {
    colorA: '#a855f7', colorB: '#ff2bd6', colorC: '#22d3ee',
    intensity: 100, size: 100, speed: 100, seed: 7, ...raw
  };
  params.intensity = clamp(Number(params.intensity) || 0, 0, 300);
  params.size = clamp(Number(params.size) || 0, 10, 400);
  params.speed = clamp(Number(params.speed) || 0, 10, 400);
  params.seed = Math.round(Number(params.seed) || 1);
  return params;
}

export function createVfxLayer({
  id = null, name = 'Effet VFX', preset = 'energyBurst', params = {}, visible = true,
  blendMode = 'source-over', inPoint = 0, outPoint = 47, loop = false, transform = {}, tracks = null
} = {}) {
  return {
    id: id || uid('vfx'),
    type: 'vfx',
    name,
    visible,
    blendMode,
    preset,
    params: normalizeVfxParams(params),
    inPoint: Math.max(0, Math.round(inPoint)),
    outPoint: Math.max(0, Math.round(outPoint)),
    loop: Boolean(loop),
    transform: makeTransform(transform),
    tracks: makeTracks(tracks),
    rev: 1
  };
}

export function createRasterLayer({
  id = null, name = 'Calque image', canvas = null, cels = null, staticLayer = true, visible = true,
  blendMode = 'source-over', inPoint = 0, outPoint = 47, transform = {}, tracks = null
} = {}) {
  return {
    id: id || uid('layer'),
    type: 'raster',
    name,
    visible,
    blendMode,
    static: staticLayer !== false,
    canvas: staticLayer !== false ? canvas : null,
    cels: staticLayer !== false ? null : (cels || {}),
    inPoint: Math.max(0, Math.round(inPoint)),
    outPoint: Math.max(0, Math.round(outPoint)),
    loop: false,
    transform: makeTransform(transform),
    tracks: makeTracks(tracks),
    rev: 1
  };
}

export function bumpLayerRev(layer) {
  layer.rev = (layer.rev || 1) + 1;
  return layer;
}

export function cloneVfxLayer(layer) {
  const copy = { ...layer };
  copy.params = layer.params ? { ...layer.params } : layer.params;
  copy.transform = makeTransform(layer.transform);
  copy.tracks = makeTracks(layer.tracks);
  if (layer.cels) copy.cels = { ...layer.cels };
  return copy;
}

export function layerTypeLabel(layer) {
  if (layer?.type === 'vfx') return 'Effet VFX';
  if (layer?.type === 'raster') return layer.static ? 'Image' : 'Dessin';
  return 'Calque';
}

// État d’un calque à une image : { active, t } où t est le temps local normalisé (0 à 1).
export function layerTimeAt(layer, frameCount, frame) {
  const inP = clamp(Math.round(layer.inPoint ?? 0), 0, Math.max(0, frameCount - 1));
  const outP = clamp(Math.round(layer.outPoint ?? frameCount - 1), inP, Math.max(inP, frameCount - 1));
  if (frame < inP || frame > outP) return null;
  const span = outP - inP + 1;
  if (layer.loop) return { active: true, t: ((frame - inP) / span) % 1 };
  if (span <= 1) return { active: true, t: 1 };
  return { active: true, t: clamp((frame - inP) / (span - 1), 0, 1) };
}

export function normalizeBlendMode(mode) {
  return VFX_BLEND_MODES.some((b) => b.value === mode) ? mode : 'source-over';
}

export function blendLabel(mode) {
  return VFX_BLEND_MODES.find((b) => b.value === mode)?.label || 'Normal';
}
