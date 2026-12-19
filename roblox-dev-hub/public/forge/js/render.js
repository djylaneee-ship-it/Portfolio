import { store } from './store.js';
import { bus } from './bus.js';
import { clamp, createCanvas, zoomStep, maskBounds } from './core.js';
import { MIN_ZOOM, MAX_ZOOM } from './constants.js';
import { hasVisibleStyle, renderLayerStyle } from './layerfx.js';

let mainCanvas, overlayCanvas, overlayCtx, frame, stage, emptyState;
let overlayDrawer = null;
let antsOffscreen = null;
let antsCtx = null;
let antsImage = null;
let antsPhase = 0;
let frameVisible = true;

export function initRender() {
  mainCanvas = document.getElementById('main-canvas');
  overlayCanvas = document.getElementById('overlay-canvas');
  overlayCtx = overlayCanvas.getContext('2d');
  frame = document.getElementById('canvas-frame');
  stage = document.getElementById('stage');
  emptyState = document.getElementById('stage-empty');
  window.addEventListener('resize', () => {
    const doc = store.doc;
    if (doc && doc.view.fitted) fitView(doc);
    else updateFrame();
  });
  setInterval(() => {
    const doc = store.doc;
    if (doc?.selection && !document.hidden) {
      antsPhase = (antsPhase + 1) % 8;
      drawOverlay();
    }
  }, 150);
}

function ensureAnts(w, h) {
  if (!antsOffscreen || antsOffscreen.width !== w || antsOffscreen.height !== h) {
    antsOffscreen = createCanvas(w, h);
    antsCtx = antsOffscreen.getContext('2d');
    antsImage = antsCtx.createImageData(w, h);
  }
}

function selectionEdges(doc) {
  if (doc._antsSelection === doc.selection && doc._antsEdges) return doc._antsEdges;
  const { width: w, height: h } = doc;
  const mask = doc.selection;
  const edges = [];
  if (mask) {
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const i = row + x;
        if (!mask[i]) continue;
        if (x === 0 || !mask[i - 1] || x === w - 1 || !mask[i + 1] || y === 0 || !mask[i - w] || y === h - 1 || !mask[i + w]) {
          edges.push(x, y);
        }
      }
    }
  }
  doc._antsSelection = mask;
  doc._antsEdges = edges;
  return edges;
}

function drawSelectionAnts(doc, ctx) {
  if (!doc.selection) return;
  const edges = selectionEdges(doc);
  if (!edges.length) return;
  ensureAnts(doc.width, doc.height);
  const data = antsImage.data;
  data.fill(0);
  const w = doc.width;
  for (let i = 0; i < edges.length; i += 2) {
    const x = edges[i];
    const y = edges[i + 1];
    const o = (y * w + x) * 4;
    const light = (x + y + antsPhase) % 8 < 4;
    const v = light ? 255 : 12;
    data[o] = v; data[o + 1] = v; data[o + 2] = v; data[o + 3] = 255;
  }
  antsCtx.putImageData(antsImage, 0, 0);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(antsOffscreen, 0, 0);
  ctx.restore();
}

function drawGrid(doc, ctx) {
  const step = 60;
  const major = 240;
  ctx.save();
  ctx.lineWidth = 1 / Math.max(1, doc.view.zoom * 0.5);
  for (let x = step; x < doc.width; x += step) {
    ctx.strokeStyle = x % major === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.085)';
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, doc.height); ctx.stroke();
  }
  for (let y = step; y < doc.height; y += step) {
    ctx.strokeStyle = y % major === 0 ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.085)';
    ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(doc.width, y); ctx.stroke();
  }
  ctx.restore();
}

export function drawOverlay() {
  const doc = store.doc;
  if (!doc || !overlayCtx) return;
  if (overlayCanvas.width !== doc.width || overlayCanvas.height !== doc.height) {
    overlayCanvas.width = doc.width;
    overlayCanvas.height = doc.height;
  }
  const ctx = overlayCtx;
  ctx.clearRect(0, 0, doc.width, doc.height);
  if (doc.showGrid) drawGrid(doc, ctx);
  drawSelectionAnts(doc, ctx);
  if (overlayDrawer) {
    ctx.save();
    try {
      overlayDrawer(ctx, doc);
    } catch (err) {
      console.error('[The Forge] erreur de dessin de superposition', err);
    }
    ctx.restore();
  }
}

export function setOverlayDrawer(fn) {
  overlayDrawer = fn;
}

// ---------------------------------------------------------------------------
// Styles de calque : le rendu des effets est mis en cache par (canevas, style)
// ---------------------------------------------------------------------------
const FX_CACHE_MAX = 24;
const fxCache = new Map();

function pieceCanvas(data, w, h) {
  const c = createCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return c;
}

// À appeler quand les pixels d’un canevas de calque ont été modifiés sur place.
export function invalidateLayerFx(canvas) {
  if (canvas) fxCache.delete(canvas);
}

export function getStyledParts(layer) {
  const style = layer.style;
  if (!hasVisibleStyle(style)) return null;
  const canvas = layer.canvas;
  const hit = fxCache.get(canvas);
  if (hit && hit.style === style) return hit.parts;
  const { width: w, height: h } = canvas;
  const rgba = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const res = renderLayerStyle(rgba, w, h, style);
  const toPiece = (p) => ({ kind: p.kind, blendMode: p.blendMode, canvas: pieceCanvas(p.data, res.width, res.height) });
  const parts = res.empty ? { empty: true } : {
    x: res.x,
    y: res.y,
    under: res.under.map(toPiece),
    body: pieceCanvas(res.body, res.width, res.height),
    over: res.over.map(toPiece)
  };
  fxCache.delete(canvas);
  fxCache.set(canvas, { style, parts });
  if (fxCache.size > FX_CACHE_MAX) fxCache.delete(fxCache.keys().next().value);
  return parts;
}

// Dessine un calque (contenu + effets) dans ctx ; sx / sy : échelle de destination.
export function drawLayer(ctx, layer, sx = 1, sy = 1) {
  if (!layer.visible || layer.opacity <= 0) return;
  const parts = getStyledParts(layer);
  if (parts && parts.empty) return;
  const draw = (canvas, blendMode, x, y) => {
    ctx.save();
    ctx.globalAlpha = layer.opacity;
    ctx.globalCompositeOperation = blendMode || 'source-over';
    if (sx === 1 && sy === 1) ctx.drawImage(canvas, x, y);
    else ctx.drawImage(canvas, x * sx, y * sy, canvas.width * sx, canvas.height * sy);
    ctx.restore();
  };
  if (!parts) {
    draw(layer.canvas, layer.blendMode, 0, 0);
    return;
  }
  for (const piece of parts.under) draw(piece.canvas, piece.blendMode, parts.x, parts.y);
  draw(parts.body, layer.blendMode, parts.x, parts.y);
  for (const piece of parts.over) draw(piece.canvas, piece.blendMode, parts.x, parts.y);
}

// Calque seul avec ses effets fusionnés dans les pixels (opacité et mode du calque non appliqués).
export function rasterizeLayerCanvas(layer) {
  const out = createCanvas(layer.canvas.width, layer.canvas.height);
  drawLayer(out.getContext('2d'), { ...layer, visible: true, opacity: 1, blendMode: 'source-over' });
  return out;
}

export function compositeToContext(ctx, doc, destW = doc.width, destH = doc.height) {
  ctx.save();
  ctx.clearRect(0, 0, destW, destH);
  const sx = destW / doc.width;
  const sy = destH / doc.height;
  for (const layer of doc.layers) drawLayer(ctx, layer, sx, sy);
  ctx.restore();
}

export function flattenDocument(doc, { scale = 1, background = null } = {}) {
  const out = createCanvas(Math.max(1, Math.round(doc.width * scale)), Math.max(1, Math.round(doc.height * scale)));
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  if (scale === 1) {
    for (const layer of doc.layers) drawLayer(ctx, layer);
  } else {
    const temp = createCanvas(doc.width, doc.height);
    compositeToContext(temp.getContext('2d'), doc);
    ctx.drawImage(temp, 0, 0, out.width, out.height);
  }
  return out;
}

export function renderMain() {
  const doc = store.doc;
  if (!doc) {
    frame.hidden = true;
    emptyState.hidden = false;
    return;
  }
  frame.hidden = false;
  emptyState.hidden = true;
  if (mainCanvas.width !== doc.width || mainCanvas.height !== doc.height) {
    mainCanvas.width = doc.width;
    mainCanvas.height = doc.height;
  }
  const ctx = mainCanvas.getContext('2d');
  compositeToContext(ctx, doc);
  updateFrame();
  drawOverlay();
}

export function updateFrame() {
  const doc = store.doc;
  if (!doc || !frame) return;
  const z = doc.view.zoom;
  frame.style.left = `${doc.view.panX}px`;
  frame.style.top = `${doc.view.panY}px`;
  frame.style.width = `${doc.width * z}px`;
  frame.style.height = `${doc.height * z}px`;
  frame.classList.toggle('pixelated', z >= 2);
  bus.emit('view:change');
}

export function fitView(doc) {
  if (!doc || !stage) return;
  const rect = stage.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;
  const pad = rect.width < 600 ? 22 : 44;
  const z = clamp(Math.min((rect.width - pad * 2) / doc.width, (rect.height - pad * 2) / doc.height), MIN_ZOOM, 4);
  doc.view.zoom = z;
  doc.view.panX = Math.round((rect.width - doc.width * z) / 2);
  doc.view.panY = Math.round((rect.height - doc.height * z) / 2);
  doc.view.fitted = true;
  updateFrame();
}

export function zoomAt(doc, newZoom, clientX = null, clientY = null) {
  if (!doc) return;
  const rect = stage.getBoundingClientRect();
  const ax = clientX == null ? rect.width / 2 : clientX - rect.left;
  const ay = clientY == null ? rect.height / 2 : clientY - rect.top;
  const z = clamp(newZoom, MIN_ZOOM, MAX_ZOOM);
  const docX = (ax - doc.view.panX) / doc.view.zoom;
  const docY = (ay - doc.view.panY) / doc.view.zoom;
  doc.view.zoom = z;
  doc.view.panX = ax - docX * z;
  doc.view.panY = ay - docY * z;
  doc.view.fitted = false;
  updateFrame();
}

export function zoomByStep(doc, direction, clientX = null, clientY = null) {
  if (!doc) return;
  zoomAt(doc, zoomStep(doc.view.zoom, direction), clientX, clientY);
}

export function panBy(doc, dx, dy) {
  if (!doc) return;
  doc.view.panX += dx;
  doc.view.panY += dy;
  doc.view.fitted = false;
  updateFrame();
}

export function setZoomDirect(doc, zoom) {
  if (!doc) return;
  zoomAt(doc, zoom, null, null);
}

export function getStage() { return stage; }
export function getFrame() { return frame; }
export function getOverlayCanvas() { return overlayCanvas; }
export function getMainCanvas() { return mainCanvas; }

bus.on('doc:render', () => {
  const doc = store.doc;
  if (!doc) return;
  if (mainCanvas.width !== doc.width || mainCanvas.height !== doc.height) {
    mainCanvas.width = doc.width;
    mainCanvas.height = doc.height;
  }
  compositeToContext(mainCanvas.getContext('2d'), doc);
  drawOverlay();
});
