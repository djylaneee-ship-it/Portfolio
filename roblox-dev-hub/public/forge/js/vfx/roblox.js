// VFX Roblox : flipbooks (grilles 2×2, 4×4, 8×8), code Luau pour ParticleEmitter et
// bibliothèque de textures procédurales prêtes à importer dans Roblox.
// Module testable dans Node : le canvas n'est utilisé que par renderRobloxTexture().
import { createCanvas, clamp } from '../core.js';
import { createVfxLayer, normalizeVfxParams } from './model.js';
import { getPreset, getPalette } from './presets.js';

// Grilles officielles de ParticleEmitter.FlipbookLayout (enum ParticleFlipbookLayout).
export const ROBLOX_GRIDS = [
  {
    id: '2x2', cols: 2, rows: 2, cells: 4, layout: 'Grid2x2', label: '2×2', imagesLabel: '4 images', fps: 12,
    description: 'Impact court : onde de choc, étincelle brève.'
  },
  {
    id: '4x4', cols: 4, rows: 4, cells: 16, layout: 'Grid4x4', label: '4×4', imagesLabel: '16 images', fps: 24,
    description: 'Le standard des flipbooks : explosions, slash, flammes.'
  },
  {
    id: '8x8', cols: 8, rows: 8, cells: 64, layout: 'Grid8x8', label: '8×8', imagesLabel: '64 images', fps: 30,
    description: 'Animations longues et fluides : portails, orbes.'
  }
];

export const ROBLOX_SHEET_SIZES = [512, 1024, 2048];

// Équivalents des valeurs de l'enum ParticleFlipbookMode.
export const ROBLOX_FLIPBOOK_MODES = [
  { id: 'loop', label: 'Boucle', roblox: 'Loop', detail: 'Joue en boucle : idéal pour les effets continus (flammes, auras).' },
  { id: 'oneshot', label: 'Une fois', roblox: 'OneShot', detail: 'Joue une seule fois sur la durée de vie de la particule : explosions, impacts.' },
  { id: 'pingpong', label: 'Aller-retour', roblox: 'PingPong', detail: 'Lecture avant puis arrière, sans coupure brutale.' },
  { id: 'random', label: 'Aléatoire', roblox: 'Random', detail: 'Images mélangées avec fondu : textures organiques (fumée, feu).' }
];

export function getRobloxGrid(id) {
  return ROBLOX_GRIDS.find((g) => g.id === id) || ROBLOX_GRIDS[1];
}

export function getRobloxFlipbookMode(id) {
  return ROBLOX_FLIPBOOK_MODES.find((m) => m.id === id) || ROBLOX_FLIPBOOK_MODES[0];
}

export function gridForFrameCount(frameCount) {
  const n = Math.round(Number(frameCount) || 0);
  if (n === 4) return '2x2';
  if (n === 64) return '8x8';
  return '4x4';
}

// Associe une case de la grille (0 à cellules-1) à une image du projet : lecture répartie
// uniformément sur les images disponibles, pour que les projets non carrés restent animés.
export function mapCellToFrame(cell, cellCount, frameCount) {
  const cells = Math.max(1, Math.round(cellCount));
  const frames = Math.max(1, Math.round(frameCount));
  const c = clamp(Math.round(cell), 0, cells - 1);
  return clamp(Math.floor((c * frames) / cells), 0, frames - 1);
}

export function planRobloxFlipbook({ grid = '4x4', sheetSize = 1024, frameCount = 16 } = {}) {
  const g = getRobloxGrid(grid);
  const requested = Math.round(Number(sheetSize) || 1024);
  // La feuille doit être un multiple exact de la grille (Roblox : FlipbookIncompatible sinon).
  const size = Math.max(g.cols, Math.floor(requested / g.cols) * g.cols);
  return {
    gridId: g.id,
    cols: g.cols,
    rows: g.rows,
    cells: g.cells,
    layout: g.layout,
    sheetSize: size,
    sheetWidth: size,
    sheetHeight: size,
    cellWidth: size / g.cols,
    cellHeight: size / g.rows,
    frameCount: Math.max(1, Math.round(Number(frameCount) || g.cells))
  };
}

export function normalizeRobloxAssetId(value) {
  const raw = String(value ?? '').trim();
  const match = /(\d+)\s*$/.exec(raw);
  return 'rbxassetid://' + (match ? match[1] : '0');
}

const luaNumber = (value) => {
  const fixed = (Math.round(value * 1000) / 1000).toString();
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
};

// Génère un script Luau prêt à coller dans un Script placé sous un Attachment ou un BasePart.
export function buildRobloxLuau({
  projectName = 'Flipbook Roblox', grid = '4x4', sheetSize = 1024, fps = 24,
  mode = 'loop', startRandom = false, assetId = ''
} = {}) {
  const plan = planRobloxFlipbook({ grid, sheetSize });
  const g = getRobloxGrid(plan.gridId);
  const m = getRobloxFlipbookMode(mode);
  const rate = clamp(Math.round(Number(fps) || 24), 1, 30); // Roblox plafonne FlipbookFramerate à 30 i/s
  const duration = luaNumber(plan.cells / rate);
  const safeName = String(projectName || 'Flipbook Roblox').replace(/[\r\n]+/g, ' ');
  const lines = [
    '-- The Forge — Flipbook Roblox : ' + safeName,
    '-- Feuille ' + plan.sheetSize + 'x' + plan.sheetSize + ' px · grille ' + g.label + ' (' + plan.cells + ' images) · ' + rate + ' images/s',
    '-- 1) Téléversez le PNG dans Roblox (Tableau de bord > Créations > Assets > Importer une image).',
    '-- 2) Collez l’identifiant de l’image ci-dessous, puis placez ce script sous un Attachment ou un BasePart.',
    '',
    'local ID_IMAGE = "' + normalizeRobloxAssetId(assetId) + '"',
    '',
    'local emitter = Instance.new("ParticleEmitter")',
    'emitter.Texture = ID_IMAGE',
    'emitter.FlipbookLayout = Enum.ParticleFlipbookLayout.' + g.layout,
    'emitter.FlipbookMode = Enum.ParticleFlipbookMode.' + m.roblox,
    'emitter.FlipbookFramerate = NumberRange.new(' + rate + ', ' + rate + ')' + (m.id === 'oneshot' ? ' -- ignoré en OneShot : la vitesse suit Lifetime' : ' -- Roblox plafonne à 30 i/s'),
    'emitter.FlipbookBlendFrames = false',
    'emitter.FlipbookStartRandom = ' + (startRandom ? 'true' : 'false'),
    'emitter.Lifetime = NumberRange.new(' + duration + ', ' + duration + ') -- ' + plan.cells + ' images à ' + rate + ' i/s',
    'emitter.Rate = 0',
    'emitter.LightEmission = 1',
    'emitter.LightInfluence = 0',
    'emitter.Transparency = NumberSequence.new({',
    '\tNumberSequenceKeypoint.new(0, 0),',
    '\tNumberSequenceKeypoint.new(1, 1)',
    '})',
    'emitter.Parent = script.Parent',
    'emitter:Emit(1)',
    '',
    'return emitter'
  ];
  return lines.join('\n') + '\n';
}

// ---------------------------------------------------------------------------
// Modèles de flipbooks Roblox (mêmes effets procéduraux que le VFX Studio, adaptés aux grilles)
// ---------------------------------------------------------------------------
export const ROBLOX_TEMPLATES = [
  {
    id: 'rb-burst', name: 'Éclat d’énergie', description: 'Explosion radiale violette et cyan.', palette: 'energie', grid: '4x4', fps: 24,
    layers: [{ preset: 'shockwave', loop: false, intensity: 90 }, { preset: 'energyBurst', loop: false, intensity: 100 }]
  },
  {
    id: 'rb-shockwave', name: 'Onde de choc', description: '4 images : impact rapide pour projectile ou sort.', palette: 'foudre', grid: '2x2', fps: 12,
    layers: [{ preset: 'shockwave', loop: false, intensity: 100 }]
  },
  {
    id: 'rb-slash', name: 'Slash néon', description: 'Tranchant lumineux et lignes de vitesse.', palette: 'energie', grid: '4x4', fps: 24,
    layers: [{ preset: 'speedLines', loop: true, intensity: 70, transform: { opacity: 0.55 } }, { preset: 'slash', loop: false, intensity: 100 }]
  },
  {
    id: 'rb-portal', name: 'Portail arcanique', description: 'Vortex tourbillonnant, braises et étoiles.', palette: 'arcane', grid: '4x4', fps: 24,
    layers: [{ preset: 'sparkles', loop: true, intensity: 70, speed: 60, transform: { opacity: 0.8 } }, { preset: 'embers', loop: true, intensity: 75 }, { preset: 'portal', loop: true, intensity: 100 }]
  },
  {
    id: 'rb-fire', name: 'Flamme', description: 'Flamme vivante en boucle pour torches et brasiers.', palette: 'feu', grid: '4x4', fps: 24,
    layers: [{ preset: 'fire', loop: true, intensity: 100 }]
  },
  {
    id: 'rb-smoke', name: 'Fumée', description: 'Volutes continues pour cheminées et impacts.', palette: 'fumee', grid: '4x4', fps: 24,
    layers: [{ preset: 'smoke', loop: true, intensity: 100 }]
  },
  {
    id: 'rb-sparkles', name: 'Étoiles scintillantes', description: '4 images dorées, boucle légère.', palette: 'or', grid: '2x2', fps: 12,
    layers: [{ preset: 'sparkles', loop: true, intensity: 90 }]
  },
  {
    id: 'rb-lightning', name: 'Éclair', description: 'Éclair ramifié pour orages et attaques.', palette: 'foudre', grid: '4x4', fps: 24,
    layers: [{ preset: 'lightning', loop: false, intensity: 100 }]
  },
  {
    id: 'rb-plasma', name: 'Orbe de plasma', description: '64 images : orbe pulsant haute définition.', palette: 'energie', grid: '8x8', fps: 30,
    layers: [{ preset: 'plasmaOrb', loop: true, intensity: 100 }]
  }
];

export function getRobloxTemplate(id) {
  return ROBLOX_TEMPLATES.find((t) => t.id === id) || ROBLOX_TEMPLATES[0];
}

export function buildRobloxProjectPlan({ grid = null, templateId = 'rb-burst', fps = null } = {}) {
  const template = getRobloxTemplate(templateId);
  const gridId = grid || template.grid;
  const g = getRobloxGrid(gridId);
  return {
    gridId: g.id,
    cols: g.cols,
    rows: g.rows,
    cells: g.cells,
    width: 1024 / g.cols,
    height: 1024 / g.cols,
    fps: clamp(Math.round(Number(fps) || template.fps || 24), 1, 30),
    frameCount: g.cells
  };
}

export function buildRobloxTemplateLayers(templateId, frameCount, { fps = 24 } = {}) {
  const template = getRobloxTemplate(templateId);
  const palette = getPalette(template.palette);
  const outPoint = Math.max(0, frameCount - 1);
  return template.layers.map((spec, index) => {
    const preset = getPreset(spec.preset) || getPreset('energyBurst');
    const params = normalizeVfxParams({
      ...preset.defaults,
      colorA: palette.colors[0], colorB: palette.colors[1], colorC: palette.colors[2],
      seed: 7 + index * 13,
      ...(spec.intensity != null ? { intensity: spec.intensity } : {}),
      ...(spec.speed != null ? { speed: spec.speed } : {})
    });
    const layer = createVfxLayer({
      name: preset.name,
      preset: preset.id,
      params,
      inPoint: 0,
      outPoint,
      loop: spec.loop ?? preset.ambient,
      transform: spec.transform || {},
      blendMode: spec.blendMode || 'source-over'
    });
    layer.rev = 1;
    return layer;
  });
}

// ---------------------------------------------------------------------------
// Textures Roblox procédurales : dessinées en blanc sur fond transparent (256 × 256),
// pour être teintées dans Roblox via ParticleEmitter.Color / LightEmission.
// ---------------------------------------------------------------------------
function white(alpha) {
  return 'rgba(255,255,255,' + clamp(alpha, 0, 1).toFixed(3) + ')';
}

function radial(ctx, cx, cy, r, stops) {
  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const [offset, alpha] of stops) grad.addColorStop(offset, white(alpha));
  ctx.fillStyle = grad;
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
}

function drawGlow(ctx) {
  radial(ctx, 128, 128, 128, [[0, 1], [0.16, 0.94], [0.42, 0.42], [0.72, 0.12], [1, 0]]);
}

function drawSpark(ctx) {
  radial(ctx, 128, 128, 128, [[0, 0.5], [0.35, 0.16], [1, 0]]);
  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.95)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(128, 6); ctx.lineTo(137, 117); ctx.lineTo(250, 128); ctx.lineTo(137, 139);
  ctx.lineTo(128, 250); ctx.lineTo(119, 139); ctx.lineTo(6, 128); ctx.lineTo(119, 117);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  radial(ctx, 128, 128, 44, [[0, 1], [0.45, 0.85], [1, 0]]);
}

function starPath(ctx, cx, cy, outer, inner, points = 5, rotation = -Math.PI / 2) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function drawStar(ctx) {
  radial(ctx, 128, 128, 128, [[0, 0.35], [0.5, 0.12], [1, 0]]);
  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 16;
  starPath(ctx, 128, 134, 104, 46);
  const grad = ctx.createRadialGradient(128, 122, 4, 128, 134, 104);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.92)');
  grad.addColorStop(1, 'rgba(255,255,255,0.66)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
}

function drawRing(ctx) {
  radial(ctx, 128, 128, 128, [[0, 0.16], [0.6, 0.1], [1, 0]]);
  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 18;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 18;
  ctx.beginPath(); ctx.arc(128, 128, 86, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.arc(128, 128, 64, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(128, 128, 108, 0, Math.PI * 2); ctx.stroke();
}

function drawSmoke(ctx) {
  let seed = 91;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const puffs = [];
  for (let i = 0; i < 11; i++) {
    const a = rnd() * Math.PI * 2;
    const dist = rnd() * 52;
    puffs.push({ x: 128 + Math.cos(a) * dist, y: 128 + Math.sin(a) * dist, r: 44 + rnd() * 34, alpha: 0.2 + rnd() * 0.16 });
  }
  puffs.sort((a, b) => b.r - a.r);
  for (const p of puffs) {
    const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
    grad.addColorStop(0, white(p.alpha * 1.25));
    grad.addColorStop(0.5, white(p.alpha * 0.7));
    grad.addColorStop(1, white(0));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  radial(ctx, 128, 128, 60, [[0, 0.22], [1, 0]]);
}

function flamePath(ctx, top, bottom, halfWidth) {
  ctx.beginPath();
  ctx.moveTo(128, top);
  ctx.bezierCurveTo(128 + halfWidth, top + (bottom - top) * 0.34, 128 + halfWidth * 1.05, bottom - (bottom - top) * 0.28, 128, bottom);
  ctx.bezierCurveTo(128 - halfWidth * 1.05, bottom - (bottom - top) * 0.28, 128 - halfWidth, top + (bottom - top) * 0.34, 128, top);
  ctx.closePath();
}

function drawFlame(ctx) {
  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.8)';
  ctx.shadowBlur = 14;
  flamePath(ctx, 14, 236, 66);
  const grad = ctx.createRadialGradient(128, 176, 6, 128, 150, 132);
  grad.addColorStop(0, 'rgba(255,255,255,0.98)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.72)');
  grad.addColorStop(1, 'rgba(255,255,255,0.2)');
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.restore();
  flamePath(ctx, 96, 222, 34);
  const core = ctx.createRadialGradient(128, 180, 2, 128, 170, 80);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.6, 'rgba(255,255,255,0.8)');
  core.addColorStop(1, 'rgba(255,255,255,0.15)');
  ctx.fillStyle = core;
  ctx.fill();
}

function drawStreak(ctx) {
  ctx.save();
  ctx.translate(128, 128);
  ctx.scale(1, 0.2);
  radial(ctx, 0, 0, 120, [[0, 1], [0.28, 0.86], [0.62, 0.36], [1, 0]]);
  ctx.restore();
  const line = ctx.createLinearGradient(6, 0, 250, 0);
  line.addColorStop(0, white(0));
  line.addColorStop(0.22, white(0.5));
  line.addColorStop(0.5, white(1));
  line.addColorStop(0.78, white(0.5));
  line.addColorStop(1, white(0));
  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.8)';
  ctx.shadowBlur = 14;
  ctx.fillStyle = line;
  ctx.beginPath();
  ctx.ellipse(128, 128, 122, 7, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBolt(ctx) {
  const main = [[152, 8], [96, 84], [132, 92], [78, 150], [116, 156], [60, 248]];
  const branch = [[116, 156], [168, 198], [182, 236]];
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(255,255,255,0.95)';
  ctx.shadowBlur = 20;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 11;
  ctx.beginPath();
  main.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.lineWidth = 6;
  ctx.beginPath();
  branch.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.restore();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  main.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  radial(ctx, 128, 128, 120, [[0, 0.2], [1, 0]]);
}

function drawMagicCircle(ctx) {
  ctx.save();
  ctx.shadowColor = 'rgba(255,255,255,0.85)';
  ctx.shadowBlur = 10;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(128, 128, 102, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.arc(128, 128, 84, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2;
  for (let t = 0; t < 2; t++) {
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + t * Math.PI + (i * Math.PI * 2) / 3;
      const x = 128 + Math.cos(a) * 84;
      const y = 128 + Math.sin(a) * 84;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.stroke();
  }
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(128, 128, 58, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    ctx.beginPath();
    ctx.arc(128 + Math.cos(a) * 93, 128 + Math.sin(a) * 93, i % 3 === 0 ? 4 : 2.4, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  radial(ctx, 128, 128, 60, [[0, 0.7], [0.6, 0.25], [1, 0]]);
}

function drawSnow(ctx) {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffffff';
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 12;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 2;
    const ex = 128 + Math.cos(a) * 100;
    const ey = 128 + Math.sin(a) * 100;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(ex, ey); ctx.stroke();
    for (const [dist, len] of [[58, 24], [82, 16]]) {
      const bx = 128 + Math.cos(a) * dist;
      const by = 128 + Math.sin(a) * dist;
      ctx.lineWidth = 3.4;
      for (const side of [-1, 1]) {
        const ba = a + (side * Math.PI) / 4;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(bx + Math.cos(ba) * len, by + Math.sin(ba) * len); ctx.stroke();
      }
    }
  }
  ctx.restore();
  radial(ctx, 128, 128, 34, [[0, 0.8], [1, 0]]);
}

function drawShock(ctx) {
  radial(ctx, 128, 128, 110, [[0, 0.14], [0.55, 0.18], [1, 0]]);
  ctx.save();
  ctx.translate(128, 128);
  ctx.scale(1, 0.56);
  ctx.shadowColor = 'rgba(255,255,255,0.9)';
  ctx.shadowBlur = 16;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 17;
  ctx.beginPath(); ctx.arc(0, 0, 102, 0, Math.PI * 2); ctx.stroke();
  ctx.shadowBlur = 8;
  ctx.strokeStyle = 'rgba(255,255,255,0.5)';
  ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(0, 0, 74, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}

function drawDust(ctx) {
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  radial(ctx, 128, 128, 122, [[0, 0.14], [0.6, 0.08], [1, 0]]);
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2;
    const dist = Math.sqrt(rnd()) * 102;
    const x = 128 + Math.cos(a) * dist;
    const y = 128 + Math.sin(a) * dist;
    const r = 2.5 + rnd() * 9;
    const alpha = 0.35 + rnd() * 0.55;
    const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, white(alpha));
    grad.addColorStop(0.55, white(alpha * 0.55));
    grad.addColorStop(1, white(0));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
}

export const ROBLOX_TEXTURES = [
  { id: 'glow', name: 'Lueur douce', description: 'Halo rond pour étincelles, auras et lumières.', draw: drawGlow },
  { id: 'spark', name: 'Étincelle', description: 'Éclat à quatre branches, vif et net.', draw: drawSpark },
  { id: 'star', name: 'Étoile', description: 'Étoile à cinq branches avec halo.', draw: drawStar },
  { id: 'ring', name: 'Anneau', description: 'Cercle lumineux pour chocs et zones.', draw: drawRing },
  { id: 'smoke', name: 'Volute de fumée', description: 'Bouffée douce et organique.', draw: drawSmoke },
  { id: 'flame', name: 'Flamme', description: 'Goutte enflammée pour feux et torches.', draw: drawFlame },
  { id: 'streak', name: 'Traînée', description: 'Filet horizontal pour éclairs et projectiles.', draw: drawStreak },
  { id: 'bolt', name: 'Éclair', description: 'Éclair ramifié pour attaques et orages.', draw: drawBolt },
  { id: 'circle', name: 'Cercle magique', description: 'Géométrie sacrée pour sorts et invocations.', draw: drawMagicCircle },
  { id: 'snow', name: 'Flocon', description: 'Flocon à six branches pour le givre.', draw: drawSnow },
  { id: 'shock', name: 'Onde de choc', description: 'Anneau ovale pour impacts au sol.', draw: drawShock },
  { id: 'dust', name: 'Poussière', description: 'Nuage de petits points scintillants.', draw: drawDust }
];

export function getRobloxTexture(id) {
  return ROBLOX_TEXTURES.find((t) => t.id === id) || null;
}

export function renderRobloxTexture(id, size = 256) {
  const tex = getRobloxTexture(id) || ROBLOX_TEXTURES[0];
  const px = clamp(Math.round(Number(size) || 256), 32, 1024);
  const canvas = createCanvas(px, px);
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(px / 256, px / 256);
  tex.draw(ctx);
  ctx.restore();
  return canvas;
}

export function robloxTextureFilename(id) {
  return 'atelier-texture-' + String(id || 'texture').replace(/[^a-z0-9-]/gi, '-') + '.png';
}
