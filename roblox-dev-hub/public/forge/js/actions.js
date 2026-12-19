import { store, DocumentSession } from './store.js';
import { bus } from './bus.js';
import {
  uid, createCanvas, cloneCanvas, maskToCanvas, fullMask, invertMask, combineMasks, isMaskEmpty,
  baseName, sanitizeFilename, readFileAsText, readFileAsDataURL, loadImageFromUrl, downloadBlob, emptyMask, maskBounds
} from './core.js';
import {
  applyInvert, applyGrayscale, applySepia, applySharpen, applyThreshold
} from './pixels.js';
import { flattenDocument, fitView, zoomByStep, zoomAt, setZoomDirect, renderMain, drawOverlay, drawLayer, rasterizeLayerCanvas } from './render.js';
import { normalizeStyle, hasVisibleStyle, withEffect, scaleStyle, effectLabel } from './layerfx.js';
import { fontStack, FONTS } from './constants.js';
import { toast } from './ui.js';
import { buildPsd, parsePsd } from './psd.js';
import { projectFromCanvas } from './vfx/serialize.js';
import { vfxStore } from './vfx/store.js';

// ---------------------------------------------------------------------------
// Calques et documents
// ---------------------------------------------------------------------------
export function makeLayer({ name = 'Calque', width, height, canvas = null, fill = null, visible = true, locked = false, opacity = 1, blendMode = 'source-over', meta = null, id = null, style = null }) {
  let c = canvas;
  if (!c) {
    c = createCanvas(width, height);
    if (fill) {
      const ctx = c.getContext('2d');
      ctx.fillStyle = fill;
      ctx.fillRect(0, 0, width, height);
    }
  }
  return { id: id || uid('layer'), name, canvas: c, visible, locked, opacity, blendMode, meta, style: normalizeStyle(style) };
}

export function createBlankDocument({ name = 'Sans titre.atelier', width = 1080, height = 720, background = '#ffffff', projectName = null } = {}) {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const layer = makeLayer({ name: background ? 'Arrière-plan' : 'Calque 1', width: w, height: h, fill: background || null, locked: false });
  return new DocumentSession({ name, width: w, height: h, layers: [layer], projectName: projectName || baseName(name) });
}

export function newDocument(options = {}) {
  const doc = createBlankDocument(options);
  store.addDoc(doc);
  return doc;
}

export async function openImageFile(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageFromUrl(url);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = createCanvas(w, h);
    canvas.getContext('2d').drawImage(img, 0, 0);
    const layer = makeLayer({ name: baseName(file.name) || 'Image', canvas });
    const doc = new DocumentSession({ name: baseName(file.name) + '.atelier', width: w, height: h, layers: [layer], projectName: baseName(file.name) });
    store.addDoc(doc);
    return doc;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function importImageAsLayer(file, doc = store.doc) {
  if (!doc) return openImageFile(file);
  const layer = doc.activeLayer;
  if (layer?.locked) {
    toast('Le calque actif est verrouillé.', 'error');
    return null;
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImageFromUrl(url);
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    const scale = Math.min(1, doc.width / iw, doc.height / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    const c = createCanvas(doc.width, doc.height);
    c.getContext('2d').drawImage(img, (doc.width - dw) / 2, (doc.height - dh) / 2, dw, dh);
    const newLayer = makeLayer({ name: baseName(file.name) || 'Image importée', canvas: c });
    insertAboveActive(doc, newLayer);
    doc.activeLayerId = newLayer.id;
    doc.commit(`Importer « ${newLayer.name} »`);
    store.refresh('import');
    return newLayer;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function insertAboveActive(doc, layer) {
  const idx = doc.layers.findIndex((l) => l.id === doc.activeLayerId);
  if (idx < 0) doc.layers.push(layer);
  else doc.layers.splice(idx + 1, 0, layer);
}

export function nextLayerName(doc, prefix = 'Calque') {
  let max = 0;
  for (const l of doc.layers) {
    const m = new RegExp('^' + prefix + ' (\\d+)$').exec(l.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix} ${max + 1}`;
}

export function addEmptyLayer(doc = store.doc) {
  if (!doc) return null;
  const layer = makeLayer({ name: nextLayerName(doc), width: doc.width, height: doc.height });
  insertAboveActive(doc, layer);
  doc.activeLayerId = layer.id;
  doc.commit('Nouveau calque');
  store.refresh('layers');
  return layer;
}

export function duplicateLayer(doc = store.doc) {
  const layer = doc?.activeLayer;
  if (!doc || !layer) return null;
  const copy = { ...layer, id: uid('layer'), name: `${layer.name} copie`, canvas: cloneCanvas(layer.canvas), meta: layer.meta ? { ...layer.meta } : null };
  insertAboveActive(doc, copy);
  doc.activeLayerId = copy.id;
  doc.commit('Dupliquer le calque');
  store.refresh('layers');
  return copy;
}

export function deleteLayer(doc = store.doc) {
  if (!doc) return false;
  const idx = doc.layers.findIndex((l) => l.id === doc.activeLayerId);
  if (idx < 0) return false;
  if (doc.layers.length === 1) {
    toast('Un document conserve toujours au moins un calque.', 'info');
    return false;
  }
  doc.layers.splice(idx, 1);
  doc.activeLayerId = doc.layers[Math.min(idx, doc.layers.length - 1)].id;
  doc.commit('Supprimer le calque');
  store.refresh('layers');
  return true;
}

export function mergeDown(doc = store.doc) {
  if (!doc) return false;
  const idx = doc.layers.findIndex((l) => l.id === doc.activeLayerId);
  if (idx <= 0) {
    toast('Aucun calque en dessous à fusionner.', 'info');
    return false;
  }
  const top = doc.layers[idx];
  const bottom = doc.layers[idx - 1];
  const merged = createCanvas(doc.width, doc.height);
  const ctx = merged.getContext('2d');
  // Les styles des deux calques sont fusionnés dans les pixels du résultat.
  drawLayer(ctx, { ...bottom, blendMode: 'source-over' });
  drawLayer(ctx, top);
  const result = { ...bottom, canvas: merged, opacity: 1, blendMode: 'source-over', meta: null, style: null };
  doc.layers.splice(idx - 1, 2, result);
  doc.activeLayerId = result.id;
  doc.commit('Fusionner vers le bas');
  store.refresh('layers');
  return true;
}

export function flattenImage(doc = store.doc) {
  if (!doc) return;
  const flat = flattenDocument(doc);
  const layer = makeLayer({ name: 'Arrière-plan', canvas: flat });
  doc.layers = [layer];
  doc.activeLayerId = layer.id;
  doc.selection = null;
  doc.commit('Aplatir l’image');
  store.refresh('layers');
}

export function moveLayer(direction, doc = store.doc) {
  if (!doc) return false;
  const idx = doc.layers.findIndex((l) => l.id === doc.activeLayerId);
  const target = idx + (direction > 0 ? 1 : -1);
  if (idx < 0 || target < 0 || target >= doc.layers.length) return false;
  [doc.layers[idx], doc.layers[target]] = [doc.layers[target], doc.layers[idx]];
  doc.commit(direction > 0 ? 'Monter le calque' : 'Descendre le calque');
  store.refresh('layers');
  return true;
}

export function toggleLayerVisibility(id, doc = store.doc) {
  const layer = doc?.layers.find((l) => l.id === id);
  if (!layer) return;
  layer.visible = !layer.visible;
  doc.commit(layer.visible ? 'Afficher le calque' : 'Masquer le calque');
  store.refresh('layers');
}

export function toggleLayerLock(id, doc = store.doc) {
  const layer = doc?.layers.find((l) => l.id === id);
  if (!layer) return;
  layer.locked = !layer.locked;
  store.refresh('layers');
}

export function renameLayer(id, name, doc = store.doc) {
  const layer = doc?.layers.find((l) => l.id === id);
  const clean = String(name || '').trim();
  if (!layer || !clean || clean === layer.name) return;
  layer.name = clean.slice(0, 80);
  doc.commit('Renommer le calque');
  store.refresh('layers');
}

export function selectLayer(id, doc = store.doc) {
  if (!doc || !doc.layers.some((l) => l.id === id)) return;
  doc.activeLayerId = id;
  store.refresh('select-layer');
}

// ---------------------------------------------------------------------------
// Styles de calque (effets non destructifs)
// ---------------------------------------------------------------------------
let styleClipboard = null;

function styleTarget(doc, layerId) {
  const layer = layerId ? doc?.layers.find((l) => l.id === layerId) : doc?.activeLayer;
  if (!doc || !layer) return null;
  if (layer.locked) {
    toast('Le calque est verrouillé.', 'error');
    return null;
  }
  return layer;
}

export function setLayerStyle(style, { doc = store.doc, layerId = null, label = 'Style de calque' } = {}) {
  const layer = styleTarget(doc, layerId);
  if (!layer) return false;
  layer.style = normalizeStyle(style);
  doc.commit(label);
  store.refresh('style');
  return true;
}

export function clearLayerStyle(doc = store.doc) {
  if (!doc?.activeLayer?.style) {
    toast('Ce calque n’a pas de style.', 'info');
    return false;
  }
  return setLayerStyle(null, { doc, label: 'Effacer le style' });
}

export function toggleLayerEffect(layerId, kind, doc = store.doc) {
  const layer = styleTarget(doc, layerId);
  const current = layer?.style?.effects?.[kind];
  if (!layer || !current) return false;
  layer.style = withEffect(layer.style, kind, { enabled: !current.enabled });
  doc.commit(`${current.enabled ? 'Masquer' : 'Afficher'} l’effet « ${effectLabel(kind)} »`);
  store.refresh('style');
  return true;
}

export function copyLayerStyle(doc = store.doc) {
  const style = doc?.activeLayer?.style;
  if (!style) {
    toast('Ce calque n’a pas de style à copier.', 'info');
    return false;
  }
  styleClipboard = normalizeStyle(style);
  toast('Style de calque copié.', 'success');
  return true;
}

export function hasStyleClipboard() {
  return Boolean(styleClipboard);
}

export function pasteLayerStyle(doc = store.doc) {
  if (!styleClipboard) {
    toast('Aucun style copié.', 'info');
    return false;
  }
  return setLayerStyle(styleClipboard, { doc, label: 'Coller le style' });
}

export function rasterizeLayerStyle(doc = store.doc) {
  const layer = doc?.activeLayer;
  if (!hasVisibleStyle(layer?.style)) {
    toast('Ce calque n’a pas d’effet à pixelliser.', 'info');
    return false;
  }
  if (!styleTarget(doc, null)) return false;
  layer.canvas = rasterizeLayerCanvas(layer);
  layer.style = null;
  doc.commit('Pixelliser le style');
  store.refresh('style');
  return true;
}

// ---------------------------------------------------------------------------
// Sélection
// ---------------------------------------------------------------------------
export function selectAll(doc = store.doc) {
  if (!doc) return;
  doc.selection = fullMask(doc.width, doc.height);
  doc.commit('Tout sélectionner');
  store.refresh('selection');
}

export function deselect(doc = store.doc) {
  if (!doc || !doc.selection) return;
  doc.selection = null;
  doc.commit('Désélectionner');
  store.refresh('selection');
}

export function invertSelection(doc = store.doc) {
  if (!doc) return;
  doc.selection = doc.selection ? invertMask(doc.selection) : fullMask(doc.width, doc.height);
  doc.commit('Inverser la sélection');
  store.refresh('selection');
}

export function applySelectionMask(doc, mask, mode, label = 'Sélection') {
  if (!doc) return;
  if (!mask || isMaskEmpty(mask)) {
    if (mode === 'new') {
      doc.selection = null;
      doc.commit('Désélectionner');
      store.refresh('selection');
    }
    return;
  }
  const next = combineMasks(doc.selection, mask, mode);
  doc.selection = isMaskEmpty(next) ? null : next;
  doc.commit(label);
  store.refresh('selection');
}

// ---------------------------------------------------------------------------
// Fusion d'un rendu modifié avec le calque d'origine, en respectant la sélection
// ---------------------------------------------------------------------------
export function overlayWithMask(base, edited, mask, { opacity = 1, erase = false } = {}) {
  const out = cloneCanvas(base);
  const ctx = out.getContext('2d');
  let src = edited;
  if (mask) {
    src = cloneCanvas(edited);
    const sctx = src.getContext('2d');
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(maskToCanvas(mask, base.width, base.height), 0, 0);
  }
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
  ctx.drawImage(src, 0, 0);
  ctx.restore();
  return out;
}

export function ensureEditableLayer(doc) {
  const layer = doc?.activeLayer;
  if (!doc || !layer) return null;
  if (layer.locked) {
    toast('Le calque actif est verrouillé.', 'error');
    return null;
  }
  return layer;
}

export function previewPixelEffect(doc, layer, baseCanvas, fn) {
  const result = cloneCanvas(baseCanvas);
  const rctx = result.getContext('2d');
  const img = rctx.getImageData(0, 0, result.width, result.height);
  fn(img, { width: result.width, height: result.height });
  rctx.putImageData(img, 0, 0);
  layer.canvas = overlayWithMask(baseCanvas, result, doc.selection, { opacity: 1 });
}

export function previewCanvasEffect(doc, layer, baseCanvas, makeResult) {
  const result = makeResult(baseCanvas);
  layer.canvas = overlayWithMask(baseCanvas, result, doc.selection, { opacity: 1 });
}

export function applyPixelFilter(label, fn, doc = store.doc) {
  const layer = ensureEditableLayer(doc);
  if (!layer) return false;
  const base = layer.canvas;
  previewPixelEffect(doc, layer, base, fn);
  doc.commit(label);
  store.refresh('filter');
  return true;
}

export function filterInvert(doc = store.doc) {
  return applyPixelFilter('Inverser les couleurs', (img) => applyInvert(img.data, img.width, img.height, null), doc);
}
export function filterGrayscale(doc = store.doc) {
  return applyPixelFilter('Niveaux de gris', (img) => applyGrayscale(img.data, img.width, img.height, null), doc);
}
export function filterSepia(doc = store.doc) {
  return applyPixelFilter('Sépia', (img) => applySepia(img.data, img.width, img.height, null), doc);
}
export function filterSharpen(doc = store.doc) {
  return applyPixelFilter('Netteté', (img) => applySharpen(img.data, img.width, img.height, 0.85, null), doc);
}
export function filterThreshold(doc = store.doc) {
  return applyPixelFilter('Noir et blanc', (img) => applyThreshold(img.data, img.width, img.height, 128, null), doc);
}

// ---------------------------------------------------------------------------
// Presse-papiers de pixels, réorganisation des calques et pont vers le VFX Studio
// ---------------------------------------------------------------------------
let pixelsClipboard = null;

export function copyPixels(doc = store.doc) {
  const layer = doc?.activeLayer;
  if (!doc || !layer) return false;
  let sx = 0, sy = 0, sw = doc.width, sh = doc.height;
  if (doc.selection) {
    const b = maskBounds(doc.selection, doc.width, doc.height);
    if (!b) { toast('Rien à copier dans la sélection.', 'info'); return false; }
    sx = b.x; sy = b.y; sw = b.width; sh = b.height;
  }
  const out = createCanvas(sw, sh);
  const ctx = out.getContext('2d');
  const source = hasVisibleStyle(layer.style) ? rasterizeLayerCanvas(layer) : layer.canvas;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);
  if (doc.selection) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(maskToCanvas(doc.selection, doc.width, doc.height), sx, sy, sw, sh, 0, 0, sw, sh);
  }
  pixelsClipboard = { canvas: out, x: sx, y: sy, width: sw, height: sh };
  toast(`Copié : ${sw} × ${sh} px.`, 'success');
  return true;
}

export function hasPixelsClipboard() {
  return Boolean(pixelsClipboard);
}

export function pastePixels(doc = store.doc) {
  if (!pixelsClipboard) {
    toast('Presse-papiers vide : copiez d’abord des pixels (Ctrl+C).', 'info');
    return null;
  }
  if (!doc) return null;
  const src = pixelsClipboard;
  const c = createCanvas(doc.width, doc.height);
  c.getContext('2d').drawImage(src.canvas, src.x, src.y);
  const layer = makeLayer({ name: 'Collage', canvas: c });
  insertAboveActive(doc, layer);
  doc.activeLayerId = layer.id;
  doc.commit('Coller');
  store.refresh('paste');
  toast('Pixels collés sur un nouveau calque.', 'success');
  return layer;
}

// position : « above » = au-dessus du calque cible (indice plus élevé dans layers), « below » = en dessous.
export function reorderLayer(dragId, targetId, position = 'above', doc = store.doc) {
  if (!doc || !dragId || !targetId || dragId === targetId) return false;
  const from = doc.layers.findIndex((l) => l.id === dragId);
  if (from < 0 || !doc.layers.some((l) => l.id === targetId)) return false;
  const [layer] = doc.layers.splice(from, 1);
  const targetIndex = doc.layers.findIndex((l) => l.id === targetId);
  const insertAt = position === 'above' ? targetIndex + 1 : targetIndex;
  doc.layers.splice(insertAt, 0, layer);
  doc.commit('Réorganiser les calques');
  store.refresh('layers');
  return true;
}

// Envoie un calque (pixels + style) ou l’image visible dans un nouveau projet VFX Studio.
export function sendToVfxStudio(kind = 'layer', doc = store.doc) {
  if (!doc) return null;
  const layer = doc.activeLayer;
  let source;
  let projectName;
  let layerName;
  if (kind === 'document' || !layer) {
    source = flattenDocument(doc);
    projectName = `${doc.projectName || 'Image'} — VFX`;
    layerName = 'Image';
  } else {
    source = hasVisibleStyle(layer.style) ? rasterizeLayerCanvas(layer) : layer.canvas;
    projectName = `${doc.projectName || 'Image'} — ${layer.name}`;
    layerName = layer.name;
  }
  const project = projectFromCanvas(source, { name: projectName, layerName });
  vfxStore.addProject(project);
  bus.emit('app:switch-mode', 'vfx');
  toast(`« ${layerName} » envoyé dans VFX Studio.`, 'success');
  return project;
}

// ---------------------------------------------------------------------------
// Remplissage / effacement
// ---------------------------------------------------------------------------
export function fillWithColor(color, doc = store.doc, label = 'Remplir avec l’avant-plan') {
  const layer = ensureEditableLayer(doc);
  if (!layer) return false;
  const base = layer.canvas;
  const fillCanvas = createCanvas(doc.width, doc.height);
  const fctx = fillCanvas.getContext('2d');
  fctx.fillStyle = color;
  fctx.fillRect(0, 0, doc.width, doc.height);
  layer.canvas = overlayWithMask(base, fillCanvas, doc.selection, { opacity: 1 });
  doc.commit(label);
  store.refresh('fill');
  return true;
}

export function clearSelectedPixels(doc = store.doc) {
  const layer = ensureEditableLayer(doc);
  if (!layer) return false;
  const base = layer.canvas;
  const result = cloneCanvas(base);
  const rctx = result.getContext('2d');
  if (doc.selection) {
    const cutout = cloneCanvas(base);
    const cctx = cutout.getContext('2d');
    cctx.globalCompositeOperation = 'destination-in';
    cctx.drawImage(maskToCanvas(doc.selection, doc.width, doc.height), 0, 0);
    rctx.globalCompositeOperation = 'destination-out';
    rctx.drawImage(cutout, 0, 0);
  } else {
    rctx.clearRect(0, 0, doc.width, doc.height);
  }
  layer.canvas = result;
  doc.commit(doc.selection ? 'Effacer la sélection' : 'Effacer le calque');
  store.refresh('clear');
  return true;
}

// ---------------------------------------------------------------------------
// Image : recadrage, rotation, miroir, taille
// ---------------------------------------------------------------------------
export function cropDocument(doc, rect, label = 'Recadrer') {
  if (!doc) return;
  const x = Math.max(0, Math.min(doc.width - 1, Math.round(rect.x)));
  const y = Math.max(0, Math.min(doc.height - 1, Math.round(rect.y)));
  const w = Math.max(1, Math.min(doc.width - x, Math.round(rect.width)));
  const h = Math.max(1, Math.min(doc.height - y, Math.round(rect.height)));
  doc.layers = doc.layers.map((l) => {
    const c = createCanvas(w, h);
    c.getContext('2d').drawImage(l.canvas, -x, -y);
    return { ...l, canvas: c };
  });
  doc.width = w;
  doc.height = h;
  doc.selection = null;
  doc.commit(label);
  store.refresh('crop');
  fitView(doc);
}

export function rotateDocument(doc, degrees) {
  if (!doc) return;
  const oldW = doc.width, oldH = doc.height;
  const swap = Math.abs(degrees) === 90;
  const newW = swap ? oldH : oldW;
  const newH = swap ? oldW : oldH;
  doc.layers = doc.layers.map((l) => {
    const c = createCanvas(newW, newH);
    const ctx = c.getContext('2d');
    if (degrees === 90) { ctx.translate(newW, 0); ctx.rotate(Math.PI / 2); }
    else if (degrees === -90) { ctx.translate(0, newH); ctx.rotate(-Math.PI / 2); }
    else if (degrees === 180) { ctx.translate(newW, newH); ctx.rotate(Math.PI); }
    ctx.drawImage(l.canvas, 0, 0);
    return { ...l, canvas: c };
  });
  doc.width = newW;
  doc.height = newH;
  doc.selection = null;
  doc.commit(degrees === 180 ? 'Rotation 180°' : degrees === 90 ? 'Rotation 90° horaire' : 'Rotation 90° anti-horaire');
  store.refresh('rotate');
  fitView(doc);
}

export function flipDocument(doc, horizontal = true) {
  if (!doc) return;
  doc.layers = doc.layers.map((l) => {
    const c = createCanvas(doc.width, doc.height);
    const ctx = c.getContext('2d');
    if (horizontal) { ctx.translate(doc.width, 0); ctx.scale(-1, 1); }
    else { ctx.translate(0, doc.height); ctx.scale(1, -1); }
    ctx.drawImage(l.canvas, 0, 0);
    return { ...l, canvas: c };
  });
  doc.selection = null;
  doc.commit(horizontal ? 'Miroir horizontal' : 'Miroir vertical');
  store.refresh('flip');
}

export function resizeImage(doc, newW, newH) {
  if (!doc) return;
  const w = Math.max(1, Math.round(newW));
  const h = Math.max(1, Math.round(newH));
  if (w === doc.width && h === doc.height) return;
  // Les tailles des effets suivent le changement d’échelle de l’image.
  const styleFactor = Math.sqrt((w / doc.width) * (h / doc.height));
  doc.layers = doc.layers.map((l) => {
    const c = createCanvas(w, h);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(l.canvas, 0, 0, w, h);
    return { ...l, canvas: c, style: l.style ? scaleStyle(l.style, styleFactor) : l.style };
  });
  doc.width = w;
  doc.height = h;
  doc.selection = null;
  doc.commit(`Redimensionner ${w} × ${h}`);
  store.refresh('resize');
  fitView(doc);
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------
export function renderTextCanvas(doc, { text, x = 0, y = 0, font = 'Georgia', size = 72, bold = true, italic = false, color = '#ffffff', lineHeight = 1.12, align = 'left' }) {
  const c = createCanvas(doc.width, doc.height);
  const ctx = c.getContext('2d');
  ctx.font = `${italic ? 'italic ' : ''}${bold ? '700' : '400'} ${size}px ${fontStack(font)}`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = color;
  const lines = String(text).split(/\r?\n/);
  const step = size * lineHeight;
  let blockTop = y;
  if (align === 'center' || align === 'right') {
    // L'utilisateur clique au centre / à droite : on aligne le bloc autour de x.
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let drawX = x;
    if (align === 'center') drawX = x - ctx.measureText(line).width / 2;
    else if (align === 'right') drawX = x - ctx.measureText(line).width;
    ctx.fillText(line, drawX, blockTop + i * step);
  }
  return c;
}

export function addTextLayer(doc, opts) {
  if (!doc) return null;
  const canvas = renderTextCanvas(doc, opts);
  const clean = String(opts.text).trim();
  if (!clean) return null;
  const snippet = clean.replace(/\s+/g, ' ').slice(0, 22) + (clean.length > 22 ? '…' : '');
  const layer = makeLayer({ name: `Texte · ${snippet}`, canvas, meta: { type: 'text', ...opts } });
  insertAboveActive(doc, layer);
  doc.activeLayerId = layer.id;
  doc.commit('Ajouter du texte');
  store.refresh('text');
  return layer;
}

// ---------------------------------------------------------------------------
// Projet .atelier
// ---------------------------------------------------------------------------
export function serializeProject(doc) {
  return JSON.stringify({
    app: 'atelier',
    version: 1,
    name: doc.name,
    projectName: doc.projectName,
    width: doc.width,
    height: doc.height,
    activeLayerId: doc.activeLayerId,
    layers: doc.layers.map((l) => ({
      id: l.id,
      name: l.name,
      visible: l.visible,
      locked: l.locked,
      opacity: l.opacity,
      blendMode: l.blendMode,
      meta: l.meta || null,
      style: l.style || null,
      data: l.canvas.toDataURL('image/png')
    }))
  });
}

export function saveProject(doc = store.doc) {
  if (!doc) return;
  const blob = new Blob([serializeProject(doc)], { type: 'application/json' });
  downloadBlob(blob, sanitizeFilename(doc.projectName || baseName(doc.name), 'projet') + '.atelier');
  doc.dirty = false;
  store.refresh('save');
  toast('Projet enregistré au format .atelier', 'success');
}

export async function openProjectText(text, filename = 'projet.atelier') {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Ce fichier .atelier est illisible.');
  }
  if (data.app !== 'atelier' || !Array.isArray(data.layers) || !data.width || !data.height) {
    throw new Error('Ce fichier n’est pas un projet The Forge valide.');
  }
  const layers = [];
  for (const raw of data.layers) {
    const img = await loadImageFromUrl(raw.data);
    const c = createCanvas(data.width, data.height);
    c.getContext('2d').drawImage(img, 0, 0);
    layers.push({
      id: raw.id || uid('layer'), name: raw.name || 'Calque', canvas: c,
      visible: raw.visible !== false, locked: Boolean(raw.locked), opacity: Number.isFinite(raw.opacity) ? raw.opacity : 1,
      blendMode: raw.blendMode || 'source-over', meta: raw.meta || null, style: normalizeStyle(raw.style)
    });
  }
  const doc = new DocumentSession({ name: filename.endsWith('.atelier') ? filename : filename + '.atelier', width: data.width, height: data.height, layers, projectName: data.projectName || baseName(filename) });
  if (data.activeLayerId && layers.some((l) => l.id === data.activeLayerId)) doc.activeLayerId = data.activeLayerId;
  store.addDoc(doc);
  return doc;
}

export async function openProjectFile(file) {
  const text = await readFileAsText(file);
  return openProjectText(text, file.name);
}

export async function openPsdFile(file) {
  const buffer = await file.arrayBuffer();
  const parsed = parsePsd(buffer);
  const layers = parsed.layers.length ? parsed.layers.map((l) => {
    const c = createCanvas(parsed.width, parsed.height);
    const ctx = c.getContext('2d');
    if (l.rgba) {
      // parsePsd renvoie déjà un tableau RGBA aux dimensions du document (pixels placés à left/top).
      const img = new ImageData(new Uint8ClampedArray(l.rgba), parsed.width, parsed.height);
      ctx.putImageData(img, 0, 0);
    }
    return makeLayer({ name: l.name || 'Calque', canvas: c, visible: l.visible !== false, opacity: l.opacity ?? 1, blendMode: l.blendMode || 'source-over', locked: false });
  }) : [];
  if (!layers.length && parsed.composite) {
    const c = createCanvas(parsed.width, parsed.height);
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(parsed.composite), parsed.width, parsed.height), 0, 0);
    layers.push(makeLayer({ name: 'Image', canvas: c }));
  }
  if (!layers.length) throw new Error('Ce fichier PSD ne contient aucun calque lisible.');
  const doc = new DocumentSession({ name: baseName(file.name) + '.atelier', width: parsed.width, height: parsed.height, layers, projectName: baseName(file.name) });
  store.addDoc(doc);
  return doc;
}

export async function openAnyFile(file) {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.atelier') || lower.endsWith('.json')) return openProjectFile(file);
  if (lower.endsWith('.psd')) return openPsdFile(file);
  return openImageFile(file);
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------
export async function buildPsdBytes(doc) {
  const composite = flattenDocument(doc).getContext('2d').getImageData(0, 0, doc.width, doc.height).data;
  // Le format PSD d’Atelier n’écrit pas d’effets dynamiques : les styles sont pixellisés dans chaque calque.
  const layers = doc.layers.map((l) => ({
    name: l.name,
    rgba: (hasVisibleStyle(l.style) ? rasterizeLayerCanvas(l) : l.canvas).getContext('2d').getImageData(0, 0, doc.width, doc.height).data,
    opacity: l.opacity,
    visible: l.visible,
    blendMode: l.blendMode
  }));
  return buildPsd({ width: doc.width, height: doc.height, layers, composite });
}

export async function exportDocumentBlob(doc, { format = 'png', quality = 0.92, scale = 1 } = {}) {
  if (format === 'psd') {
    const bytes = await buildPsdBytes(doc);
    return new Blob([bytes], { type: 'image/vnd.adobe.photoshop' });
  }
  const background = format === 'jpeg' ? '#ffffff' : null;
  const canvas = flattenDocument(doc, { scale, background });
  const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
  const blob = await new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Export impossible'))), mime, format === 'png' ? undefined : quality);
  });
  return blob;
}

export function exportExtension(format, doc) {
  return format === 'jpeg' ? 'jpg' : format === 'webp' ? 'webp' : format === 'psd' ? 'psd' : 'png';
}

export async function exportDocument(doc, opts) {
  const blob = await exportDocumentBlob(doc, opts);
  const filename = sanitizeFilename(opts.filename || doc.projectName || baseName(doc.name), 'image') + '.' + exportExtension(opts.format, doc);
  downloadBlob(blob, filename);
  return { blob, filename };
}

// ---------------------------------------------------------------------------
// Vue
// ---------------------------------------------------------------------------
export function undo(doc = store.doc) {
  if (!doc) return false;
  const label = doc.undo();
  if (label === null) { toast('Rien à annuler.', 'info'); return false; }
  store.refresh('history');
  return true;
}

export function redo(doc = store.doc) {
  if (!doc) return false;
  const label = doc.redo();
  if (label === null) { toast('Rien à rétablir.', 'info'); return false; }
  store.refresh('history');
  return true;
}

export function zoomIn(doc = store.doc) { if (doc) zoomByStep(doc, 1); }
export function zoomOut(doc = store.doc) { if (doc) zoomByStep(doc, -1); }
export function zoomTo100(doc = store.doc) { if (doc) setZoomDirect(doc, 1); }
export function toggleGrid(doc = store.doc) {
  if (!doc) return;
  doc.showGrid = !doc.showGrid;
  drawOverlay();
  store.refresh('grid');
}
