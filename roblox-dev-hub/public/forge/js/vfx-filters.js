// Effets VFX pour l’éditeur d’images (fonctions pures sur des tampons RGBA, testables dans Node).
import { clamp, hexToRgb } from './core.js';

function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function rnd() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Flou de boîte séparable (deux passes ≈ gaussien) sur un plan de flottants.
export function boxBlurPlane(src, w, h, radius, passes = 2) {
  const r = Math.max(1, Math.round(radius));
  const a = Float32Array.from(src);
  const b = new Float32Array(src.length);
  const div = r * 2 + 1;
  for (let pass = 0; pass < passes; pass++) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      let sum = 0;
      for (let x = -r; x <= r; x++) sum += a[row + clamp(x, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        b[row + x] = sum / div;
        sum += a[row + clamp(x + r + 1, 0, w - 1)] - a[row + clamp(x - r, 0, w - 1)];
      }
    }
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let y = -r; y <= r; y++) sum += b[clamp(y, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = sum / div;
        sum += b[clamp(y + r + 1, 0, h - 1) * w + x] - b[clamp(y - r, 0, h - 1) * w + x];
      }
    }
  }
  return a;
}

// ---------------------------------------------------------------------------
// Niveaux (noir, blanc, gamma) — réglage de base ajouté à l’éditeur d’images
// ---------------------------------------------------------------------------
export function applyLevels(data, w, h, { black = 0, white = 255, gamma = 1 } = {}) {
  const lo = clamp(Number(black) || 0, 0, 254);
  const hi = Math.max(lo + 1, clamp(Number(white) || 255, 1, 255));
  const g = Math.max(0.05, Number(gamma) || 1);
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) {
    const t = clamp((i - lo) / (hi - lo), 0, 1);
    lut[i] = Math.round(255 * Math.pow(t, 1 / g));
  }
  for (let i = 0; i < w * h * 4; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }
}

// ---------------------------------------------------------------------------
// Halo lumineux (bloom) : les zones claires rayonnent autour d’elles
// ---------------------------------------------------------------------------
export function applyBloom(data, w, h, { radius = 14, threshold = 160, strength = 70 } = {}) {
  const thr = clamp(Number(threshold), 0, 254);
  const scale = 255 / (255 - thr);
  const r = Math.max(1, Math.round(Number(radius) || 1));
  const k = Math.max(0, Number(strength)) / 100;
  const total = w * h;
  const pr = new Float32Array(total), pg = new Float32Array(total), pb = new Float32Array(total);
  for (let p = 0, o = 0; p < total; p++, o += 4) {
    const a = data[o + 3] / 255;
    if (a <= 0) continue;
    pr[p] = Math.max(0, data[o] * a - thr) * scale;
    pg[p] = Math.max(0, data[o + 1] * a - thr) * scale;
    pb[p] = Math.max(0, data[o + 2] * a - thr) * scale;
  }
  const br = boxBlurPlane(pr, w, h, r, 2);
  const bg = boxBlurPlane(pg, w, h, r, 2);
  const bb = boxBlurPlane(pb, w, h, r, 2);
  for (let p = 0, o = 0; p < total; p++, o += 4) {
    const gr = br[p] * k * 1.6, gg = bg[p] * k * 1.6, gb = bb[p] * k * 1.6;
    const addA = Math.min(255, Math.max(gr, gg, gb) * 1.25);
    if (addA <= 0.4) continue;
    data[o] = clamp(data[o] + gr, 0, 255);
    data[o + 1] = clamp(data[o + 1] + gg, 0, 255);
    data[o + 2] = clamp(data[o + 2] + gb, 0, 255);
    data[o + 3] = Math.max(data[o + 3], Math.round(addA));
  }
}

// ---------------------------------------------------------------------------
// Contour néon : détection de contours (Sobel) + lueur colorée
// ---------------------------------------------------------------------------
export function applyNeon(data, w, h, { size = 6, color = '#a855f7', strength = 100 } = {}) {
  const total = w * h;
  const lum = new Float32Array(total);
  for (let p = 0, o = 0; p < total; p++, o += 4) {
    lum[p] = (0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2]) * (data[o + 3] / 255);
  }
  const at = (x, y) => lum[clamp(y, 0, h - 1) * w + clamp(x, 0, w - 1)];
  const edges = new Float32Array(total);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const gx = (at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy = (at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1)) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      // Seuil doux : les dégradés lisses ne déclenchent pas de contour, seuls les vrais bords réagissent.
      edges[y * w + x] = Math.min(255, Math.max(0, Math.hypot(gx, gy) / 4.2 - 24) * 1.5);
    }
  }
  const radius = Math.max(1, Math.round(Number(size) || 1));
  const glow = boxBlurPlane(edges, w, h, radius * 1.7, 2);
  const tight = boxBlurPlane(edges, w, h, 1, 1);
  const rgb = hexToRgb(color);
  const k = Math.max(0, Number(strength)) / 100;
  for (let p = 0, o = 0; p < total; p++, o += 4) {
    const glowV = glow[p] * k * 1.7;
    const core = Math.min(255, edges[p] * 1.2 + tight[p] * 0.55) * k;
    if (glowV <= 0.3 && core <= 0.3) continue;
    const addR = (rgb.r * glowV) / 255 + 255 * core * 0.55;
    const addG = (rgb.g * glowV) / 255 + 255 * core * 0.55;
    const addB = (rgb.b * glowV) / 255 + 255 * core * 0.55;
    const addA = Math.min(255, Math.max(addR, addG, addB) * 1.15);
    if (addA <= 0.4) continue;
    data[o] = clamp(data[o] * 0.92 + addR, 0, 255);
    data[o + 1] = clamp(data[o + 1] * 0.92 + addG, 0, 255);
    data[o + 2] = clamp(data[o + 2] * 0.92 + addB, 0, 255);
    data[o + 3] = Math.max(data[o + 3], Math.round(addA));
  }
}

// ---------------------------------------------------------------------------
// Aura énergétique : lueur dégradée autour de la silhouette (canal alpha)
// ---------------------------------------------------------------------------
export function applyAura(data, w, h, { colorA = '#a855f7', colorB = '#22d3ee', intensity = 100, size = 10 } = {}) {
  const total = w * h;
  const alpha = new Float32Array(total);
  for (let p = 0, o = 0; p < total; p++, o += 4) alpha[p] = data[o + 3];
  const radius = clamp(Math.round(Number(size) || 8), 2, 80);
  const soft = boxBlurPlane(alpha, w, h, radius, 2);
  const near = boxBlurPlane(alpha, w, h, Math.max(1, Math.round(radius / 3)), 1);
  const A = hexToRgb(colorA);
  const B = hexToRgb(colorB);
  const k = Math.max(0, Number(intensity)) / 100;
  for (let p = 0, o = 0; p < total; p++, o += 4) {
    const outer = soft[p];
    const inner = near[p];
    const energy = clamp((outer * 1.1 + inner * 0.55) * k, 0, 255);
    if (energy <= 0.4) continue;
    const t = clamp(inner / 255, 0, 1);
    const cr = B.r + (A.r - B.r) * t;
    const cg = B.g + (A.g - B.g) * t;
    const cb = B.b + (A.b - B.b) * t;
    const f = (energy / 255) * 1.55 * k;
    const addR = cr * f, addG = cg * f, addB = cb * f;
    data[o] = clamp(data[o] * 1.02 + addR, 0, 255);
    data[o + 1] = clamp(data[o + 1] * 1.02 + addG, 0, 255);
    data[o + 2] = clamp(data[o + 2] * 1.02 + addB, 0, 255);
    data[o + 3] = Math.max(data[o + 3], Math.round(Math.min(255, energy * 1.2)));
  }
}

// ---------------------------------------------------------------------------
// Glitch chromatique : décalage RVB et bandes horizontales déplacées
// ---------------------------------------------------------------------------
export function applyChromaticGlitch(data, w, h, { shift = 10, bands = 5, seed = 7, strength = 100 } = {}) {
  const src = new Uint8ClampedArray(data);
  const rnd = mulberry32((Math.round(Number(seed) || 1) * 9973 + 17) >>> 0);
  const bandCount = Math.max(1, Math.round(Number(bands) || 1));
  const bandHeight = Math.max(1, Math.ceil(h / bandCount));
  const bandShifts = [];
  for (let i = 0; i < bandCount; i++) {
    const active = rnd() < 0.6;
    bandShifts.push(active ? Math.round((rnd() * 2 - 1) * shift * 3) : 0);
  }
  const sh = Math.round((Number(shift) || 0) * (Math.max(0, Number(strength)) / 100));
  const wrap = (x) => ((x % w) + w) % w;
  for (let y = 0; y < h; y++) {
    const band = Math.min(bandCount - 1, Math.floor(y / bandHeight));
    const bs = bandShifts[band];
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const o = (row + x) * 4;
      const or = (row + wrap(x - sh - bs)) * 4;
      const og = (row + wrap(x - bs)) * 4;
      const ob = (row + wrap(x + sh - bs)) * 4;
      data[o] = src[or];
      data[o + 1] = src[og + 1];
      data[o + 2] = src[ob + 2];
      data[o + 3] = Math.max(src[og + 3], src[or + 3], src[ob + 3]);
    }
  }
}

// ---------------------------------------------------------------------------
// Flou radial (vitesse / zoom) : moyenne des pixels en direction du centre
// ---------------------------------------------------------------------------
export function applyRadialBlur(data, w, h, { amount = 24, steps = 10 } = {}) {
  const src = new Uint8ClampedArray(data);
  const cx = (w - 1) / 2;
  const cy = (h - 1) / 2;
  const amt = clamp(Number(amount) / 100, 0, 0.95);
  const n = Math.max(2, Math.round(Number(steps) || 8));
  if (amt <= 0.001) return;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sr = 0, sg = 0, sb = 0, sa = 0;
      for (let s = 0; s < n; s++) {
        const f = 1 - amt * (s / (n - 1));
        const sx = clamp(Math.round(cx + (x - cx) * f), 0, w - 1);
        const sy = clamp(Math.round(cy + (y - cy) * f), 0, h - 1);
        const o = (sy * w + sx) * 4;
        const a = src[o + 3] / 255;
        sr += src[o] * a;
        sg += src[o + 1] * a;
        sb += src[o + 2] * a;
        sa += a;
      }
      const o = (y * w + x) * 4;
      if (sa <= 0.0001) {
        data[o] = 0; data[o + 1] = 0; data[o + 2] = 0; data[o + 3] = 0;
      } else {
        data[o] = clamp(sr / sa, 0, 255);
        data[o + 1] = clamp(sg / sa, 0, 255);
        data[o + 2] = clamp(sb / sa, 0, 255);
        data[o + 3] = clamp((sa / n) * 255, 0, 255);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Étincelles : étoiles à quatre branches ajoutées sur les zones lumineuses
// ---------------------------------------------------------------------------
export function applySparkles(data, w, h, { count = 36, size = 12, seed = 42, color = '#fff2c4', threshold = 70 } = {}) {
  const rnd = mulberry32((Math.round(Number(seed) || 1) * 7919 + 3) >>> 0);
  const n = Math.max(0, Math.round(Number(count) || 0));
  const thr = clamp(Number(threshold) || 0, 0, 250);
  const candidates = [];
  const stride = Math.max(1, Math.floor(Math.sqrt((w * h) / 6000)));
  for (let p = 0; p < w * h; p += stride) {
    const o = p * 4;
    if (data[o + 3] < 120) continue;
    const l = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    if (l >= thr) candidates.push(p);
  }
  const col = hexToRgb(color);
  const baseSize = Math.max(2, Number(size) || 8);
  for (let i = 0; i < n; i++) {
    let cx, cy;
    if (candidates.length) {
      const p = candidates[Math.floor(rnd() * candidates.length)];
      cx = p % w;
      cy = Math.floor(p / w);
    } else {
      cx = rnd() * w;
      cy = rnd() * h;
    }
    const len = Math.max(2, baseSize * (0.55 + rnd() * 0.9));
    const thick = Math.max(0.9, len * 0.1);
    const alphaK = 0.55 + rnd() * 0.45;
    const x0 = Math.max(0, Math.floor(cx - len - 2));
    const x1 = Math.min(w - 1, Math.ceil(cx + len + 2));
    const y0 = Math.max(0, Math.floor(cy - len - 2));
    const y1 = Math.min(h - 1, Math.ceil(cy + len + 2));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x - cx, dy = y - cy;
        const ax = Math.abs(dx), ay = Math.abs(dy);
        if (ax > len || ay > len) continue;
        const hVal = Math.max(0, 1 - ax / len) * Math.max(0, 1 - ay / thick);
        const vVal = Math.max(0, 1 - ay / len) * Math.max(0, 1 - ax / thick);
        const core = Math.max(0, 1 - Math.hypot(dx, dy) / (len * 0.26));
        const v = clamp((hVal + vVal + core * 0.9) * alphaK, 0, 1);
        if (v < 0.02) continue;
        const o = (y * w + x) * 4;
        data[o] = clamp(data[o] + col.r * v * 1.25, 0, 255);
        data[o + 1] = clamp(data[o + 1] + col.g * v * 1.25, 0, 255);
        data[o + 2] = clamp(data[o + 2] + col.b * v * 1.25, 0, 255);
        data[o + 3] = Math.max(data[o + 3], Math.round(255 * Math.min(1, v * 1.35)));
      }
    }
  }
}
