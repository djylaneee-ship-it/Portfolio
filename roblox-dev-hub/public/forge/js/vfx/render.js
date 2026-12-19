// Rendu d’une image du projet VFX : composition des calques, transformations, pelure d’oignon et cache.
import { createCanvas, clamp } from '../core.js';
import { evaluateTransform, layerTimeAt, normalizeBlendMode } from './model.js';
import { getPreset } from './presets.js';

const contentCache = new Map();
const CACHE_MAX = 72;

export function invalidateVfxCache(layerId = null) {
  if (!layerId) { contentCache.clear(); return; }
  const prefix = layerId + '|';
  for (const key of [...contentCache.keys()]) if (key.startsWith(prefix)) contentCache.delete(key);
}

export function getVfxContent(layer, project, frame) {
  if (layer.type === 'raster') {
    if (layer.static) return layer.canvas;
    return layer.cels?.[frame] || null;
  }
  const timing = layerTimeAt(layer, project.frameCount, frame);
  if (!timing) return null;
  const preset = getPreset(layer.preset);
  if (!preset) return null;
  const key = layer.id + '|' + (layer.rev || 1) + '|' + frame + '|' + project.width + 'x' + project.height;
  const hit = contentCache.get(key);
  if (hit) {
    contentCache.delete(key);
    contentCache.set(key, hit);
    return hit;
  }
  const canvas = createCanvas(project.width, project.height);
  const ctx = canvas.getContext('2d');
  try {
    preset.render(ctx, project.width, project.height, timing.t, layer.params, { frame, loop: layer.loop });
  } catch (err) {
    console.error('[VFX] erreur de rendu de l’effet', layer.preset, err);
  }
  contentCache.set(key, canvas);
  if (contentCache.size > CACHE_MAX) contentCache.delete(contentCache.keys().next().value);
  return canvas;
}

export function drawLayerContent(ctx, content, project, tr, blendMode, extraAlpha = 1) {
  ctx.save();
  ctx.globalAlpha = clamp((tr.opacity ?? 1) * extraAlpha, 0, 1);
  ctx.globalCompositeOperation = normalizeBlendMode(blendMode);
  ctx.translate(project.width / 2 + (tr.x || 0), project.height / 2 + (tr.y || 0));
  ctx.rotate(((tr.rotation || 0) * Math.PI) / 180);
  const sc = tr.scale ?? 1;
  ctx.scale(sc, sc);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(content, -project.width / 2, -project.height / 2);
  ctx.restore();
}

export function renderVfxFrame(project, frame, target, { onionSkin = false } = {}) {
  if (!project || !target) return target;
  if (target.width !== project.width) target.width = project.width;
  if (target.height !== project.height) target.height = project.height;
  const ctx = target.getContext('2d');
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, project.width, project.height);
  if (project.background) {
    ctx.fillStyle = project.background;
    ctx.fillRect(0, 0, project.width, project.height);
  }
  ctx.restore();
  if (onionSkin) {
    const layer = project.activeLayer;
    if (layer && layer.type === 'raster' && !layer.static) {
      for (const [offset, alpha] of [[-1, 0.3], [1, 0.2]]) {
        const f = frame + offset;
        if (f < 0 || f >= project.frameCount) continue;
        const cel = layer.cels?.[f];
        if (!cel) continue;
        if (!layerTimeAt(layer, project.frameCount, f)) continue;
        const tr = evaluateTransform(layer, f);
        drawLayerContent(ctx, cel, project, { ...tr, opacity: alpha }, 'source-over');
      }
    }
  }
  for (const layer of project.layers) {
    if (!layer.visible) continue;
    const tr = evaluateTransform(layer, frame);
    if ((tr.opacity ?? 1) <= 0.001) continue;
    if (layer.type === 'vfx' && !layerTimeAt(layer, project.frameCount, frame)) continue;
    const content = getVfxContent(layer, project, frame);
    if (!content) continue;
    drawLayerContent(ctx, content, project, tr, layer.blendMode);
  }
  return target;
}

export function renderProjectToCanvas(project, frame, { scale = 1, background = null } = {}) {
  const full = createCanvas(project.width, project.height);
  renderVfxFrame(project, frame, full);
  if (scale === 1 && !background) return full;
  const out = createCanvas(Math.max(1, Math.round(project.width * scale)), Math.max(1, Math.round(project.height * scale)));
  const ctx = out.getContext('2d');
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, out.width, out.height);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(full, 0, 0, out.width, out.height);
  return out;
}

export function renderLayerThumbnail(layer, project, frame = 0, tw = 84, th = 48) {
  const c = createCanvas(tw, th);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const scale = Math.min(tw / project.width, th / project.height);
  const dw = Math.max(1, project.width * scale);
  const dh = Math.max(1, project.height * scale);
  const dx = (tw - dw) / 2;
  const dy = (th - dh) / 2;
  if (layer.type === 'raster') {
    const content = layer.static ? layer.canvas : (layer.cels?.[frame] || Object.values(layer.cels || {})[0] || null);
    if (content) ctx.drawImage(content, dx, dy, dw, dh);
    return c;
  }
  // Les effets procéduraux sont dessinés directement à la taille de la vignette (rapide, pas de canevas pleine résolution).
  const preset = getPreset(layer.preset);
  if (!preset) return c;
  const rw = Math.max(32, Math.min(200, Math.round(dw * 2)));
  const rh = Math.max(18, Math.round(rw * (project.height / project.width)));
  const tmp = createCanvas(rw, rh);
  try {
    preset.render(tmp.getContext('2d'), rw, rh, layer.loop ? 0.35 : 0.55, layer.params, { frame, loop: layer.loop });
    ctx.drawImage(tmp, dx, dy, dw, dh);
  } catch (err) {
    console.error('[VFX] vignette impossible', err);
  }
  return c;
}

// Coins du calque transformé (repère du document), pour le cadre de sélection.
export function layerCorners(project, layer, frame) {
  const tr = evaluateTransform(layer, frame);
  const cx = project.width / 2 + (tr.x || 0);
  const cy = project.height / 2 + (tr.y || 0);
  const rad = ((tr.rotation || 0) * Math.PI) / 180;
  const sc = tr.scale ?? 1;
  const cos = Math.cos(rad) * sc;
  const sin = Math.sin(rad) * sc;
  const hw = project.width / 2;
  const hh = project.height / 2;
  return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].map(([x, y]) => ({ x: cx + x * cos - y * sin, y: cy + x * sin + y * cos }));
}
