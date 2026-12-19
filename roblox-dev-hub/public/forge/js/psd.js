import { BLEND_MODES } from './constants.js';

const COMPOSITE_TO_PSD = new Map(BLEND_MODES.map((m) => [m.value, m.psd]));
const PSD_TO_COMPOSITE = new Map(BLEND_MODES.map((m) => [m.psd, m.value]));

class Writer {
  constructor() {
    this.chunks = [];
    this.length = 0;
  }
  push(bytes) {
    this.chunks.push(bytes);
    this.length += bytes.length;
  }
  u8(v) { this.push(Uint8Array.of(v & 255)); }
  u16(v) { this.push(Uint8Array.of((v >>> 8) & 255, v & 255)); }
  i16(v) { this.u16(v < 0 ? v + 65536 : v); }
  u32(v) { this.push(Uint8Array.of((v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255)); }
  i32(v) { this.u32(v < 0 ? v + 4294967296 : v); }
  ascii(str) {
    const arr = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) arr[i] = str.charCodeAt(i) & 255;
    this.push(arr);
  }
  padTo(alignment, value = 0) {
    while (this.length % alignment !== 0) this.u8(value);
  }
  bytes() {
    const out = new Uint8Array(this.length);
    let off = 0;
    for (const c of this.chunks) { out.set(c, off); off += c.length; }
    return out;
  }
}

function cstr(view, offset, length) {
  let s = '';
  for (let i = 0; i < length; i++) s += String.fromCharCode(view.getUint8(offset + i));
  return s;
}

function writePascalName(writer, name) {
  const bytes = [];
  for (let i = 0; i < name.length && bytes.length < 255; i++) {
    const code = name.charCodeAt(i);
    bytes.push(code < 256 ? code : 63);
  }
  writer.u8(bytes.length);
  for (const b of bytes) writer.u8(b);
  while ((1 + bytes.length) % 4 !== 0 && (writer.length % 4) !== 0) writer.u8(0);
  writer.padTo(4);
}

function writeUnicodeName(extra, name) {
  const chars = [...name].slice(0, 255);
  const data = new Writer();
  data.u32(chars.length);
  for (const ch of chars) data.u16(ch.codePointAt(0) > 0xffff ? 63 : ch.codePointAt(0));
  extra.ascii('8BIM');
  extra.ascii('luni');
  extra.u32(data.length);
  extra.push(data.bytes());
  extra.padTo(4);
}

// Encodage PackBits (RLE) d'une ligne : les suites de 3 octets identiques ou plus sont compressées.
function packBitsRow(row) {
  const out = [];
  const n = row.length;
  let i = 0;
  while (i < n) {
    let run = 1;
    while (i + run < n && row[i + run] === row[i] && run < 128) run++;
    if (run >= 3) {
      out.push(257 - run, row[i]);
      i += run;
      continue;
    }
    const start = i;
    let lit = 0;
    while (i < n && lit < 128) {
      if (i + 2 < n && row[i] === row[i + 1] && row[i + 1] === row[i + 2]) break;
      i++;
      lit++;
    }
    out.push(lit - 1);
    for (let k = start; k < start + lit; k++) out.push(row[k]);
  }
  return Uint8Array.from(out);
}

function encodeChannelRLE(plane, width, height) {
  const counts = new Uint8Array(height * 2);
  const rows = [];
  let dataLength = 0;
  for (let y = 0; y < height; y++) {
    const encoded = packBitsRow(plane.subarray(y * width, (y + 1) * width));
    const len = encoded.length;
    counts[y * 2] = (len >>> 8) & 255;
    counts[y * 2 + 1] = len & 255;
    rows.push(encoded);
    dataLength += len;
  }
  const out = new Uint8Array(2 + height * 2 + dataLength);
  out[0] = 0; out[1] = 1; // compression RLE (PackBits)
  out.set(counts, 2);
  let offset = 2 + height * 2;
  for (const row of rows) { out.set(row, offset); offset += row.length; }
  return out;
}

function writeLayerInfo({ width, height, layers }) {
  const records = new Writer();
  const channelData = new Writer();
  const channelIds = [-1, 0, 1, 2];
  const planeSize = width * height;

  for (const layer of layers) {
    // Préparer les quatre canaux (alpha, R, V, B) en RLE avant d'écrire l'enregistrement.
    const encodedChannels = channelIds.map((id) => {
      const plane = new Uint8Array(planeSize);
      const srcOffset = id === -1 ? 3 : id;
      const rgba = layer.rgba;
      for (let p = 0, o = srcOffset; p < planeSize; p++, o += 4) plane[p] = rgba[o] ?? (id === -1 ? 255 : 0);
      return encodeChannelRLE(plane, width, height);
    });
    records.i32(0);
    records.i32(0);
    records.i32(height);
    records.i32(width);
    records.i16(4);
    for (let c = 0; c < channelIds.length; c++) {
      records.i16(channelIds[c]);
      records.u32(encodedChannels[c].length);
    }
    records.ascii('8BIM');
    records.ascii(COMPOSITE_TO_PSD.get(layer.blendMode) || 'norm');
    records.u8(Math.max(0, Math.min(255, Math.round((layer.opacity ?? 1) * 255))));
    records.u8(0); // clipping: base
    records.u8(layer.visible === false ? 0x02 : 0x00);
    records.u8(0); // filler
    const extra = new Writer();
    extra.u32(0); // pas de masque
    extra.u32(0); // pas de plages de fusion
    writePascalName(extra, layer.name || 'Calque');
    writeUnicodeName(extra, layer.name || 'Calque');
    extra.padTo(4);
    records.u32(extra.length);
    records.push(extra.bytes());

    for (const encoded of encodedChannels) channelData.push(encoded);
  }
  const info = new Writer();
  info.i16(-layers.length);
  info.push(records.bytes());
  info.push(channelData.bytes());
  info.padTo(2);
  return info.bytes();
}

function writeMerged(writer, { width, height, composite }) {
  const planeSize = width * height;
  const planes = [];
  for (let c = 0; c < 4; c++) {
    const plane = new Uint8Array(planeSize);
    for (let p = 0, o = c; p < planeSize; p++, o += 4) plane[p] = composite[o] ?? (c === 3 ? 255 : 0);
    planes.push(plane);
  }
  writer.u16(1); // image fusionnée en RLE : tous les compteurs de lignes, puis les lignes
  const encoded = planes.map((plane) => encodeChannelRLE(plane, width, height));
  for (const e of encoded) writer.push(e.subarray(2, 2 + height * 2));
  for (const e of encoded) writer.push(e.subarray(2 + height * 2));
}

export function buildPsd({ width, height, layers = [], composite = null }) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new Error('Dimensions PSD invalides');
  let comp = composite;
  if (!comp) {
    comp = new Uint8ClampedArray(width * height * 4);
    for (let i = 3; i < comp.length; i += 4) comp[i] = 255;
    for (const layer of layers) {
      if (layer.visible === false) continue;
      const src = layer.rgba;
      for (let i = 0; i < comp.length; i += 4) {
        if (!src[i + 3]) continue;
        comp[i] = src[i]; comp[i + 1] = src[i + 1]; comp[i + 2] = src[i + 2];
      }
    }
  }
  const w = new Writer();
  w.ascii('8BPS');
  w.u16(1);
  for (let i = 0; i < 6; i++) w.u8(0);
  w.u16(4); // RVB + alpha fusionné
  w.u32(height);
  w.u32(width);
  w.u16(8);
  w.u16(3); // mode RVB
  w.u32(0); // données de mode couleur
  w.u32(0); // ressources d'image
  const layerInfo = writeLayerInfo({ width, height, layers });
  // Section « calques et masques » : longueur totale, puis bloc d'informations sur les calques, puis masque global.
  w.u32(layerInfo.length + 8);
  w.u32(layerInfo.length);
  w.push(layerInfo);
  w.u32(0); // masque global
  writeMerged(w, { width, height, composite: comp });
  return w.bytes();
}

// ---------------------------------------------------------------------------
// Lecture PSD (RVB / niveaux de gris, 8 bits, compression brute ou PackBits)
// ---------------------------------------------------------------------------
export function decodePackBits(src, offset, expectedLength, target, targetOffset) {
  let i = offset;
  let o = targetOffset;
  const end = targetOffset + expectedLength;
  while (i < src.length && o < end) {
    const n = src[i++];
    if (n < 128) {
      const count = n + 1;
      for (let k = 0; k < count && o < end; k++) target[o++] = src[i++] ?? 0;
    } else if (n > 128) {
      const count = 257 - n;
      const value = src[i++] ?? 0;
      for (let k = 0; k < count && o < end; k++) target[o++] = value;
    }
  }
  return o;
}

function readUnicodeString(view, offset, totalLength) {
  // offset pointe sur le nombre de caractères (uint32)
  const count = view.getUint32(offset);
  const start = offset + 4;
  let s = '';
  for (let i = 0; i < count; i++) {
    const at = start + i * 2;
    if (at + 1 >= view.byteLength) break;
    s += String.fromCharCode(view.getUint16(at));
  }
  return s;
}

function decodeChannel(data, view, offset, length, compression, width, height) {
  const n = width * height;
  const out = new Uint8Array(n);
  if (compression === 0) {
    for (let i = 0; i < n; i++) out[i] = data[offset + i] ?? 0;
    return { out, bytesRead: length };
  }
  if (compression === 1) {
    let pos = offset;
    const counts = new Uint16Array(height);
    for (let y = 0; y < height; y++) { counts[y] = (data[pos] << 8) | data[pos + 1]; pos += 2; }
    let rowPos = offset + height * 2;
    for (let y = 0; y < height; y++) {
      decodePackBits(data, rowPos, width, out, y * width);
      rowPos += counts[y];
    }
    return { out, bytesRead: length };
  }
  const names = { 2: 'ZIP', 3: 'ZIP avec prédiction' };
  throw new Error(`Compression PSD ${names[compression] || compression} non prise en charge. Enregistrez le PSD en RLE (méthode par défaut de Photoshop et Photopea).`);
}

function compositeFromPlanes(planes, width, height, channels, mode) {
  const out = new Uint8ClampedArray(width * height * 4);
  const n = width * height;
  if (mode === 1) {
    // Niveaux de gris : canal 0 = gris, canal 1 = alpha éventuel
    const gray = planes[0];
    const alpha = channels >= 2 ? planes[1] : null;
    for (let p = 0; p < n; p++) {
      const g = gray ? gray[p] : 0;
      const o = p * 4;
      out[o] = g; out[o + 1] = g; out[o + 2] = g; out[o + 3] = alpha ? alpha[p] : 255;
    }
    return out;
  }
  const r = planes[0], g = planes[1], b = planes[2], a = channels >= 4 ? planes[3] : null;
  for (let p = 0; p < n; p++) {
    const o = p * 4;
    out[o] = r ? r[p] : 0; out[o + 1] = g ? g[p] : 0; out[o + 2] = b ? b[p] : 0;
    out[o + 3] = a ? a[p] : 255;
  }
  return out;
}

export function parsePsd(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const need = (n) => { if (pos + n > bytes.length) throw new Error('Fichier PSD tronqué.'); };
  need(26);
  if (cstr(view, 0, 4) !== '8BPS') throw new Error('Ce fichier n’est pas un PSD.');
  pos = 4;
  const version = view.getUint16(pos); pos += 2;
  if (version !== 1) throw new Error('Version PSD non prise en charge.');
  pos += 6;
  const channels = view.getUint16(pos); pos += 2;
  const height = view.getUint32(pos); pos += 4;
  const width = view.getUint32(pos); pos += 4;
  const depth = view.getUint16(pos); pos += 2;
  const mode = view.getUint16(pos); pos += 2;
  if (depth !== 8) throw new Error('Seuls les PSD 8 bits sont pris en charge.');
  if (mode !== 3 && mode !== 1) throw new Error('Seuls les PSD RVB et niveaux de gris sont pris en charge.');
  // Mode couleur
  need(4); const cmLen = view.getUint32(pos); pos += 4 + cmLen;
  // Ressources d'image
  need(4); const resLen = view.getUint32(pos); pos += 4 + resLen;
  // Calques et masques
  need(4); const lmLen = view.getUint32(pos); pos += 4;
  const lmEnd = pos + lmLen;
  const layers = [];
  if (lmLen > 0) {
    need(4); const liLen = view.getUint32(pos); pos += 4;
    const liEnd = pos + liLen;
    if (liLen > 0) {
      need(2); let count = view.getInt16(pos); pos += 2;
      count = Math.abs(count);
      const records = [];
      for (let i = 0; i < count; i++) {
        need(18);
        const top = view.getInt32(pos); pos += 4;
        const left = view.getInt32(pos); pos += 4;
        const bottom = view.getInt32(pos); pos += 4;
        const right = view.getInt32(pos); pos += 4;
        const nCh = view.getInt16(pos); pos += 2;
        const chans = [];
        for (let c = 0; c < nCh; c++) {
          need(6);
          const id = view.getInt16(pos); pos += 2;
          const len = view.getUint32(pos); pos += 4;
          chans.push({ id, len });
        }
        need(12);
        const sig = cstr(view, pos, 4); pos += 4;
        if (sig !== '8BIM') throw new Error('Enregistrement de calque PSD invalide.');
        const blendKey = cstr(view, pos, 4); pos += 4;
        const opacity = view.getUint8(pos) / 255; pos += 1;
        pos += 1; // clipping
        const flags = view.getUint8(pos); pos += 1;
        pos += 1; // filler
        const extraLen = view.getUint32(pos); pos += 4;
        const extraEnd = pos + extraLen;
        need(extraLen);
        const maskLen = view.getUint32(pos); pos += 4 + maskLen;
        const rangesLen = view.getUint32(pos); pos += 4 + rangesLen;
        let name = '';
        if (pos < extraEnd) {
          const nameLen = view.getUint8(pos);
          name = cstr(view, pos + 1, nameLen);
          pos += 1 + nameLen;
          pos += (4 - (pos % 4)) % 4;
        }
        // Informations additionnelles (nom Unicode)
        while (pos + 12 <= extraEnd) {
          const s = cstr(view, pos, 4);
          const key = cstr(view, pos + 4, 4);
          if (s !== '8BIM' && s !== '8B64') { pos += 1; continue; }
          const len = view.getUint32(pos + 8);
          const dataStart = pos + 12;
          if (key === 'luni' && dataStart + len <= extraEnd) {
            const uni = readUnicodeString(view, dataStart, len);
            if (uni) name = uni;
          }
          pos = dataStart + len + (len % 2);
        }
        pos = extraEnd;
        records.push({ top, left, bottom, right, chans, blendKey, opacity, flags, name });
      }
      for (const rec of records) {
        const lw = rec.right - rec.left;
        const lh = rec.bottom - rec.top;
        const channelPlanes = new Map();
        for (const ch of rec.chans) {
          need(2);
          const compression = view.getUint16(pos);
          const dataStart = pos + 2;
          const payloadLen = Math.max(0, ch.len - 2);
          if (lw > 0 && lh > 0 && (ch.id === -1 || ch.id === 0 || ch.id === 1 || ch.id === 2)) {
            const decoded = decodeChannel(bytes, view, dataStart, payloadLen, compression, lw, lh);
            channelPlanes.set(ch.id, decoded.out);
          }
          pos += ch.len;
        }
        if (lw <= 0 || lh <= 0) continue;
        const rgba = new Uint8ClampedArray(width * height * 4);
        const ids = mode === 1 ? { r: 0, g: 0, b: 0 } : { r: 0, g: 1, b: 2 };
        const pr = channelPlanes.get(ids.r);
        const pg = channelPlanes.get(ids.g);
        const pb = channelPlanes.get(ids.b);
        const pa = channelPlanes.get(-1);
        for (let ly = 0; ly < lh; ly++) {
          const dy = rec.top + ly;
          if (dy < 0 || dy >= height) continue;
          for (let lx = 0; lx < lw; lx++) {
            const dx = rec.left + lx;
            if (dx < 0 || dx >= width) continue;
            const si = ly * lw + lx;
            const di = (dy * width + dx) * 4;
            rgba[di] = pr ? pr[si] : 0;
            rgba[di + 1] = pg ? pg[si] : 0;
            rgba[di + 2] = pb ? pb[si] : 0;
            rgba[di + 3] = pa ? pa[si] : 255;
          }
        }
        layers.push({
          name: rec.name || 'Calque',
          left: rec.left, top: rec.top, width: lw, height: lh,
          opacity: rec.opacity, visible: !(rec.flags & 0x02),
          blendMode: PSD_TO_COMPOSITE.get(rec.blendKey) || 'source-over',
          rgba
        });
      }
      pos = liEnd;
    }
    pos = lmEnd;
  }
  // Données d'image fusionnée
  let composite = null;
  if (pos + 2 <= bytes.length) {
    const compression = (bytes[pos] << 8) | bytes[pos + 1];
    pos += 2;
    const planes = [];
    const total = width * height;
    if (compression === 0) {
      for (let c = 0; c < channels; c++) {
        planes.push(bytes.subarray(pos + c * total, pos + (c + 1) * total));
      }
      pos += channels * total;
    } else if (compression === 1) {
      const rowCounts = [];
      for (let c = 0; c < channels; c++) {
        const counts = new Uint16Array(height);
        for (let y = 0; y < height; y++) { counts[y] = (bytes[pos] << 8) | bytes[pos + 1]; pos += 2; }
        rowCounts.push(counts);
      }
      for (let c = 0; c < channels; c++) {
        const plane = new Uint8Array(total);
        for (let y = 0; y < height; y++) {
          const rowLen = rowCounts[c][y];
          decodePackBits(bytes, pos, width, plane, y * width);
          pos += rowLen;
        }
        planes.push(plane);
      }
    } else {
      if (layers.length) {
        composite = null;
      } else {
        throw new Error(`Compression d’image PSD non prise en charge (${compression}).`);
      }
    }
    if (planes.length) composite = compositeFromPlanes(planes, width, height, channels, mode);
  }
  return { width, height, channels, mode, layers, composite };
}
