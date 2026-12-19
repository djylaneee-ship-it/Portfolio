// Exports du VFX Studio : GIF animé, feuille de sprites + JSON, séquence PNG (.zip), WebM, image seule.
import { createCanvas, sanitizeFilename } from '../core.js';
import { renderProjectToCanvas, renderVfxFrame } from './render.js';
import { GifEncoder, buildZip, computeSpriteSheetLayout, buildSpriteSheetMeta } from './encode.js';
import { planRobloxFlipbook, mapCellToFrame, buildRobloxLuau } from './roblox.js';

function canvasToBlob(canvas, mime = 'image/png', quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Encodage impossible.'))), mime, quality);
  });
}

const yieldToUi = () => new Promise((resolve) => setTimeout(resolve, 0));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function pickMime(mime) {
  return typeof mime === 'string' && mime ? { type: mime } : undefined;
}

function exportName(project) {
  return sanitizeFilename(project.projectName || project.name || 'vfx', 'vfx');
}

export async function exportVfxFramePng(project, frame = project.currentFrame, { scale = 1, mime = 'image/png' } = {}) {
  const canvas = renderProjectToCanvas(project, frame, { scale });
  return canvasToBlob(canvas, mime, mime === 'image/png' ? undefined : 0.92);
}

export async function exportVfxGif(project, { scale = 1, loop = true, background = null } = {}, onProgress = null) {
  const w = Math.max(1, Math.round(project.width * scale));
  const h = Math.max(1, Math.round(project.height * scale));
  const encoder = new GifEncoder(w, h, { loop: loop ? 0 : 1 });
  const delayMs = 1000 / project.fps;
  const frameCanvas = createCanvas(w, h);
  const fctx = frameCanvas.getContext('2d', { willReadFrequently: true });
  const full = createCanvas(project.width, project.height);
  for (let f = 0; f < project.frameCount; f++) {
    renderVfxFrame(project, f, full);
    fctx.clearRect(0, 0, w, h);
    if (background) {
      fctx.fillStyle = background;
      fctx.fillRect(0, 0, w, h);
    }
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';
    fctx.drawImage(full, 0, 0, w, h);
    const rgba = fctx.getImageData(0, 0, w, h).data;
    encoder.addFrame(rgba, { delayMs, transparent: !background });
    onProgress?.(f + 1, project.frameCount);
    if (f % 2 === 1) await yieldToUi();
  }
  return new Blob([encoder.finish()], pickMime('image/gif'));
}

export async function exportVfxSpriteSheet(project, { scale = 1, columns = 0, background = null } = {}, onProgress = null) {
  const fw = Math.max(1, Math.round(project.width * scale));
  const fh = Math.max(1, Math.round(project.height * scale));
  const layout = computeSpriteSheetLayout(project.frameCount, fw, fh, columns);
  const sheet = createCanvas(layout.width, layout.height);
  const sctx = sheet.getContext('2d');
  const full = createCanvas(project.width, project.height);
  for (let f = 0; f < project.frameCount; f++) {
    renderVfxFrame(project, f, full);
    const x = (f % layout.cols) * fw;
    const y = Math.floor(f / layout.cols) * fh;
    if (background) {
      sctx.fillStyle = background;
      sctx.fillRect(x, y, fw, fh);
    }
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(full, x, y, fw, fh);
    onProgress?.(f + 1, project.frameCount);
    if (f % 3 === 2) await yieldToUi();
  }
  const pngBlob = await canvasToBlob(sheet, 'image/png');
  const base = exportName(project);
  const meta = buildSpriteSheetMeta({
    name: base, count: project.frameCount, frameWidth: fw, frameHeight: fh,
    fps: project.fps, cols: layout.cols, rows: layout.rows, imageName: base + '-spritesheet.png'
  });
  meta.scale = scale;
  meta.sourceWidth = project.width;
  meta.sourceHeight = project.height;
  meta.background = background || null;
  return { pngBlob, jsonText: JSON.stringify(meta, null, 2), meta, layout };
}

export async function exportVfxPngSequence(project, { scale = 1, background = null } = {}, onProgress = null) {
  const fw = Math.max(1, Math.round(project.width * scale));
  const fh = Math.max(1, Math.round(project.height * scale));
  const base = exportName(project);
  const files = [];
  const full = createCanvas(project.width, project.height);
  const frameCanvas = createCanvas(fw, fh);
  const fctx = frameCanvas.getContext('2d');
  for (let f = 0; f < project.frameCount; f++) {
    renderVfxFrame(project, f, full);
    fctx.clearRect(0, 0, fw, fh);
    if (background) {
      fctx.fillStyle = background;
      fctx.fillRect(0, 0, fw, fh);
    }
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';
    fctx.drawImage(full, 0, 0, fw, fh);
    const blob = await canvasToBlob(frameCanvas, 'image/png');
    files.push({ name: base + '_' + String(f + 1).padStart(3, '0') + '.png', data: new Uint8Array(await blob.arrayBuffer()) });
    onProgress?.(f + 1, project.frameCount);
    if (f % 2 === 1) await yieldToUi();
  }
  return new Blob([buildZip(files)], pickMime('application/zip'));
}

export async function exportVfxWebm(project, { scale = 1, background = null } = {}, onProgress = null) {
  if (typeof MediaRecorder === 'undefined' || typeof HTMLCanvasElement === 'undefined' || !HTMLCanvasElement.prototype.captureStream) {
    throw new Error('L’enregistrement WebM n’est pas pris en charge par ce navigateur.');
  }
  const fw = Math.max(1, Math.round(project.width * scale));
  const fh = Math.max(1, Math.round(project.height * scale));
  const canvas = createCanvas(fw, fh);
  const ctx = canvas.getContext('2d');
  const full = createCanvas(project.width, project.height);
  const stream = canvas.captureStream(0);
  const track = stream.getVideoTracks()[0];
  let mime = '';
  try {
    mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || '';
  } catch { mime = ''; }
  const recorder = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 12_000_000 } : undefined);
  const chunks = [];
  recorder.ondataavailable = (evt) => { if (evt.data && evt.data.size) chunks.push(evt.data); };
  const stopped = new Promise((resolve) => { recorder.onstop = resolve; });
  recorder.start();
  const frameMs = 1000 / project.fps;
  const start = performance.now();
  for (let f = 0; f < project.frameCount; f++) {
    renderVfxFrame(project, f, full);
    ctx.clearRect(0, 0, fw, fh);
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, fw, fh);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(full, 0, 0, fw, fh);
    if (typeof track.requestFrame === 'function') track.requestFrame();
    onProgress?.(f + 1, project.frameCount);
    const target = start + (f + 1) * frameMs;
    await sleep(Math.max(0, target - performance.now()));
  }
  await sleep(Math.max(16, frameMs));
  recorder.stop();
  await stopped;
  try { track.stop(); } catch {}
  return new Blob(chunks, { type: 'video/webm' });
}

// Flipbook Roblox : feuille PNG carrée (grille 2×2, 4×4 ou 8×8) + script Luau prêt à coller.
// Les images du projet sont réparties uniformément sur les cases de la grille ; l'image est
// centrée dans chaque case sans déformation (les projets carrés remplissent la case).
export async function exportVfxRobloxFlipbook(project, {
  grid = '4x4', sheetSize = 1024, mode = 'loop', fps = project.fps,
  startRandom = false, assetId = '', background = null
} = {}, onProgress = null) {
  const plan = planRobloxFlipbook({ grid, sheetSize, frameCount: project.frameCount });
  const sheet = createCanvas(plan.sheetWidth, plan.sheetHeight);
  const sctx = sheet.getContext('2d');
  const full = createCanvas(project.width, project.height);
  const fit = Math.min(plan.cellWidth / project.width, plan.cellHeight / project.height);
  const dw = project.width * fit;
  const dh = project.height * fit;
  for (let cell = 0; cell < plan.cells; cell++) {
    const frame = mapCellToFrame(cell, plan.cells, project.frameCount);
    renderVfxFrame(project, frame, full);
    const x = (cell % plan.cols) * plan.cellWidth;
    const y = Math.floor(cell / plan.cols) * plan.cellHeight;
    if (background) {
      sctx.fillStyle = background;
      sctx.fillRect(x, y, plan.cellWidth, plan.cellHeight);
    }
    sctx.imageSmoothingEnabled = true;
    sctx.imageSmoothingQuality = 'high';
    sctx.drawImage(full, x + (plan.cellWidth - dw) / 2, y + (plan.cellHeight - dh) / 2, dw, dh);
    onProgress?.(cell + 1, plan.cells);
    if (cell % 4 === 3) await yieldToUi();
  }
  const pngBlob = await canvasToBlob(sheet, 'image/png');
  const base = exportName(project);
  const luau = buildRobloxLuau({
    projectName: project.projectName || project.name,
    grid: plan.gridId, sheetSize: plan.sheetSize, fps, mode, startRandom, assetId
  });
  return {
    pngBlob,
    luau,
    layout: plan,
    fileName: base + '-flipbook-' + plan.gridId + '.png',
    luauName: base + '-roblox.lua'
  };
}
