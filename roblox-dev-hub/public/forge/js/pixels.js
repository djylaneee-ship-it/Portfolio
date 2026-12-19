import { clamp, rgbToHsl, hslToRgb } from './core.js';

function eachPixel(w, h, mask, fn) {
  for (let p = 0, i = 0; p < w * h; p++, i += 4) {
    if (mask && !mask[p]) continue;
    fn(i, p);
  }
}

export function applyBrightnessContrast(data, w, h, brightness, contrast, mask = null) {
  const b = brightness * 2.55;
  const c = contrast * 1.5;
  const factor = (259 * (c + 255)) / (255 * (259 - c));
  const lut = new Uint8ClampedArray(256);
  for (let i = 0; i < 256; i++) lut[i] = factor * (i - 128) + 128 + b;
  eachPixel(w, h, mask, (i) => {
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  });
}

export function applyHueSaturation(data, w, h, hue, saturation, lightness, mask = null) {
  const sat = 1 + saturation / 100;
  const light = lightness / 100;
  eachPixel(w, h, mask, (i) => {
    if (data[i + 3] === 0) return;
    const hsl = rgbToHsl(data[i], data[i + 1], data[i + 2]);
    const rgb = hslToRgb(hsl.h + hue, clamp(hsl.s * sat, 0, 1), clamp(hsl.l + light, 0, 1));
    data[i] = rgb.r;
    data[i + 1] = rgb.g;
    data[i + 2] = rgb.b;
  });
}

export function applyInvert(data, w, h, mask = null) {
  eachPixel(w, h, mask, (i) => {
    data[i] = 255 - data[i];
    data[i + 1] = 255 - data[i + 1];
    data[i + 2] = 255 - data[i + 2];
  });
}

export function applyGrayscale(data, w, h, mask = null) {
  eachPixel(w, h, mask, (i) => {
    const g = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    data[i] = g; data[i + 1] = g; data[i + 2] = g;
  });
}

export function applySepia(data, w, h, mask = null) {
  eachPixel(w, h, mask, (i) => {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    data[i] = 0.393 * r + 0.769 * g + 0.189 * b;
    data[i + 1] = 0.349 * r + 0.686 * g + 0.168 * b;
    data[i + 2] = 0.272 * r + 0.534 * g + 0.131 * b;
  });
}

export function applyNoise(data, w, h, amount, monochrome = true, mask = null, rng = Math.random) {
  const span = amount * 1.6;
  eachPixel(w, h, mask, (i) => {
    if (data[i + 3] === 0) return;
    if (monochrome) {
      const n = (rng() * 2 - 1) * span;
      data[i] = clamp(data[i] + n, 0, 255);
      data[i + 1] = clamp(data[i + 1] + n, 0, 255);
      data[i + 2] = clamp(data[i + 2] + n, 0, 255);
    } else {
      data[i] = clamp(data[i] + (rng() * 2 - 1) * span, 0, 255);
      data[i + 1] = clamp(data[i + 1] + (rng() * 2 - 1) * span, 0, 255);
      data[i + 2] = clamp(data[i + 2] + (rng() * 2 - 1) * span, 0, 255);
    }
  });
}

export function applySharpen(data, w, h, amount = 1, mask = null) {
  const src = new Uint8ClampedArray(data);
  eachPixel(w, h, mask, (i, p) => {
    if (src[i + 3] === 0) return;
    const x = p % w;
    const y = (p - x) / w;
    const at = (xx, yy, c) => src[(clamp(yy, 0, h - 1) * w + clamp(xx, 0, w - 1)) * 4 + c];
    for (let c = 0; c < 3; c++) {
      const center = src[i + c];
      const neighbors = at(x - 1, y, c) + at(x + 1, y, c) + at(x, y - 1, c) + at(x, y + 1, c);
      data[i + c] = clamp(center * (1 + 4 * amount) - neighbors * amount, 0, 255);
    }
  });
}

export function applyPixelate(data, w, h, block = 8, mask = null) {
  const b = Math.max(1, Math.round(block));
  if (b === 1) return;
  const src = new Uint8ClampedArray(data);
  for (let by = 0; by < h; by += b) {
    for (let bx = 0; bx < w; bx += b) {
      let r = 0, g = 0, bl = 0, a = 0, n = 0;
      const ex = Math.min(w, bx + b);
      const ey = Math.min(h, by + b);
      for (let y = by; y < ey; y++) {
        for (let x = bx; x < ex; x++) {
          const o = (y * w + x) * 4;
          r += src[o]; g += src[o + 1]; bl += src[o + 2]; a += src[o + 3]; n++;
        }
      }
      r /= n; g /= n; bl /= n; a /= n;
      for (let y = by; y < ey; y++) {
        for (let x = bx; x < ex; x++) {
          const p = y * w + x;
          if (mask && !mask[p]) continue;
          const o = p * 4;
          data[o] = r; data[o + 1] = g; data[o + 2] = bl; data[o + 3] = a;
        }
      }
    }
  }
}

export function applyVignette(data, w, h, amount = 50, mask = null) {
  const strength = clamp(amount / 100, 0, 1);
  eachPixel(w, h, mask, (i, p) => {
    if (data[i + 3] === 0) return;
    const x = p % w;
    const y = (p - x) / w;
    const nx = (x / Math.max(1, w - 1) - 0.5) * 2;
    const ny = (y / Math.max(1, h - 1) - 0.5) * 2;
    const d = Math.sqrt(nx * nx + ny * ny) / Math.SQRT2;
    const t = clamp((d - 0.32) / 0.68, 0, 1);
    const falloff = t * t * (3 - 2 * t) * strength;
    const k = 1 - falloff;
    data[i] *= k; data[i + 1] *= k; data[i + 2] *= k;
  });
}

export function applyThreshold(data, w, h, level = 128, mask = null) {
  eachPixel(w, h, mask, (i) => {
    const g = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const v = g >= level ? 255 : 0;
    data[i] = v; data[i + 1] = v; data[i + 2] = v;
  });
}
