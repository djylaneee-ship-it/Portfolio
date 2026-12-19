// Sérialisation des projets .vfx (JSON + calques PNG) et ponts avec l’éditeur d’images.
import { createCanvas, loadImageFromUrl, baseName, clamp, uid } from '../core.js';
import { VfxProject } from './store.js';
import {
  createRasterLayer, createVfxLayer, normalizeVfxParams, makeTransform, makeTracks, normalizeBlendMode
} from './model.js';
import { getPreset, VFX_PRESETS } from './presets.js';

export function serializeVfxProject(project) {
  return JSON.stringify({
    app: 'atelier-vfx',
    version: 1,
    name: project.name,
    projectName: project.projectName,
    width: project.width,
    height: project.height,
    fps: project.fps,
    frameCount: project.frameCount,
    loopMode: project.loopMode,
    background: project.background || null,
    activeLayerId: project.activeLayerId,
    layers: project.layers.map((l) => {
      const raw = {
        id: l.id,
        type: l.type,
        name: l.name,
        visible: l.visible,
        blendMode: l.blendMode,
        inPoint: l.inPoint,
        outPoint: l.outPoint,
        transform: l.transform,
        tracks: l.tracks
      };
      if (l.type === 'vfx') {
        raw.preset = l.preset;
        raw.params = l.params;
        raw.loop = l.loop;
      } else if (l.static) {
        raw.static = true;
        raw.data = l.canvas.toDataURL('image/png');
      } else {
        raw.static = false;
        raw.cels = {};
        for (const [frame, canvas] of Object.entries(l.cels || {})) {
          if (canvas) raw.cels[frame] = canvas.toDataURL('image/png');
        }
      }
      return raw;
    })
  });
}

async function loadCanvasFromDataUrl(url, width, height) {
  const img = await loadImageFromUrl(url);
  const c = createCanvas(width, height);
  c.getContext('2d').drawImage(img, 0, 0, width, height);
  return c;
}

export async function parseVfxProject(text, filename = 'projet.vfx') {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Ce fichier .vfx est illisible.');
  }
  if (data?.app !== 'atelier-vfx' || !Array.isArray(data.layers) || !data.width || !data.height) {
    throw new Error('Ce fichier n’est pas un projet VFX The Forge valide.');
  }
  const width = Math.max(1, Math.round(Number(data.width)));
  const height = Math.max(1, Math.round(Number(data.height)));
  const frameCount = clamp(Math.round(Number(data.frameCount) || 48), 1, 300);
  const fps = clamp(Math.round(Number(data.fps) || 24), 1, 60);
  const layers = [];
  for (const raw of data.layers) {
    if (!raw) continue;
    const common = {
      id: raw.id || uid('layer'),
      name: raw.name || 'Calque',
      visible: raw.visible !== false,
      blendMode: normalizeBlendMode(raw.blendMode),
      inPoint: Number.isFinite(raw.inPoint) ? raw.inPoint : 0,
      outPoint: Number.isFinite(raw.outPoint) ? raw.outPoint : frameCount - 1,
      transform: makeTransform(raw.transform),
      tracks: makeTracks(raw.tracks)
    };
    if (raw.type === 'vfx') {
      layers.push(createVfxLayer({
        ...common,
        preset: getPreset(raw.preset) ? raw.preset : VFX_PRESETS[0].id,
        params: normalizeVfxParams(raw.params),
        loop: Boolean(raw.loop)
      }));
    } else if (raw.type === 'raster' || raw.data || raw.cels) {
      if (raw.static !== false && raw.data) {
        const canvas = await loadCanvasFromDataUrl(raw.data, width, height);
        layers.push(createRasterLayer({ ...common, staticLayer: true, canvas }));
      } else if (raw.cels) {
        const cels = {};
        for (const [frame, url] of Object.entries(raw.cels)) {
          if (!url) continue;
          cels[Math.round(Number(frame))] = await loadCanvasFromDataUrl(url, width, height);
        }
        layers.push(createRasterLayer({ ...common, staticLayer: false, cels }));
      }
    }
  }
  const project = new VfxProject({
    name: filename.toLowerCase().endsWith('.vfx') ? filename : filename + '.vfx',
    width, height, fps, frameCount,
    loopMode: data.loopMode,
    background: data.background || null,
    layers,
    projectName: data.projectName || baseName(filename)
  });
  if (data.activeLayerId && layers.some((l) => l.id === data.activeLayerId)) project.activeLayerId = data.activeLayerId;
  project.dirty = false;
  return project;
}

// Crée un projet VFX à partir d’une image (calque de l’éditeur d’images, capture, etc.).
export function projectFromCanvas(source, { name = 'Depuis l’éditeur d’images', layerName = 'Image', maxSide = 1280 } = {}) {
  const sw = source.width, sh = source.height;
  const scale = Math.min(1, maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const canvas = createCanvas(w, h);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, w, h);
  const frameCount = 48;
  const layer = createRasterLayer({ name: layerName, canvas, staticLayer: true, outPoint: frameCount - 1 });
  const project = new VfxProject({ name: name + '.vfx', width: w, height: h, fps: 24, frameCount, layers: [layer], projectName: name });
  return project;
}
