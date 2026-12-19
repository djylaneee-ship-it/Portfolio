// Styles de calque d’Atelier : modèle des effets et rendu en pixels purs.
// Aucun accès au DOM ici : tout est testable sous Node (tests/unit/layerfx.test.mjs).
import { clamp, hexToRgb } from './core.js';
import { BLEND_MODES } from './constants.js';

const BLEND_VALUES = new Set(BLEND_MODES.map((b) => b.value));

const pct = (key, label, def) => ({ key, label, type: 'percent', min: 0, max: 1, def });
const num = (key, label, min, max, def, unit = ' px') => ({ key, label, type: 'number', min, max, def, unit });
const col = (key, label, def) => ({ key, label, type: 'color', def });
const blend = (def) => ({ key: 'blendMode', label: 'Mode de fusion', type: 'blend', def });
const choice = (key, label, choices, def) => ({ key, label, type: 'choice', choices, def });
const bool = (key, label, def) => ({ key, label, type: 'bool', def });

export const PATTERNS = [['stripes', 'Rayures'], ['lines', 'Lignes'], ['dots', 'Points'], ['checker', 'Damier'], ['grid', 'Quadrillage']];

// L’ordre de cette liste est celui de la boîte de dialogue « Style de calque ».
export const EFFECT_DEFS = [
  {
    kind: 'bevel', label: 'Biseau et estampage', fields: [
      choice('style', 'Style', [['inner', 'Biseau interne'], ['outer', 'Biseau externe'], ['emboss', 'Estampage']], 'inner'),
      choice('direction', 'Direction', [['up', 'Haut'], ['down', 'Bas']], 'up'),
      num('depth', 'Profondeur', 1, 400, 100, ' %'),
      num('size', 'Taille', 1, 80, 8),
      num('soften', 'Adoucir', 0, 16, 0),
      num('angle', 'Angle', -180, 180, 120, '°'),
      num('altitude', 'Élévation', 0, 90, 30, '°'),
      col('highlightColor', 'Tons clairs', '#ffffff'),
      pct('highlightOpacity', 'Opacité des tons clairs', 0.6),
      col('shadowColor', 'Tons foncés', '#000000'),
      pct('shadowOpacity', 'Opacité des tons foncés', 0.6)
    ]
  },
  {
    kind: 'stroke', label: 'Contour', fields: [
      num('size', 'Taille', 1, 120, 4),
      choice('position', 'Position', [['outside', 'Extérieur'], ['inside', 'Intérieur'], ['center', 'Centre']], 'outside'),
      blend('source-over'),
      pct('opacity', 'Opacité', 1),
      col('color', 'Couleur', '#000000')
    ]
  },
  {
    kind: 'innerShadow', label: 'Ombre interne', fields: [
      blend('multiply'), col('color', 'Couleur', '#000000'), pct('opacity', 'Opacité', 0.6),
      num('angle', 'Angle', -180, 180, 120, '°'), num('distance', 'Distance', 0, 200, 6),
      pct('choke', 'Maigri', 0), num('size', 'Taille', 0, 120, 8)
    ]
  },
  {
    kind: 'innerGlow', label: 'Lueur interne', fields: [
      blend('screen'), col('color', 'Couleur', '#ffe9a8'), pct('opacity', 'Opacité', 0.75),
      choice('source', 'Source', [['edge', 'Contour'], ['center', 'Centre']], 'edge'),
      pct('choke', 'Maigri', 0), num('size', 'Taille', 0, 120, 12)
    ]
  },
  {
    kind: 'satin', label: 'Satin', fields: [
      blend('multiply'), col('color', 'Couleur', '#000000'), pct('opacity', 'Opacité', 0.5),
      num('angle', 'Angle', -180, 180, 19, '°'), num('distance', 'Distance', 1, 200, 11),
      num('size', 'Taille', 0, 120, 14), bool('invert', 'Inverser', true)
    ]
  },
  {
    kind: 'colorOverlay', label: 'Incrustation couleur', fields: [
      blend('source-over'), col('color', 'Couleur', '#ff8a3d'), pct('opacity', 'Opacité', 1)
    ]
  },
  {
    kind: 'gradientOverlay', label: 'Incrustation en dégradé', fields: [
      blend('source-over'), pct('opacity', 'Opacité', 1),
      col('color1', 'Couleur de départ', '#ff8a3d'), col('color2', 'Couleur d’arrivée', '#7a4f8f'),
      choice('style', 'Style', [['linear', 'Linéaire'], ['radial', 'Radial']], 'linear'),
      num('angle', 'Angle', -180, 180, 90, '°'), num('scale', 'Échelle', 10, 150, 100, ' %'),
      bool('reverse', 'Inverser', false)
    ]
  },
  {
    kind: 'patternOverlay', label: 'Incrustation de motif', fields: [
      blend('source-over'), pct('opacity', 'Opacité', 1),
      choice('pattern', 'Motif', PATTERNS, 'stripes'),
      col('color1', 'Couleur du motif', '#f3ead8'), col('color2', 'Couleur du fond', '#1c2026'),
      num('scale', 'Échelle', 25, 400, 100, ' %')
    ]
  },
  {
    kind: 'outerGlow', label: 'Lueur externe', fields: [
      blend('screen'), col('color', 'Couleur', '#ffe9a8'), pct('opacity', 'Opacité', 0.75),
      pct('spread', 'Grossi', 0), num('size', 'Taille', 0, 120, 14)
    ]
  },
  {
    kind: 'dropShadow', label: 'Ombre portée', fields: [
      blend('multiply'), col('color', 'Couleur', '#000000'), pct('opacity', 'Opacité', 0.6),
      num('angle', 'Angle', -180, 180, 120, '°'), num('distance', 'Distance', 0, 200, 8),
      pct('spread', 'Grossi', 0), num('size', 'Taille', 0, 120, 10)
    ]
  }
];

const DEF_BY_KIND = new Map(EFFECT_DEFS.map((d) => [d.kind, d]));

export function effectDef(kind) {
  return DEF_BY_KIND.get(kind) || null;
}

export function effectLabel(kind) {
  return DEF_BY_KIND.get(kind)?.label || kind;
}

function normalizeField(field, value) {
  switch (field.type) {
    case 'percent':
    case 'number': {
      const v = Number(value);
      return Number.isFinite(v) ? clamp(v, field.min, field.max) : field.def;
    }
    case 'color': {
      if (typeof value !== 'string') return field.def;
      let hex = value.trim().replace(/^#/, '');
      if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
      return /^[0-9a-fA-F]{6}$/.test(hex) ? '#' + hex.toLowerCase() : field.def;
    }
    case 'blend':
      return BLEND_VALUES.has(value) ? value : field.def;
    case 'choice':
      return field.choices.some((c) => c[0] === value) ? value : field.def;
    case 'bool':
      return value == null ? field.def : Boolean(value);
    default:
      return field.def;
  }
}

export function defaultEffect(kind, enabled = true) {
  const def = DEF_BY_KIND.get(kind);
  if (!def) return null;
  const out = { enabled: Boolean(enabled) };
  for (const f of def.fields) out[f.key] = f.def;
  return out;
}

export function normalizeEffect(kind, raw) {
  const def = DEF_BY_KIND.get(kind);
  if (!def || !raw || typeof raw !== 'object') return null;
  const out = { enabled: raw.enabled !== false };
  for (const f of def.fields) out[f.key] = normalizeField(f, raw[f.key]);
  return out;
}

// Renvoie un style propre ({ fill, effects }) ou null quand il ne reste rien à mémoriser.
export function normalizeStyle(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const fillRaw = Number(raw.fill);
  const fill = Number.isFinite(fillRaw) ? clamp(fillRaw, 0, 1) : 1;
  const effects = {};
  const src = raw.effects && typeof raw.effects === 'object' ? raw.effects : {};
  for (const def of EFFECT_DEFS) {
    const fx = normalizeEffect(def.kind, src[def.kind]);
    if (fx) effects[def.kind] = fx;
  }
  if (fill === 1 && !Object.keys(effects).length) return null;
  return { fill, effects };
}

export function hasVisibleStyle(style) {
  if (!style) return false;
  if (Number.isFinite(style.fill) && style.fill < 1) return true;
  const fx = style.effects || {};
  for (const kind in fx) if (fx[kind] && fx[kind].enabled) return true;
  return false;
}

export function listEffects(style) {
  const fx = style?.effects || {};
  return EFFECT_DEFS.filter((d) => fx[d.kind]).map((d) => ({ kind: d.kind, label: d.label, enabled: Boolean(fx[d.kind].enabled) }));
}

// Copie du style avec un effet modifié (les styles ne sont jamais mutés : l’historique les partage).
export function withEffect(style, kind, patch) {
  const base = normalizeStyle(style) || { fill: 1, effects: {} };
  const current = base.effects[kind] || defaultEffect(kind, false);
  if (!current) return base;
  const next = normalizeEffect(kind, { ...current, ...patch });
  return { fill: base.fill, effects: { ...base.effects, [kind]: next } };
}

export function scaleStyle(style, factor) {
  const base = normalizeStyle(style);
  if (!base || !Number.isFinite(factor) || factor <= 0 || factor === 1) return base;
  const effects = {};
  for (const def of EFFECT_DEFS) {
    const fx = base.effects[def.kind];
    if (!fx) continue;
    const scaled = { ...fx };
    for (const f of def.fields) {
      if (f.type === 'number' && f.unit === ' px') scaled[f.key] = Math.round(fx[f.key] * factor * 10) / 10;
    }
    effects[def.kind] = normalizeEffect(def.kind, scaled);
  }
  return { fill: base.fill, effects };
}

// Angle de lumière en degrés (120° = lumière en haut à gauche) → décalage de l’ombre en pixels écran.
export function shadowOffset(angle, distance) {
  const a = (Number(angle) || 0) * Math.PI / 180;
  const d = Number(distance) || 0;
  return { dx: -Math.cos(a) * d, dy: Math.sin(a) * d };
}

// Marge (en pixels) dont les effets peuvent déborder autour du contenu du calque.
export function styleExtent(style) {
  const fx = style?.effects || {};
  const on = (kind) => (fx[kind] && fx[kind].enabled ? fx[kind] : null);
  let pad = 0;
  const ds = on('dropShadow');
  if (ds) pad = Math.max(pad, ds.distance + ds.size + 3);
  const og = on('outerGlow');
  if (og) pad = Math.max(pad, og.size + 3);
  const sk = on('stroke');
  if (sk && sk.position !== 'inside') pad = Math.max(pad, (sk.position === 'center' ? sk.size / 2 : sk.size) + 2);
  const bv = on('bevel');
  if (bv && bv.style !== 'inner') pad = Math.max(pad, bv.size + bv.soften + 3);
  return Math.ceil(pad);
}

// ---------------------------------------------------------------------------
// Modes de fusion (formules du standard W3C Compositing and Blending)
// ---------------------------------------------------------------------------
const lumOf = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;

function setLum(r, g, b, l, out) {
  const d = l - lumOf(r, g, b);
  r += d; g += d; b += d;
  const lum = lumOf(r, g, b);
  const lo = Math.min(r, g, b);
  const hi = Math.max(r, g, b);
  if (lo < 0) {
    const k = lum / (lum - lo);
    r = lum + (r - lum) * k; g = lum + (g - lum) * k; b = lum + (b - lum) * k;
  }
  if (hi > 1) {
    const k = (1 - lum) / (hi - lum);
    r = lum + (r - lum) * k; g = lum + (g - lum) * k; b = lum + (b - lum) * k;
  }
  out[0] = r; out[1] = g; out[2] = b;
}

function setSat(r, g, b, s, out) {
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  if (hi === lo) { out[0] = 0; out[1] = 0; out[2] = 0; return; }
  const k = s / (hi - lo);
  out[0] = (r - lo) * k; out[1] = (g - lo) * k; out[2] = (b - lo) * k;
}

function blendChannel(mode, cb, cs) {
  switch (mode) {
    case 'multiply': return cb * cs;
    case 'screen': return cb + cs - cb * cs;
    case 'overlay': return cb <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'darken': return Math.min(cb, cs);
    case 'lighten': return Math.max(cb, cs);
    case 'color-dodge': return cb <= 0 ? 0 : cs >= 1 ? 1 : Math.min(1, cb / (1 - cs));
    case 'color-burn': return cb >= 1 ? 1 : cs <= 0 ? 0 : 1 - Math.min(1, (1 - cb) / cs);
    case 'hard-light': return cs <= 0.5 ? 2 * cb * cs : 1 - 2 * (1 - cb) * (1 - cs);
    case 'soft-light': {
      if (cs <= 0.5) return cb - (1 - 2 * cs) * cb * (1 - cb);
      const d = cb <= 0.25 ? ((16 * cb - 12) * cb + 4) * cb : Math.sqrt(cb);
      return cb + (2 * cs - 1) * (d - cb);
    }
    case 'difference': return Math.abs(cb - cs);
    case 'exclusion': return cb + cs - 2 * cb * cs;
    default: return cs;
  }
}

const TMP = [0, 0, 0];

// Mélange une couleur source sur une couleur de fond (composantes 0..1) ; résultat écrit dans out.
function blendPixel(mode, br, bg, bb, sr, sg, sb, out) {
  switch (mode) {
    case 'hue':
      setSat(sr, sg, sb, Math.max(br, bg, bb) - Math.min(br, bg, bb), TMP);
      setLum(TMP[0], TMP[1], TMP[2], lumOf(br, bg, bb), out);
      return;
    case 'saturation':
      setSat(br, bg, bb, Math.max(sr, sg, sb) - Math.min(sr, sg, sb), TMP);
      setLum(TMP[0], TMP[1], TMP[2], lumOf(br, bg, bb), out);
      return;
    case 'color':
      setLum(sr, sg, sb, lumOf(br, bg, bb), out);
      return;
    case 'luminosity':
      setLum(br, bg, bb, lumOf(sr, sg, sb), out);
      return;
    default:
      out[0] = blendChannel(mode, br, sr);
      out[1] = blendChannel(mode, bg, sg);
      out[2] = blendChannel(mode, bb, sb);
  }
}

export function blendColors(mode, backdrop, source) {
  const out = [0, 0, 0];
  blendPixel(mode, backdrop[0], backdrop[1], backdrop[2], source[0], source[1], source[2], out);
  return out;
}

// ---------------------------------------------------------------------------
// Plans de valeurs (Float32Array, une valeur 0..1 par pixel)
// ---------------------------------------------------------------------------
const INF = 1e20;

function edt1d(f, d, v, z, n) {
  let k = 0;
  v[0] = 0;
  z[0] = -INF;
  z[1] = INF;
  for (let q = 1; q < n; q++) {
    let s;
    for (;;) {
      const p = v[k];
      s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p);
      if (s <= z[k] && k > 0) k--;
      else break;
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = INF;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const p = v[k];
    d[q] = (q - p) * (q - p) + f[p];
  }
}

// Distance euclidienne de chaque pixel au pixel le plus proche du masque (0 dans le masque).
export function distanceField(mask, w, h) {
  const n = w * h;
  const sq = new Float64Array(n);
  const size = Math.max(w, h);
  const f = new Float64Array(size);
  const d = new Float64Array(size);
  const v = new Int32Array(size);
  const z = new Float64Array(size + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = mask[y * w + x] ? 0 : INF;
    edt1d(f, d, v, z, h);
    for (let y = 0; y < h; y++) sq[y * w + x] = d[y];
  }
  const out = new Float32Array(n);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) f[x] = sq[row + x];
    edt1d(f, d, v, z, w);
    for (let x = 0; x < w; x++) out[row + x] = Math.sqrt(d[x]);
  }
  return out;
}

function boxBlurH(src, dst, w, h, r, edge) {
  const inv = 1 / (2 * r + 1);
  const fast = w > 2 * r + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += i < 0 || i >= w ? edge : src[row + i];
    if (fast) {
      let x = 0;
      for (; x < r; x++) { dst[row + x] = sum * inv; sum += src[row + x + r + 1] - edge; }
      for (const end = w - r - 1; x < end; x++) { dst[row + x] = sum * inv; sum += src[row + x + r + 1] - src[row + x - r]; }
      for (; x < w; x++) { dst[row + x] = sum * inv; sum += edge - src[row + x - r]; }
    } else {
      for (let x = 0; x < w; x++) {
        dst[row + x] = sum * inv;
        sum += (x + r + 1 < w ? src[row + x + r + 1] : edge) - (x - r >= 0 ? src[row + x - r] : edge);
      }
    }
  }
}

function boxBlurV(src, dst, w, h, r, edge, sums) {
  const inv = 1 / (2 * r + 1);
  sums.fill(0);
  for (let i = -r; i <= r; i++) {
    if (i < 0 || i >= h) { for (let x = 0; x < w; x++) sums[x] += edge; continue; }
    const row = i * w;
    for (let x = 0; x < w; x++) sums[x] += src[row + x];
  }
  for (let y = 0; y < h; y++) {
    const row = y * w;
    const enter = y + r + 1 < h ? (y + r + 1) * w : -1;
    const leave = y - r >= 0 ? (y - r) * w : -1;
    if (enter >= 0 && leave >= 0) {
      for (let x = 0; x < w; x++) { dst[row + x] = sums[x] * inv; sums[x] += src[enter + x] - src[leave + x]; }
    } else {
      for (let x = 0; x < w; x++) {
        dst[row + x] = sums[x] * inv;
        sums[x] += (enter >= 0 ? src[enter + x] : edge) - (leave >= 0 ? src[leave + x] : edge);
      }
    }
  }
}

// Flou doux (trois passes de moyenne ≈ gaussien) ; edge = valeur supposée hors du plan.
export function blurPlane(src, w, h, size, edge = 0) {
  if (!(size >= 0.5)) return src;
  const r = Math.max(1, Math.round(size / 3));
  const a = new Float32Array(src);
  const b = new Float32Array(src.length);
  const sums = new Float64Array(w);
  for (let pass = 0; pass < 3; pass++) {
    boxBlurH(a, b, w, h, r, edge);
    boxBlurV(b, a, w, h, r, edge, sums);
  }
  return a;
}

export function shiftPlane(src, w, h, dx, dy, edge = 0) {
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++) {
    const sy = y - dy;
    const row = y * w;
    if (sy < 0 || sy >= h) { out.fill(edge, row, row + w); continue; }
    for (let x = 0; x < w; x++) {
      const sx = x - dx;
      out[row + x] = sx < 0 || sx >= w ? edge : src[sy * w + sx];
    }
  }
  return out;
}

function growPlane(base, dist, radius) {
  const out = new Float32Array(base.length);
  for (let i = 0; i < out.length; i++) {
    const g = radius + 1 - dist[i];
    out[i] = Math.max(base[i], g <= 0 ? 0 : g >= 1 ? 1 : g);
  }
  return out;
}

function unitColor(hex) {
  const { r, g, b } = hexToRgb(hex);
  return [r / 255, g / 255, b / 255];
}

function colorLayer(cov, hex, opacity) {
  const { r, g, b } = hexToRgb(hex);
  const data = new Uint8ClampedArray(cov.length * 4);
  let any = false;
  for (let i = 0, o = 0; i < cov.length; i++, o += 4) {
    const a = cov[i] * opacity;
    if (a <= 0.002) continue;
    data[o] = r; data[o + 1] = g; data[o + 2] = b; data[o + 3] = a * 255;
    any = true;
  }
  return any ? data : null;
}

function patternValue(kind, x, y, period) {
  const p = Math.max(2, period);
  const mx = ((x % p) + p) % p;
  const my = ((y % p) + p) % p;
  switch (kind) {
    case 'lines': return my < p / 2 ? 1 : 0;
    case 'dots': {
      const dx = mx - p / 2 + 0.5;
      const dy = my - p / 2 + 0.5;
      return clamp(p * 0.28 - Math.sqrt(dx * dx + dy * dy) + 0.5, 0, 1);
    }
    case 'checker': return (Math.floor(x / (p / 2)) + Math.floor(y / (p / 2))) % 2 === 0 ? 1 : 0;
    case 'grid': {
      const t = Math.max(1, p * 0.12);
      return mx < t || my < t ? 1 : 0;
    }
    default: return (((x + y) % p) + p) % p < p / 2 ? 1 : 0;
  }
}

// ---------------------------------------------------------------------------
// Rendu d’un calque avec son style
// ---------------------------------------------------------------------------
// rgba : pixels du calque (non prémultipliés), w × h.
// Résultat : { empty } ou { x, y, width, height, under, body, over } où under / over sont des listes
// { kind, blendMode, data } à dessiner sous / sur le corps du calque (data et body : RGBA de la région).
export function renderLayerStyle(rgba, w, h, rawStyle) {
  const style = normalizeStyle(rawStyle) || { fill: 1, effects: {} };
  const fx = style.effects;
  const on = (kind) => (fx[kind] && fx[kind].enabled ? fx[kind] : null);

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    let o = y * w * 4 + 3;
    for (let x = 0; x < w; x++, o += 4) {
      if (rgba[o]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return { empty: true };

  const pad = styleExtent(style);
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w - 1, maxX + pad);
  const y1 = Math.min(h - 1, maxY + pad);
  const rw = x1 - x0 + 1;
  const rh = y1 - y0 + 1;
  const n = rw * rh;

  const A = new Float32Array(n);
  for (let y = 0; y < rh; y++) {
    let o = ((y + y0) * w + x0) * 4 + 3;
    const row = y * rw;
    for (let x = 0; x < rw; x++, o += 4) A[row + x] = rgba[o] / 255;
  }

  let dOutCache = null;
  let dInCache = null;
  const solid = () => {
    const m = new Uint8Array(n);
    for (let i = 0; i < n; i++) m[i] = A[i] >= 0.5 ? 1 : 0;
    return m;
  };
  // Distance vers l’intérieur de la forme (0 dans la forme).
  const dOut = () => dOutCache || (dOutCache = distanceField(solid(), rw, rh));
  // Distance vers l’extérieur de la forme (0 hors de la forme) ; hors de la région = transparent.
  const dIn = () => {
    if (dInCache) return dInCache;
    const m = solid();
    for (let i = 0; i < n; i++) m[i] = m[i] ? 0 : 1;
    const d = distanceField(m, rw, rh);
    for (let y = 0; y < rh; y++) {
      const edgeY = Math.min(y + 1, rh - y);
      const row = y * rw;
      for (let x = 0; x < rw; x++) {
        const i = row + x;
        if (!d[i]) continue;
        const edge = Math.min(edgeY, x + 1, rw - x);
        if (edge < d[i]) d[i] = edge;
      }
    }
    return (dInCache = d);
  };
  const inverse = () => {
    const inv = new Float32Array(n);
    for (let i = 0; i < n; i++) inv[i] = 1 - A[i];
    return inv;
  };
  // Le calque masque ses effets externes là où il est opaque (bords lissés préservés).
  const knockOut = (plane) => {
    const out = plane === A ? new Float32Array(n) : plane;
    for (let i = 0; i < n; i++) {
      const a2 = A[i] * A[i];
      out[i] = plane[i] * (1 - a2 * a2);
    }
    return out;
  };

  const under = [];
  const over = [];
  const inner = [];
  const pushPiece = (list, kind, blendMode, data) => { if (data) list.push({ kind, blendMode, data }); };

  // --- Effets externes -----------------------------------------------------
  const ds = on('dropShadow');
  if (ds && ds.opacity > 0) {
    const grow = ds.size * ds.spread;
    let p = grow > 0 ? growPlane(A, dOut(), grow) : A;
    const off = shadowOffset(ds.angle, ds.distance);
    p = shiftPlane(p, rw, rh, Math.round(off.dx), Math.round(off.dy), 0);
    p = blurPlane(p, rw, rh, ds.size - grow, 0);
    pushPiece(under, 'dropShadow', ds.blendMode, colorLayer(knockOut(p), ds.color, ds.opacity));
  }
  const og = on('outerGlow');
  if (og && og.opacity > 0) {
    const grow = og.size * og.spread;
    let p = grow > 0 ? growPlane(A, dOut(), grow) : A;
    p = blurPlane(p, rw, rh, og.size - grow, 0);
    pushPiece(under, 'outerGlow', og.blendMode, colorLayer(knockOut(p), og.color, og.opacity));
  }

  // --- Effets internes (du bas vers le haut) -------------------------------
  const pattern = on('patternOverlay');
  if (pattern && pattern.opacity > 0) {
    const c1 = unitColor(pattern.color1);
    const c2 = unitColor(pattern.color2);
    const period = 16 * pattern.scale / 100;
    const rgb = new Float32Array(n * 3);
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const i = y * rw + x;
        if (!A[i]) continue;
        const t = patternValue(pattern.pattern, x + x0, y + y0, period);
        rgb[i * 3] = c2[0] + (c1[0] - c2[0]) * t;
        rgb[i * 3 + 1] = c2[1] + (c1[1] - c2[1]) * t;
        rgb[i * 3 + 2] = c2[2] + (c1[2] - c2[2]) * t;
      }
    }
    inner.push({ mode: pattern.blendMode, cov: pattern.opacity, rgb });
  }
  const grad = on('gradientOverlay');
  if (grad && grad.opacity > 0) {
    const c1 = unitColor(grad.reverse ? grad.color2 : grad.color1);
    const c2 = unitColor(grad.reverse ? grad.color1 : grad.color2);
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const cx = (minX + maxX) / 2 - x0;
    const cy = (minY + maxY) / 2 - y0;
    const a = grad.angle * Math.PI / 180;
    const ux = Math.cos(a);
    const uy = -Math.sin(a);
    const scale = grad.scale / 100;
    const length = Math.max(1, (Math.abs(bw * ux) + Math.abs(bh * uy)) * scale);
    const radius = Math.max(1, Math.max(bw, bh) / 2 * scale);
    const rgb = new Float32Array(n * 3);
    for (let y = 0; y < rh; y++) {
      for (let x = 0; x < rw; x++) {
        const i = y * rw + x;
        if (!A[i]) continue;
        const px = x - cx;
        const py = y - cy;
        const t = grad.style === 'radial'
          ? clamp(Math.sqrt(px * px + py * py) / radius, 0, 1)
          : clamp(0.5 + (px * ux + py * uy) / length, 0, 1);
        rgb[i * 3] = c1[0] + (c2[0] - c1[0]) * t;
        rgb[i * 3 + 1] = c1[1] + (c2[1] - c1[1]) * t;
        rgb[i * 3 + 2] = c1[2] + (c2[2] - c1[2]) * t;
      }
    }
    inner.push({ mode: grad.blendMode, cov: grad.opacity, rgb });
  }
  const overlay = on('colorOverlay');
  if (overlay && overlay.opacity > 0) {
    inner.push({ mode: overlay.blendMode, cov: overlay.opacity, color: unitColor(overlay.color) });
  }
  const satin = on('satin');
  if (satin && satin.opacity > 0) {
    const off = shadowOffset(satin.angle, satin.distance);
    const dx = Math.round(off.dx);
    const dy = Math.round(off.dy);
    const a1 = blurPlane(shiftPlane(A, rw, rh, dx, dy, 0), rw, rh, satin.size, 0);
    const a2 = blurPlane(shiftPlane(A, rw, rh, -dx, -dy, 0), rw, rh, satin.size, 0);
    const cov = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = Math.abs(a1[i] - a2[i]);
      cov[i] = (satin.invert ? 1 - v : v) * satin.opacity;
    }
    inner.push({ mode: satin.blendMode, cov, color: unitColor(satin.color) });
  }
  const ig = on('innerGlow');
  if (ig && ig.opacity > 0) {
    const grow = ig.size * ig.choke;
    let p = grow > 0 ? growPlane(inverse(), dIn(), grow) : inverse();
    p = blurPlane(p, rw, rh, ig.size - grow, 1);
    const cov = new Float32Array(n);
    for (let i = 0; i < n; i++) cov[i] = (ig.source === 'center' ? 1 - p[i] : p[i]) * ig.opacity;
    inner.push({ mode: ig.blendMode, cov, color: unitColor(ig.color) });
  }
  const is = on('innerShadow');
  if (is && is.opacity > 0) {
    const grow = is.size * is.choke;
    let p = grow > 0 ? growPlane(inverse(), dIn(), grow) : inverse();
    const off = shadowOffset(is.angle, is.distance);
    p = shiftPlane(p, rw, rh, Math.round(off.dx), Math.round(off.dy), 1);
    p = blurPlane(p, rw, rh, is.size - grow, 1);
    const cov = new Float32Array(n);
    for (let i = 0; i < n; i++) cov[i] = p[i] * is.opacity;
    inner.push({ mode: is.blendMode, cov, color: unitColor(is.color) });
  }
  const bv = on('bevel');
  if (bv) {
    const size = Math.max(1, bv.size);
    let hgt = new Float32Array(n);
    if (bv.style === 'inner') {
      const d = dIn();
      for (let i = 0; i < n; i++) hgt[i] = clamp((d[i] - 0.5) / size, 0, 1);
    } else if (bv.style === 'outer') {
      const d = dOut();
      for (let i = 0; i < n; i++) hgt[i] = clamp(1 - (d[i] - 0.5) / size, 0, 1);
    } else {
      const di = dIn();
      const dout = dOut();
      for (let i = 0; i < n; i++) hgt[i] = clamp(0.5 + (di[i] - dout[i]) / size, 0, 1);
    }
    hgt = blurPlane(hgt, rw, rh, 3 + bv.soften * 3, bv.style === 'inner' ? 0 : hgt[0]);
    const az = bv.angle * Math.PI / 180;
    const alt = bv.altitude * Math.PI / 180;
    const lx = Math.cos(az) * Math.cos(alt);
    const ly = -Math.sin(az) * Math.cos(alt);
    const lz = Math.sin(alt);
    const k = size * (bv.depth / 100) * (bv.direction === 'down' ? -1 : 1);
    const hiNorm = 1 / Math.max(0.05, 1 - lz);
    const shNorm = 1 / Math.max(0.2, lz + 0.3);
    const hi = new Float32Array(n);
    const sh = new Float32Array(n);
    for (let y = 0; y < rh; y++) {
      const row = y * rw;
      for (let x = 0; x < rw; x++) {
        const i = row + x;
        const gx = (hgt[row + Math.min(rw - 1, x + 1)] - hgt[row + Math.max(0, x - 1)]) * 0.5 * k;
        const gy = (hgt[Math.min(rh - 1, y + 1) * rw + x] - hgt[Math.max(0, y - 1) * rw + x]) * 0.5 * k;
        if (!gx && !gy) continue;
        const diff = (-gx * lx - gy * ly + lz) / Math.sqrt(gx * gx + gy * gy + 1) - lz;
        if (diff > 0) hi[i] = Math.min(1, diff * hiNorm) * bv.highlightOpacity;
        else sh[i] = Math.min(1, -diff * shNorm) * bv.shadowOpacity;
      }
    }
    if (bv.style !== 'outer') {
      inner.push({ mode: 'multiply', cov: sh, color: unitColor(bv.shadowColor) });
      inner.push({ mode: 'screen', cov: hi, color: unitColor(bv.highlightColor) });
    }
    if (bv.style !== 'inner') {
      pushPiece(under, 'bevel', 'multiply', colorLayer(knockOut(new Float32Array(sh)), bv.shadowColor, 1));
      pushPiece(under, 'bevel', 'screen', colorLayer(knockOut(new Float32Array(hi)), bv.highlightColor, 1));
    }
  }

  // --- Contour ---------------------------------------------------------------
  const sk = on('stroke');
  let strokeOut = null;
  let strokeColor = null;
  if (sk && sk.opacity > 0) {
    const outSize = sk.position === 'outside' ? sk.size : sk.position === 'center' ? sk.size / 2 : 0;
    const inSize = sk.position === 'inside' ? sk.size : sk.position === 'center' ? sk.size / 2 : 0;
    const covIn = inSize > 0 ? new Float32Array(n) : null;
    const covOut = outSize > 0 ? new Float32Array(n) : null;
    if (covIn) {
      const d = dIn();
      for (let i = 0; i < n; i++) covIn[i] = clamp(inSize + 1 - d[i], 0, 1) * sk.opacity;
    }
    if (covOut) {
      const d = dOut();
      for (let i = 0; i < n; i++) covOut[i] = clamp(outSize + 1 - d[i], 0, 1) * (1 - A[i]) * sk.opacity;
    }
    if (sk.blendMode === 'source-over') {
      // Fusion normale : le contour est intégré au corps du calque (aucune couture sur les bords lissés).
      strokeColor = unitColor(sk.color);
      if (covIn) inner.push({ mode: 'source-over', cov: covIn, color: strokeColor });
      strokeOut = covOut;
    } else {
      const cov = new Float32Array(n);
      for (let i = 0; i < n; i++) cov[i] = (covIn ? covIn[i] * A[i] : 0) + (covOut ? covOut[i] : 0);
      pushPiece(over, 'stroke', sk.blendMode, colorLayer(cov, sk.color, 1));
    }
  }

  // --- Corps du calque : contenu (fond) + effets internes ---------------------
  const body = new Uint8ClampedArray(n * 4);
  const fill = style.fill;
  const mix = [0, 0, 0];
  for (let y = 0; y < rh; y++) {
    let si = ((y + y0) * w + x0) * 4;
    for (let x = 0; x < rw; x++, si += 4) {
      const i = y * rw + x;
      const shape = A[i];
      const outside = strokeOut ? strokeOut[i] : 0;
      if (shape <= 0 && outside <= 0) continue;
      let r = rgba[si] / 255;
      let g = rgba[si + 1] / 255;
      let b = rgba[si + 2] / 255;
      let a = shape > 0 ? fill : 0;
      if (shape > 0) {
        for (let e = 0; e < inner.length; e++) {
          const fxPiece = inner[e];
          const cov = typeof fxPiece.cov === 'number' ? fxPiece.cov : fxPiece.cov[i];
          if (cov <= 0) continue;
          let sr, sg, sb;
          if (fxPiece.rgb) { sr = fxPiece.rgb[i * 3]; sg = fxPiece.rgb[i * 3 + 1]; sb = fxPiece.rgb[i * 3 + 2]; }
          else { sr = fxPiece.color[0]; sg = fxPiece.color[1]; sb = fxPiece.color[2]; }
          // L’effet se mélange à la couleur du contenu comme s’il était opaque : un fond
          // réduit (fill &lt; 1) n’atténue pas l’incrustation, il ne rend que le contenu transparent.
          let mr = sr, mg = sg, mb = sb;
          if (fxPiece.mode !== 'source-over') {
            blendPixel(fxPiece.mode, r, g, b, sr, sg, sb, mix);
            mr = mix[0]; mg = mix[1]; mb = mix[2];
          }
          const an = cov + a * (1 - cov);
          const keep = (1 - cov) * a;
          r = (cov * mr + keep * r) / an;
          g = (cov * mg + keep * g) / an;
          b = (cov * mb + keep * b) / an;
          a = an;
        }
      }
      let alpha = shape * a;
      if (outside > 0) {
        const total = alpha + outside;
        r = (r * alpha + strokeColor[0] * outside) / total;
        g = (g * alpha + strokeColor[1] * outside) / total;
        b = (b * alpha + strokeColor[2] * outside) / total;
        alpha = Math.min(1, total);
      }
      const o = i * 4;
      body[o] = r * 255; body[o + 1] = g * 255; body[o + 2] = b * 255; body[o + 3] = alpha * 255;
    }
  }

  return { x: x0, y: y0, width: rw, height: rh, under, body, over };
}

// Compose les morceaux d’un style sur dst (RGBA w × h) en respectant les modes de fusion.
export function compositeStyleParts(dst, w, h, parts, opacity = 1) {
  if (!parts || parts.empty) return dst;
  const pieces = [...parts.under, { blendMode: 'source-over', data: parts.body }, ...parts.over];
  const mix = [0, 0, 0];
  for (const piece of pieces) {
    const src = piece.data;
    const mode = piece.blendMode || 'source-over';
    for (let y = 0; y < parts.height; y++) {
      const dy = y + parts.y;
      if (dy < 0 || dy >= h) continue;
      for (let x = 0; x < parts.width; x++) {
        const dx = x + parts.x;
        if (dx < 0 || dx >= w) continue;
        const s = (y * parts.width + x) * 4;
        const as = src[s + 3] / 255 * opacity;
        if (as <= 0) continue;
        const d = (dy * w + dx) * 4;
        const ab = dst[d + 3] / 255;
        const sr = src[s] / 255, sg = src[s + 1] / 255, sb = src[s + 2] / 255;
        const br = dst[d] / 255, bg = dst[d + 1] / 255, bb = dst[d + 2] / 255;
        let mr = sr, mg = sg, mb = sb;
        if (ab > 0 && mode !== 'source-over') {
          blendPixel(mode, br, bg, bb, sr, sg, sb, mix);
          mr = mix[0]; mg = mix[1]; mb = mix[2];
        }
        const ao = as + ab * (1 - as);
        dst[d] = (as * ((1 - ab) * sr + ab * mr) + (1 - as) * ab * br) / ao * 255;
        dst[d + 1] = (as * ((1 - ab) * sg + ab * mg) + (1 - as) * ab * bg) / ao * 255;
        dst[d + 2] = (as * ((1 - ab) * sb + ab * mb) + (1 - as) * ab * bb) / ao * 255;
        dst[d + 3] = ao * 255;
      }
    }
  }
  return dst;
}

// Calque + style → pixels définitifs (utilisé par « Pixelliser le style » et l’export PSD).
export function rasterizeLayerStyle(rgba, w, h, style) {
  const out = new Uint8ClampedArray(w * h * 4);
  return compositeStyleParts(out, w, h, renderLayerStyle(rgba, w, h, style));
}

// Vignette d’aperçu d’un style sur une pastille arrondie (RGBA size × size, fond opaque).
export function renderStylePreview(style, size = 56, background = [36, 38, 43]) {
  const sample = new Uint8ClampedArray(size * size * 4);
  const half = size * 0.27;
  const radius = size * 0.09;
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const qx = Math.abs(x - c) - (half - radius);
      const qy = Math.abs(y - c) - (half - radius);
      const dist = Math.sqrt(Math.max(qx, 0) ** 2 + Math.max(qy, 0) ** 2) + Math.min(Math.max(qx, qy), 0) - radius;
      const cover = clamp(0.5 - dist, 0, 1);
      if (!cover) continue;
      const o = (y * size + x) * 4;
      sample[o] = 148; sample[o + 1] = 154; sample[o + 2] = 166; sample[o + 3] = cover * 255;
    }
  }
  const out = new Uint8ClampedArray(size * size * 4);
  for (let o = 0; o < out.length; o += 4) {
    out[o] = background[0]; out[o + 1] = background[1]; out[o + 2] = background[2]; out[o + 3] = 255;
  }
  const scaled = scaleStyle(style, size / 150) || normalizeStyle(style) || { fill: 1, effects: {} };
  return compositeStyleParts(out, size, size, renderLayerStyle(sample, size, size, scaled));
}

// ---------------------------------------------------------------------------
// Styles prêts à l’emploi
// ---------------------------------------------------------------------------
const preset = (id, name, style) => ({ id, name, origin: 'atelier', style: normalizeStyle(style) });
const fxOf = (kind, values) => ({ ...defaultEffect(kind), ...values });

export const BUILTIN_STYLE_PRESETS = [
  preset('atelier.ombre-douce', 'Ombre douce', { effects: { dropShadow: fxOf('dropShadow', { opacity: 0.45, distance: 10, size: 22 }) } }),
  preset('atelier.autocollant', 'Autocollant', { effects: {
    stroke: fxOf('stroke', { size: 8, color: '#ffffff' }),
    dropShadow: fxOf('dropShadow', { opacity: 0.4, distance: 6, size: 12 })
  } }),
  preset('atelier.contour-epais', 'Contour épais', { effects: { stroke: fxOf('stroke', { size: 6, color: '#0c0e11' }) } }),
  preset('atelier.neon', 'Néon', { effects: {
    colorOverlay: fxOf('colorOverlay', { color: '#eafcff' }),
    innerGlow: fxOf('innerGlow', { color: '#7deaff', opacity: 0.8, size: 8 }),
    outerGlow: fxOf('outerGlow', { color: '#22d3ff', opacity: 0.9, spread: 0.12, size: 26 })
  } }),
  preset('atelier.braise', 'Braise', { effects: {
    gradientOverlay: fxOf('gradientOverlay', { color1: '#e5381f', color2: '#ffd24a' }),
    innerGlow: fxOf('innerGlow', { color: '#fff1b8', opacity: 0.55, size: 10 }),
    outerGlow: fxOf('outerGlow', { color: '#ff6a1f', opacity: 0.8, size: 22 })
  } }),
  preset('atelier.or-poli', 'Or poli', { effects: {
    gradientOverlay: fxOf('gradientOverlay', { color1: '#8a5a12', color2: '#ffe08a' }),
    bevel: fxOf('bevel', { depth: 160, size: 7, highlightColor: '#fff6cf', shadowColor: '#3d2504', highlightOpacity: 0.75 }),
    stroke: fxOf('stroke', { size: 2, color: '#5a3a08' }),
    dropShadow: fxOf('dropShadow', { opacity: 0.5, distance: 5, size: 9 })
  } }),
  preset('atelier.relief', 'Relief', { effects: {
    bevel: fxOf('bevel', { depth: 130, size: 10, soften: 1 }),
    dropShadow: fxOf('dropShadow', { opacity: 0.45, distance: 4, size: 8 })
  } }),
  preset('atelier.gravure', 'Gravure', { effects: {
    innerShadow: fxOf('innerShadow', { opacity: 0.7, distance: 3, size: 5 }),
    dropShadow: fxOf('dropShadow', { blendMode: 'screen', color: '#ffffff', opacity: 0.45, distance: 1, size: 0, angle: -60 })
  } }),
  preset('atelier.verre', 'Verre', { fill: 0.22, effects: {
    innerGlow: fxOf('innerGlow', { color: '#ffffff', opacity: 0.45, size: 12 }),
    bevel: fxOf('bevel', { depth: 90, size: 6, soften: 2, shadowOpacity: 0.25 }),
    stroke: fxOf('stroke', { size: 1, position: 'inside', color: '#ffffff', opacity: 0.4 }),
    dropShadow: fxOf('dropShadow', { opacity: 0.3, distance: 8, size: 18 })
  } }),
  preset('atelier.satin-lagune', 'Satin lagune', { effects: {
    colorOverlay: fxOf('colorOverlay', { color: '#1f6f6b' }),
    satin: fxOf('satin', { color: '#0a2b29', opacity: 0.6, distance: 14, size: 16 }),
    bevel: fxOf('bevel', { depth: 80, size: 5, highlightColor: '#b9e6df' })
  } }),
  preset('atelier.rayures', 'Rayures', { effects: {
    patternOverlay: fxOf('patternOverlay', { color1: '#ff8a3d', color2: '#1c2026' }),
    stroke: fxOf('stroke', { size: 3, color: '#1c2026' })
  } }),
  preset('atelier.fantome', 'Fantôme', { fill: 0, effects: {
    stroke: fxOf('stroke', { size: 2, position: 'inside', color: '#ffffff' }),
    outerGlow: fxOf('outerGlow', { color: '#ffffff', opacity: 0.55, size: 16 })
  } })
];
