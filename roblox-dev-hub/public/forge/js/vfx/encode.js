// Encodeurs binaires du VFX Studio (sans dépendance) : GIF animé (LZW), ZIP « store », feuille de sprites.
import { clamp } from '../core.js';

export class ByteWriter {
  constructor(capacity = 1024) {
    this.bytes = new Uint8Array(Math.max(16, capacity));
    this.length = 0;
  }
  ensure(extra) {
    const need = this.length + extra;
    if (need <= this.bytes.length) return;
    let size = this.bytes.length * 2;
    while (size < need) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.bytes.subarray(0, this.length));
    this.bytes = next;
  }
  byte(v) {
    this.ensure(1);
    this.bytes[this.length++] = v & 0xFF;
  }
  u16(v) {
    this.ensure(2);
    this.bytes[this.length++] = v & 0xFF;
    this.bytes[this.length++] = (v >> 8) & 0xFF;
  }
  u32(v) {
    this.ensure(4);
    this.bytes[this.length++] = v & 0xFF;
    this.bytes[this.length++] = (v >>> 8) & 0xFF;
    this.bytes[this.length++] = (v >>> 16) & 0xFF;
    this.bytes[this.length++] = (v >>> 24) & 0xFF;
  }
  string(text) {
    for (let i = 0; i < text.length; i++) this.byte(text.charCodeAt(i) & 0xFF);
  }
  bytesFrom(source) {
    this.ensure(source.length);
    this.bytes.set(source, this.length);
    this.length += source.length;
  }
  toUint8Array() {
    return this.bytes.slice(0, this.length);
  }
}

// ---------------------------------------------------------------------------
// GIF animé : quantification médiane (255 couleurs + transparence) et LZW 8 bits
// ---------------------------------------------------------------------------
function makeBox(bins) {
  let minR = 255, maxR = 0, minG = 255, maxG = 0, minB = 255, maxB = 0, count = 0, sumR = 0, sumG = 0, sumB = 0;
  for (const b of bins) {
    if (b.r < minR) minR = b.r;
    if (b.r > maxR) maxR = b.r;
    if (b.g < minG) minG = b.g;
    if (b.g > maxG) maxG = b.g;
    if (b.b < minB) minB = b.b;
    if (b.b > maxB) maxB = b.b;
    count += b.count;
    sumR += b.r * b.count;
    sumG += b.g * b.count;
    sumB += b.b * b.count;
  }
  return {
    bins, count,
    r: Math.round(sumR / count), g: Math.round(sumG / count), b: Math.round(sumB / count),
    spanR: maxR - minR, spanG: maxG - minG, spanB: maxB - minB,
    range: Math.max(maxR - minR, maxG - minG, maxB - minB)
  };
}

function splitBox(box) {
  const ch = box.spanR >= box.spanG && box.spanR >= box.spanB ? 'r' : box.spanG >= box.spanB ? 'g' : 'b';
  const sorted = [...box.bins].sort((a, b) => a[ch] - b[ch]);
  if (sorted.length < 2) return [box, null];
  const half = box.count / 2;
  let acc = 0;
  let cut = 1;
  for (let i = 0; i < sorted.length - 1; i++) {
    acc += sorted[i].count;
    if (acc >= half) { cut = i + 1; break; }
    cut = i + 1;
  }
  const left = sorted.slice(0, cut);
  const right = sorted.slice(cut);
  if (!left.length || !right.length) return [box, null];
  return [makeBox(left), makeBox(right)];
}

export function quantizeRgba(rgba, maxColors = 255) {
  const total = rgba.length / 4;
  const hist = new Uint32Array(32768);
  let transparent = 0;
  for (let p = 0, o = 0; p < total; p++, o += 4) {
    if (rgba[o + 3] < 128) { transparent++; continue; }
    hist[((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3)]++;
  }
  const bins = [];
  for (let key = 0; key < 32768; key++) {
    const count = hist[key];
    if (!count) continue;
    bins.push({
      key, count,
      r: ((key >> 10) & 31) * 8 + 4,
      g: ((key >> 5) & 31) * 8 + 4,
      b: (key & 31) * 8 + 4
    });
  }
  let boxes = bins.length ? [makeBox(bins)] : [];
  while (boxes.length < maxColors) {
    let best = -1;
    let bestScore = -1;
    for (let i = 0; i < boxes.length; i++) {
      const box = boxes[i];
      if (box.bins.length < 2 || box.range <= 0) continue;
      const score = box.range * Math.log(1 + box.count);
      if (score > bestScore) { bestScore = score; best = i; }
    }
    if (best < 0) break;
    const box = boxes.splice(best, 1)[0];
    const [left, right] = splitBox(box);
    boxes.push(left);
    if (right) boxes.push(right);
    else break;
  }
  const palette = new Uint8Array(256 * 3);
  boxes.forEach((box, i) => {
    palette[i * 3] = clamp(box.r, 0, 255);
    palette[i * 3 + 1] = clamp(box.g, 0, 255);
    palette[i * 3 + 2] = clamp(box.b, 0, 255);
  });
  return { palette, count: boxes.length, transparent };
}

export function mapPixelsToPalette(rgba, palette, count, { transparent = true } = {}) {
  const total = rgba.length / 4;
  const indices = new Uint8Array(total);
  const lut = new Int16Array(32768).fill(-1);
  const pr = new Int32Array(count), pg = new Int32Array(count), pb = new Int32Array(count);
  for (let i = 0; i < count; i++) { pr[i] = palette[i * 3]; pg[i] = palette[i * 3 + 1]; pb[i] = palette[i * 3 + 2]; }
  for (let p = 0, o = 0; p < total; p++, o += 4) {
    if (rgba[o + 3] < 128) {
      indices[p] = transparent ? 255 : 0;
      continue;
    }
    const key = ((rgba[o] >> 3) << 10) | ((rgba[o + 1] >> 3) << 5) | (rgba[o + 2] >> 3);
    let idx = lut[key];
    if (idx < 0) {
      if (count === 0) { idx = 0; }
      else {
        const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
        let best = 0, bestD = Infinity;
        for (let i = 0; i < count; i++) {
          const dr = r - pr[i], dg = g - pg[i], db = b - pb[i];
          const d = dr * dr * 3 + dg * dg * 4 + db * db * 2;
          if (d < bestD) { bestD = d; best = i; if (d === 0) break; }
        }
        idx = best;
      }
      lut[key] = idx;
    }
    indices[p] = idx;
  }
  return indices;
}

export function lzwEncode(indices, minCodeSize = 8) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();
  const raw = new ByteWriter(Math.max(64, indices.length >> 1));
  let bitBuf = 0;
  let bitCount = 0;
  const emit = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      raw.byte(bitBuf & 0xFF);
      bitBuf >>>= 8;
      bitCount -= 8;
    }
  };
  emit(clearCode);
  if (indices.length) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = (prefix << 8) | k;
      const hit = dict.get(key);
      if (hit !== undefined) { prefix = hit; continue; }
      emit(prefix);
      if (nextCode < 4096) {
        const assigned = nextCode++;
        dict.set(key, assigned);
        if (assigned >= (1 << codeSize) && codeSize < 12) codeSize++;
      } else {
        emit(clearCode);
        dict = new Map();
        nextCode = eoiCode + 1;
        codeSize = minCodeSize + 1;
      }
      prefix = k;
    }
    emit(prefix);
  }
  emit(eoiCode);
  if (bitCount > 0) raw.byte(bitBuf & 0xFF);
  const out = new ByteWriter(raw.length + 512);
  out.byte(minCodeSize);
  const bytes = raw.toUint8Array();
  for (let off = 0; off < bytes.length; off += 255) {
    const n = Math.min(255, bytes.length - off);
    out.byte(n);
    out.bytesFrom(bytes.subarray(off, off + n));
  }
  out.byte(0);
  return out.toUint8Array();
}

export class GifEncoder {
  constructor(width, height, { loop = 0 } = {}) {
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.out = new ByteWriter(1 << 18);
    this.frames = 0;
    this.finished = false;
    this.out.string('GIF89a');
    this.out.u16(this.width);
    this.out.u16(this.height);
    this.out.byte(0x70); // pas de table globale, résolution 8 bits
    this.out.byte(0);
    this.out.byte(0);
    // Extension NETSCAPE : boucle (0 = infinie)
    this.out.byte(0x21); this.out.byte(0xFF); this.out.byte(0x0B);
    this.out.string('NETSCAPE2.0');
    this.out.byte(0x03); this.out.byte(0x01);
    this.out.u16(clamp(Math.round(loop), 0, 65535));
    this.out.byte(0);
  }

  addFrame(rgba, { delayMs = 42, transparent = true } = {}) {
    if (this.finished) throw new Error('GIF déjà terminé.');
    const w = this.width, h = this.height;
    if (rgba.length !== w * h * 4) throw new Error('Dimensions d’image incorrectes pour le GIF.');
    const { palette, count } = quantizeRgba(rgba, 255);
    const indices = mapPixelsToPalette(rgba, palette, count, { transparent });
    const delay = Math.max(1, Math.round(delayMs / 10));
    const flags = 0x08 | (transparent ? 0x01 : 0x00); // disposition 2 (effacer) + transparence
    this.out.byte(0x21); this.out.byte(0xF9); this.out.byte(0x04);
    this.out.byte(flags);
    this.out.u16(delay);
    this.out.byte(transparent ? 255 : 0);
    this.out.byte(0);
    this.out.byte(0x2C);
    this.out.u16(0); this.out.u16(0); this.out.u16(w); this.out.u16(h);
    this.out.byte(0x87); // table de couleurs locale, 256 entrées
    this.out.bytesFrom(palette);
    this.out.bytesFrom(lzwEncode(indices, 8));
    this.frames++;
  }

  finish() {
    if (!this.finished) { this.out.byte(0x3B); this.finished = true; }
    return this.out.toUint8Array();
  }
}

export function encodeGif(frames, width, height, { delayMs = 42, loop = 0, transparent = true } = {}) {
  const enc = new GifEncoder(width, height, { loop });
  for (const frame of frames) enc.addFrame(frame, { delayMs, transparent });
  return enc.finish();
}

// ---------------------------------------------------------------------------
// ZIP « store » (sans compression) pour les séquences PNG
// ---------------------------------------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

function encodeText(text) {
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text);
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i) & 0xFF;
  return out;
}

export function buildZip(files) {
  const out = new ByteWriter(1 << 16);
  const central = new ByteWriter(1 << 12);
  // Date fixe (1er janvier 2026, 12:00) pour un résultat reproductible.
  const dosTime = (12 << 11) | (0 << 5) | 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;
  const entries = [];
  for (const file of files) {
    const nameBytes = encodeText(file.name);
    const data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
    const crc = crc32(data);
    const offset = out.length;
    out.u32(0x04034B50);
    out.u16(20); out.u16(0x0800); out.u16(0);
    out.u16(dosTime); out.u16(dosDate);
    out.u32(crc); out.u32(data.length); out.u32(data.length);
    out.u16(nameBytes.length); out.u16(0);
    out.bytesFrom(nameBytes);
    out.bytesFrom(data);
    entries.push({ nameBytes, crc, size: data.length, offset });
  }
  const cdOffset = out.length;
  for (const e of entries) {
    central.u32(0x02014B50);
    central.u16(20); central.u16(20); central.u16(0x0800); central.u16(0);
    central.u16(dosTime); central.u16(dosDate);
    central.u32(e.crc); central.u32(e.size); central.u32(e.size);
    central.u16(e.nameBytes.length); central.u16(0); central.u16(0);
    central.u16(0); central.u16(0); central.u32(0);
    central.u32(e.offset);
    central.bytesFrom(e.nameBytes);
  }
  const cdBytes = central.toUint8Array();
  out.bytesFrom(cdBytes);
  out.u32(0x06054B50);
  out.u16(0); out.u16(0);
  out.u16(entries.length); out.u16(entries.length);
  out.u32(cdBytes.length); out.u32(cdOffset);
  out.u16(0);
  return out.toUint8Array();
}

// ---------------------------------------------------------------------------
// Feuille de sprites
// ---------------------------------------------------------------------------
export function computeSpriteSheetLayout(count, frameWidth, frameHeight, columns = 0) {
  const n = Math.max(1, Math.round(count));
  let cols = Math.round(Number(columns)) || 0;
  if (cols <= 0) cols = Math.ceil(Math.sqrt(n * (frameHeight / Math.max(1, frameWidth))));
  cols = clamp(cols, 1, n);
  const rows = Math.ceil(n / cols);
  return { cols, rows, width: cols * frameWidth, height: rows * frameHeight };
}

export function buildSpriteSheetMeta({ name = 'vfx', count, frameWidth, frameHeight, fps = 24, cols, rows, imageName = null, durationMs = null }) {
  const frameMs = Number((1000 / Math.max(1, fps)).toFixed(3));
  return {
    name,
    image: imageName || (name + '.png'),
    frameCount: count,
    frameWidth,
    frameHeight,
    columns: cols,
    rows,
    fps,
    frameDelayMs: frameMs,
    durationMs: durationMs != null ? durationMs : Math.round(count * frameMs),
    layout: 'rows',
    frames: Array.from({ length: count }, (_, i) => ({
      index: i,
      x: (i % cols) * frameWidth,
      y: Math.floor(i / cols) * frameHeight,
      w: frameWidth,
      h: frameHeight,
      durationMs: frameMs
    }))
  };
}
