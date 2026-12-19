import { MAX_ZOOM, MIN_ZOOM, ZOOM_STEPS } from './constants.js';

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const round = (v, digits = 0) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

export function uid(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${rnd}`;
}

export function normalizeHex(value) {
  if (typeof value !== 'string') return '#000000';
  let hex = value.trim().replace(/^#/, '');
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(hex)) return '#000000';
  return '#' + hex.toLowerCase();
}

export function hexToRgb(hex) {
  const h = normalizeHex(hex).slice(1);
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}

export function rgbToHex(r, g, b) {
  const c = (v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0');
  return '#' + c(r) + c(g) + c(b);
}

export function hexToRgbaString(hex, alpha = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      default: h = (r - g) / d + 4;
    }
    h /= 6;
  }
  return { h: h * 360, s, l };
}

export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  s = clamp(s, 0, 1);
  l = clamp(l, 0, 1);
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const hue2rgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    g: Math.round(hue2rgb(p, q, h) * 255),
    b: Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
  };
}

export function baseName(filename) {
  const name = String(filename || '').split(/[\\/]/).pop() || '';
  return name.replace(/\.[^.]+$/, '');
}

export function sanitizeFilename(name, fallback = 'sans-titre') {
  const clean = String(name || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  return clean || fallback;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  return `${(bytes / 1024 / 1024).toFixed(1)} Mo`;
}

export function zoomStep(zoom, direction) {
  if (direction > 0) return ZOOM_STEPS.find((z) => z > zoom + 0.001) ?? MAX_ZOOM;
  for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
    if (ZOOM_STEPS[i] < zoom - 0.001) return Math.max(ZOOM_STEPS[i], MIN_ZOOM);
  }
  return MIN_ZOOM;
}

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ---------------------------------------------------------------------------
// Masques de sélection (Uint8Array, une valeur 0/255 par pixel)
// ---------------------------------------------------------------------------
export function emptyMask(w, h) {
  return new Uint8Array(w * h);
}

export function fullMask(w, h) {
  return new Uint8Array(w * h).fill(255);
}

export function invertMask(mask) {
  const out = new Uint8Array(mask.length);
  for (let i = 0; i < mask.length; i++) out[i] = 255 - mask[i];
  return out;
}

export function combineMasks(base, other, mode = 'new') {
  if (mode === 'new' || !base) {
    if (mode === 'subtract' || mode === 'intersect') {
      if (!base) return new Uint8Array(other.length);
    }
    return new Uint8Array(other);
  }
  const out = new Uint8Array(base.length);
  for (let i = 0; i < out.length; i++) {
    const a = base[i];
    const b = other[i];
    if (mode === 'add') out[i] = a || b ? 255 : 0;
    else if (mode === 'subtract') out[i] = a && !b ? 255 : 0;
    else if (mode === 'intersect') out[i] = a && b ? 255 : 0;
    else out[i] = b;
  }
  return out;
}

export function maskBounds(mask, w, h) {
  if (!mask) return null;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      if (mask[row + x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

export function isMaskEmpty(mask) {
  if (!mask) return true;
  for (let i = 0; i < mask.length; i++) if (mask[i]) return false;
  return true;
}

export function floodFillMask(data, w, h, sx, sy, tolerance = 32, contiguous = true) {
  const out = new Uint8Array(w * h);
  if (sx < 0 || sy < 0 || sx >= w || sy >= h) return out;
  const start = (sy * w + sx) * 4;
  const sr = data[start], sg = data[start + 1], sb = data[start + 2], sa = data[start + 3];
  const tol = Math.max(0, tolerance);
  const matches = (idx) => {
    const o = idx * 4;
    return Math.abs(data[o] - sr) <= tol &&
      Math.abs(data[o + 1] - sg) <= tol &&
      Math.abs(data[o + 2] - sb) <= tol &&
      Math.abs(data[o + 3] - sa) <= tol;
  };
  if (!contiguous) {
    for (let i = 0; i < w * h; i++) if (matches(i)) out[i] = 255;
    return out;
  }
  const stack = new Int32Array(w * h);
  let top = 0;
  const startIdx = sy * w + sx;
  stack[top++] = startIdx;
  out[startIdx] = 255;
  while (top > 0) {
    const idx = stack[--top];
    const x = idx % w;
    const y = (idx - x) / w;
    if (x > 0) { const n = idx - 1; if (!out[n] && matches(n)) { out[n] = 255; stack[top++] = n; } }
    if (x < w - 1) { const n = idx + 1; if (!out[n] && matches(n)) { out[n] = 255; stack[top++] = n; } }
    if (y > 0) { const n = idx - w; if (!out[n] && matches(n)) { out[n] = 255; stack[top++] = n; } }
    if (y < h - 1) { const n = idx + w; if (!out[n] && matches(n)) { out[n] = 255; stack[top++] = n; } }
  }
  return out;
}

export function arraysEqual(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Utilitaires navigateur (canvas, téléchargement)
// ---------------------------------------------------------------------------
export function createCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function cloneCanvas(source) {
  const c = createCanvas(source.width, source.height);
  c.getContext('2d').drawImage(source, 0, 0);
  return c;
}

export function maskToCanvas(mask, w, h) {
  const c = createCanvas(w, h);
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const o = i * 4;
    d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

export function canvasAlphaToMask(canvas, threshold = 127) {
  const { width: w, height: h } = canvas;
  const data = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] >= threshold ? 255 : 0;
  return mask;
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Lecture impossible'));
    reader.readAsText(file);
  });
}

export function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Lecture impossible'));
    reader.readAsDataURL(file);
  });
}

export function loadImageFromUrl(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image illisible ou format non pris en charge'));
    img.src = url;
  });
}

export function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}
