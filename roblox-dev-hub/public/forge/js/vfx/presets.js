// Effets VFX procéduraux du VFX Studio : dessin vectoriel/canvas déterministe, image par image.
// Chaque effet reçoit (ctx, w, h, t, params, env) : t va de 0 à 1 sur la durée du calque, env.frame = image courante.
import { createCanvas, clamp, hexToRgb } from '../core.js';
import { createVfxLayer, normalizeVfxParams } from './model.js';

const TAU = Math.PI * 2;

export const VFX_PALETTES = [
  { id: 'energie', name: 'Énergie', colors: ['#a855f7', '#ff2bd6', '#22d3ee'] },
  { id: 'feu', name: 'Feu', colors: ['#ff9d2e', '#ff4a1c', '#ffe89a'] },
  { id: 'glace', name: 'Glace', colors: ['#38bdf8', '#7dd3fc', '#e0f2fe'] },
  { id: 'toxique', name: 'Toxique', colors: ['#84cc16', '#22c55e', '#d9f99d'] },
  { id: 'or', name: 'Or', colors: ['#f59e0b', '#fde68a', '#fff7d6'] },
  { id: 'sang', name: 'Sang', colors: ['#e11d48', '#ff6b81', '#ffd6dc'] },
  { id: 'arcane', name: 'Arcane', colors: ['#8b5cf6', '#f0abfc', '#c4b5fd'] },
  { id: 'foudre', name: 'Foudre', colors: ['#38bdf8', '#fef08a', '#ffffff'] },
  { id: 'ombre', name: 'Ombre', colors: ['#6d28d9', '#312e81', '#c084fc'] },
  { id: 'givre', name: 'Givre', colors: ['#67e8f9', '#a5f3fc', '#ffffff'] },
  { id: 'fumee', name: 'Fumée', colors: ['#64748b', '#aab4c4', '#e2e8f0'] }
];

export function getPalette(id) {
  return VFX_PALETTES.find((p) => p.id === id) || VFX_PALETTES[0];
}

// ---------------------------------------------------------------------------
// Utilitaires déterministes (aucune dépendance à Math.random : même image = même rendu)
// ---------------------------------------------------------------------------
export function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function rnd() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash01(n) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

const rgbCache = new Map();
function rgbOf(hex) {
  let hit = rgbCache.get(hex);
  if (!hit) {
    hit = hexToRgb(hex);
    rgbCache.set(hex, hit);
  }
  return hit;
}

function rgba(hex, alpha = 1) {
  const { r, g, b } = rgbOf(hex);
  return `rgba(${r},${g},${b},${clamp(alpha, 0, 1).toFixed(3)})`;
}

// Sprite de lueur (additif) mis en cache : bien plus rapide que de recréer un dégradé par particule.
const glowCache = new Map();
function glowSprite(hex) {
  let c = glowCache.get(hex);
  if (c) return c;
  c = createCanvas(64, 64);
  const ctx = c.getContext('2d');
  const { r, g, b } = rgbOf(hex);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.16, `rgba(${Math.min(255, r + 70)},${Math.min(255, g + 70)},${Math.min(255, b + 70)},0.96)`);
  grad.addColorStop(0.4, `rgba(${r},${g},${b},0.5)`);
  grad.addColorStop(0.72, `rgba(${r},${g},${b},0.12)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  glowCache.set(hex, c);
  return c;
}

const softCache = new Map();
function softSprite(hex) {
  let c = softCache.get(hex);
  if (c) return c;
  c = createCanvas(64, 64);
  const ctx = c.getContext('2d');
  const { r, g, b } = rgbOf(hex);
  const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, `rgba(${r},${g},${b},0.85)`);
  grad.addColorStop(0.45, `rgba(${r},${g},${b},0.38)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  softCache.set(hex, c);
  return c;
}

function glow(ctx, hex, x, y, r, alpha) {
  if (alpha <= 0.004 || r <= 0.2) return;
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.drawImage(glowSprite(hex), x - r, y - r, r * 2, r * 2);
}

function puff(ctx, hex, x, y, r, alpha) {
  if (alpha <= 0.004 || r <= 0.2) return;
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.drawImage(softSprite(hex), x - r, y - r, r * 2, r * 2);
}

function star(ctx, x, y, len, width, hex, alpha, rotation = 0) {
  if (alpha <= 0.01 || len <= 0.2) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.fillStyle = rgba(hex, alpha);
  const w = Math.max(0.6, width);
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.quadraticCurveTo(w * 0.7, -w * 0.7, len, 0);
    ctx.quadraticCurveTo(w * 0.7, w * 0.7, 0, len);
    ctx.quadraticCurveTo(-w * 0.7, w * 0.7, -len, 0);
    ctx.quadraticCurveTo(-w * 0.7, -w * 0.7, 0, -len);
    ctx.fill();
    ctx.rotate(Math.PI / 2);
  }
  ctx.restore();
}

function withAdditive(ctx, fn) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = 1;
  try { fn(); } finally { ctx.restore(); }
}

// ---------------------------------------------------------------------------
// Effets
// ---------------------------------------------------------------------------
function renderEnergyBurst(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const cx = w / 2, cy = h / 2;
  const pt = clamp(t, 0, 1);
  const e = 1 - (1 - pt) ** 3;
  const fade = 1 - pt;
  withAdditive(ctx, () => {
    const flash = pt < 0.22 ? 1 - pt / 0.22 : 0;
    const coreR = s * (0.10 + 0.24 * e);
    glow(ctx, p.colorA, cx, cy, s * 0.26 * (1 - pt * 0.35), fade * fade * 0.6 * k);
    glow(ctx, p.colorC, cx, cy, coreR * 1.7, flash * 0.95 * k);
    glow(ctx, '#ffffff', cx, cy, coreR * 0.6, flash * k);
    const ringR = s * (0.08 + 0.40 * e);
    ctx.lineWidth = Math.max(1, s * 0.05 * (1 - pt * 0.72));
    ctx.strokeStyle = rgba(p.colorB, fade * 0.9 * clamp(k, 0, 1));
    ctx.beginPath(); ctx.arc(cx, cy, ringR, 0, TAU); ctx.stroke();
    ctx.lineWidth = Math.max(1, s * 0.018 * (1 - pt * 0.9));
    ctx.strokeStyle = rgba(p.colorC, fade * fade * 0.95);
    ctx.beginPath(); ctx.arc(cx, cy, ringR * 0.9, 0, TAU); ctx.stroke();
    const rnd = mulberry32(p.seed * 977 + 13);
    const rayCount = 20;
    for (let i = 0; i < rayCount; i++) {
      const angle = rnd() * TAU;
      const len = s * (0.14 + rnd() * 0.34) * e;
      const inner = ringR * (0.5 + rnd() * 0.35);
      const outer = inner + len;
      ctx.lineWidth = 1 + rnd() * 2.6 * (1 - pt);
      ctx.strokeStyle = rgba(i % 3 === 0 ? p.colorC : p.colorA, fade * 0.72);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
      ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
      ctx.stroke();
    }
    const sparkCount = 38;
    for (let i = 0; i < sparkCount; i++) {
      const angle = rnd() * TAU;
      const speed = 0.3 + rnd() * 0.7;
      const dist = s * (0.08 + 0.48 * speed) * e;
      const px = cx + Math.cos(angle) * dist;
      const py = cy + Math.sin(angle) * dist;
      const size = s * (0.012 + rnd() * 0.02) * (1 - pt * 0.4) + 1;
      const tail = size * (2 + rnd() * 4) * fade;
      ctx.strokeStyle = rgba(i % 2 ? p.colorA : p.colorB, fade * 0.85);
      ctx.lineWidth = Math.max(0.8, size * 0.42);
      ctx.beginPath();
      ctx.moveTo(px - Math.cos(angle) * tail, py - Math.sin(angle) * tail);
      ctx.lineTo(px, py);
      ctx.stroke();
      glow(ctx, i % 3 === 0 ? p.colorC : (i % 2 ? p.colorA : p.colorB), px, py, size * 3.4, fade ** 1.4 * 0.85 * k);
    }
  });
}

function renderSlash(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = clamp(p.intensity / 100, 0, 1.5);
  const cx = w / 2, cy = h / 2;
  const sweep = clamp(t / 0.5, 0, 1);
  const eSweep = 1 - (1 - sweep) ** 2.2;
  const fade = t < 0.55 ? 1 : clamp(1 - (t - 0.55) / 0.45, 0, 1);
  if (fade <= 0.01) return;
  const R = s * 0.36;
  const start = -2.35;
  const total = 2.55;
  const end = start + total * eSweep;
  withAdditive(ctx, () => {
    ctx.lineCap = 'round';
    const layers = [
      { w: s * 0.19, hex: p.colorA, a: 0.28 * fade * k, r: R * 0.98 },
      { w: s * 0.085, hex: p.colorB, a: 0.85 * fade * k, r: R },
      { w: s * 0.026, hex: '#ffffff', a: 0.96 * fade * k, r: R * 1.008 }
    ];
    for (const l of layers) {
      ctx.lineWidth = Math.max(1, l.w);
      ctx.strokeStyle = rgba(l.hex, l.a);
      ctx.beginPath();
      ctx.arc(cx, cy, l.r, start, Math.max(start + 0.001, end));
      ctx.stroke();
    }
    // Écho plus fin
    ctx.lineWidth = Math.max(1, s * 0.008);
    ctx.strokeStyle = rgba(p.colorC, 0.55 * fade * k);
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.07, start + total * 0.06 * eSweep, Math.max(start + 0.001, end));
    ctx.stroke();
    // Tête du tranchant et étincelles
    const hx = cx + Math.cos(end) * R;
    const hy = cy + Math.sin(end) * R;
    if (sweep < 0.999) {
      glow(ctx, '#ffffff', hx, hy, s * 0.085, fade * k);
      glow(ctx, p.colorC, hx, hy, s * 0.16, fade * 0.6 * k);
    }
    const rnd = mulberry32(p.seed * 613 + 9);
    for (let i = 0; i < 14; i++) {
      const a = end - rnd() * 1.0 * eSweep;
      const rr = R * (0.94 + (rnd() - 0.5) * 0.24);
      const life = clamp(t * 1.6 - rnd() * 0.4, 0, 1);
      glow(ctx, i % 2 ? p.colorC : p.colorB, cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, s * (0.012 + rnd() * 0.018) * 2.6, (1 - life) * fade * 0.85 * k);
    }
    // Éclat d’impact à la fin du balayage
    const burst = clamp((t - 0.32) / 0.2, 0, 1);
    if (burst > 0 && t < 0.85) {
      const bx = cx + Math.cos(start + total) * R;
      const by = cy + Math.sin(start + total) * R;
      const bf = (1 - clamp((t - 0.32) / 0.5, 0, 1));
      glow(ctx, '#ffffff', bx, by, s * 0.11 * (0.6 + burst * 0.6), bf * k);
      glow(ctx, p.colorB, bx, by, s * 0.24 * (0.6 + burst * 0.6), bf * 0.65 * k);
    }
  });
}

function renderShockwave(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const cx = w / 2, cy = h / 2;
  withAdditive(ctx, () => {
    for (let ring = 0; ring < 4; ring++) {
      const delay = ring * 0.1;
      const lp = clamp((t - delay) / (1 - delay), 0, 1);
      if (lp <= 0) continue;
      const e = 1 - (1 - lp) ** 2.4;
      const r = s * (0.07 + 0.44 * e) * (1 - ring * 0.045);
      const fade = (1 - lp) ** 1.6;
      ctx.lineWidth = Math.max(1, (s * 0.042 * (1 - lp) + 1.2) * (1 - ring * 0.14));
      ctx.strokeStyle = rgba(ring % 2 ? p.colorC : p.colorB, fade * 0.88 * clamp(k, 0, 1));
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
      if (ring === 0) {
        const rnd = mulberry32(p.seed * 419 + 3);
        for (let i = 0; i < 18; i++) {
          const a = rnd() * TAU;
          ctx.lineWidth = 1 + rnd() * 2;
          ctx.strokeStyle = rgba(i % 2 ? p.colorA : p.colorC, fade * 0.5 * clamp(k, 0, 1));
          ctx.beginPath();
          ctx.moveTo(cx + Math.cos(a) * r * 0.82, cy + Math.sin(a) * r * 0.82);
          ctx.lineTo(cx + Math.cos(a) * r * 1.1, cy + Math.sin(a) * r * 1.1);
          ctx.stroke();
        }
      }
    }
    glow(ctx, p.colorC, cx, cy, s * 0.3 * (1 - t * 0.5), (1 - t) ** 2 * 0.55 * k);
    glow(ctx, '#ffffff', cx, cy, s * 0.09 * (1 - t * 0.6), (1 - t) ** 3 * k);
  });
}

function renderEmbers(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const baseY = cy + s * 0.44;
  withAdditive(ctx, () => {
    glow(ctx, p.colorB, cx, baseY, s * 0.55, 0.24 * k);
    const rnd = mulberry32(p.seed * 31 + 7);
    const count = 56;
    for (let i = 0; i < count; i++) {
      const bx = cx + (rnd() * 2 - 1) * s * 0.42;
      const phase = rnd();
      const sp = 0.55 + rnd() * 0.85;
      const size = s * (0.008 + rnd() * 0.018);
      const sway = s * (0.02 + rnd() * 0.06);
      const wobble = rnd() * TAU;
      const life = ((t * speed * sp + phase) % 1 + 1) % 1;
      const y = baseY - life * s * (0.85 + sp * 0.3);
      const x = bx + Math.sin(life * 6.3 * (0.6 + sp) + wobble) * sway * life + Math.sin(env.frame * 0.25 + i) * 1.4;
      const a = Math.sin(Math.PI * Math.min(1, life * 1.15));
      const hex = i % 3 === 0 ? p.colorC : i % 3 === 1 ? p.colorB : p.colorA;
      glow(ctx, hex, x, y, size * (2.2 + 1.8 * k) * (0.6 + life * 0.8), a * (0.55 + 0.45 * k));
    }
  });
}

function boltPoints(rnd, x0, y0, x1, y1, displace, iterations) {
  let pts = [[x0, y0], [x1, y1]];
  let disp = displace;
  for (let it = 0; it < iterations; it++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i];
      const [bx, by] = pts[i + 1];
      const mx = (ax + bx) / 2, my = (ay + by) / 2;
      const dx = bx - ax, dy = by - ay;
      const len = Math.hypot(dx, dy) || 1;
      const off = (rnd() * 2 - 1) * disp;
      next.push([mx + (-dy / len) * off, my + (dx / len) * off], [bx, by]);
    }
    pts = next;
    disp *= 0.55;
  }
  return pts;
}

function strokePolyline(ctx, pts) {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.stroke();
}

function renderLightning(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const cx = w / 2, cy = h / 2;
  const flicker = Math.floor(t * 14 + p.seed) % 64;
  const fadeIn = t < 0.06 ? t / 0.06 : 1;
  const fadeOut = t > 0.82 ? clamp((1 - t) / 0.18, 0, 1) : 1;
  const alpha = Math.min(fadeIn, fadeOut) * (0.62 + 0.38 * hash01(flicker * 7 + p.seed));
  if (alpha <= 0.012) return;
  const rnd = mulberry32(p.seed * 101 + flicker * 7919);
  const topX = cx, topY = cy - s * 0.48;
  const bottomX = cx + (rnd() - 0.5) * s * 0.2;
  const bottomY = cy + s * 0.46;
  const main = boltPoints(rnd, topX, topY, bottomX, bottomY, s * 0.11, 5);
  withAdditive(ctx, () => {
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const strokes = [
      { w: s * 0.04, hex: p.colorA, a: 0.3 },
      { w: s * 0.015, hex: p.colorB, a: 0.82 },
      { w: s * 0.005, hex: '#ffffff', a: 1 }
    ];
    for (const st of strokes) {
      ctx.lineWidth = Math.max(1, st.w);
      ctx.strokeStyle = rgba(st.hex, st.a * alpha * clamp(k, 0, 1.4));
      strokePolyline(ctx, main);
    }
    // Branches
    for (let b = 0; b < 3; b++) {
      const idx = Math.floor(rnd() * (main.length - 4)) + 1;
      const [sx, sy] = main[idx];
      const dir = (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd() * 0.7);
      const len = s * (0.14 + rnd() * 0.2);
      const ex = sx + Math.sin(dir) * len * 0.9 + (rnd() - 0.5) * len * 0.4;
      const ey = sy + Math.cos(dir) * len * 0.7 + len * 0.35;
      const branch = boltPoints(rnd, sx, sy, ex, ey, s * 0.035, 3);
      ctx.lineWidth = Math.max(1, s * 0.006 + 0.6);
      ctx.strokeStyle = rgba(p.colorC, 0.7 * alpha);
      strokePolyline(ctx, branch);
    }
    glow(ctx, p.colorB, topX, topY, s * 0.13, alpha * 0.55 * k);
    glow(ctx, '#ffffff', topX, topY, s * 0.05, alpha * 0.9 * k);
    glow(ctx, p.colorC, bottomX, bottomY, s * 0.18, alpha * 0.7 * k);
    glow(ctx, '#ffffff', bottomX, bottomY, s * 0.06, alpha * 0.9 * k);
  });
}

function renderMagicCircle(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const R = s * 0.3;
  const rot = t * TAU * speed;
  const pulse = 0.86 + 0.14 * Math.sin(t * TAU * 2 * speed);
  withAdditive(ctx, () => {
    glow(ctx, p.colorA, cx, cy, R * 1.3, 0.24 * k);
    glow(ctx, p.colorC, cx, cy, R * 0.55 * pulse, 0.42 * k);
    const ring = (r, hex, a, lw) => {
      ctx.lineWidth = Math.max(1, lw);
      ctx.strokeStyle = rgba(hex, a * clamp(k, 0, 1));
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke();
    };
    ring(R, p.colorB, 0.9 * pulse, s * 0.008);
    ring(R * 0.9, p.colorA, 0.7, s * 0.004);
    ring(R * 0.64, p.colorC, 0.8, s * 0.005);
    ring(R * 0.5, p.colorB, 0.6, s * 0.003);
    // Graduations extérieures
    ctx.strokeStyle = rgba(p.colorC, 0.78 * clamp(k, 0, 1));
    for (let i = 0; i < 48; i++) {
      const a = rot + (i / 48) * TAU;
      const major = i % 4 === 0;
      const inner = R * 1.02;
      const outer = inner + (major ? R * 0.1 : R * 0.045);
      ctx.lineWidth = major ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
      ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
      ctx.stroke();
    }
    // Glyphes tournant en sens inverse
    for (let i = 0; i < 12; i++) {
      const a = -rot * 1.5 + (i / 12) * TAU;
      const gx = cx + Math.cos(a) * R * 0.77;
      const gy = cy + Math.sin(a) * R * 0.77;
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = rgba(p.colorA, 0.85 * clamp(k, 0, 1));
      ctx.beginPath(); ctx.arc(gx, gy, R * 0.032, 0, TAU); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(gx - R * 0.018, gy); ctx.lineTo(gx + R * 0.018, gy);
      ctx.stroke();
    }
    // Étoiles et polygones
    const starPath = (radius, rotation, points, step) => {
      ctx.beginPath();
      for (let i = 0; i <= points; i++) {
        const a = rotation + ((i * step) / points) * TAU;
        const x = cx + Math.cos(a) * radius;
        const y = cy + Math.sin(a) * radius;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    };
    ctx.lineWidth = Math.max(1.2, s * 0.004);
    ctx.strokeStyle = rgba(p.colorC, 0.72 * pulse * clamp(k, 0, 1));
    starPath(R * 0.6, -rot * 0.8, 5, 2);
    ctx.strokeStyle = rgba(p.colorB, 0.62 * clamp(k, 0, 1));
    starPath(R * 0.43, rot * 1.2, 7, 3);
    glow(ctx, '#ffffff', cx, cy, R * 0.12 * pulse, 0.85 * k);
  });
}

function renderPlasmaOrb(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const R = s * 0.15;
  const pulse = 1 + 0.06 * Math.sin(t * TAU * 2 * speed + p.seed);
  withAdditive(ctx, () => {
    glow(ctx, p.colorA, cx, cy, R * 2.7 * pulse, 0.36 * k);
    glow(ctx, p.colorB, cx, cy, R * 1.65 * pulse, 0.66 * k);
    glow(ctx, p.colorC, cx, cy, R * 1.02 * pulse, 0.9 * k);
    glow(ctx, '#ffffff', cx - R * 0.14, cy - R * 0.12, R * 0.5 * pulse, 0.92 * Math.min(1, k));
    // Arcs orbitaux
    ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) {
      const rot = t * TAU * speed * (0.5 + i * 0.35) * (i % 2 ? -1 : 1);
      const rr = R * (1.2 + i * 0.16);
      ctx.lineWidth = Math.max(1.2, s * (0.012 - i * 0.002));
      ctx.strokeStyle = rgba(i % 2 ? p.colorC : p.colorA, 0.78 * clamp(k, 0, 1));
      ctx.beginPath();
      ctx.arc(cx, cy, rr, rot, rot + 1.15 + i * 0.3);
      ctx.stroke();
    }
    // Particules en orbite
    const rnd = mulberry32(p.seed * 71 + 11);
    for (let i = 0; i < 18; i++) {
      const orb = rnd() * TAU;
      const dir = rnd() < 0.5 ? 1 : -1;
      const rad = R * (1.05 + rnd() * 0.55);
      const a = orb + t * TAU * speed * dir * (0.7 + rnd() * 0.6);
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad * 0.82;
      const size = s * (0.008 + rnd() * 0.014);
      glow(ctx, i % 2 ? p.colorC : p.colorB, px, py, size * 2.8, 0.85 * clamp(k, 0, 1));
    }
  });
}

function renderPortal(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const R = s * 0.2;
  const rnd = mulberry32(p.seed * 173 + 29);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, 1.38);
  withAdditive(ctx, () => {
    const grad = ctx.createRadialGradient(0, 0, R * 0.05, 0, 0, R * 1.08);
    grad.addColorStop(0, rgba(p.colorB, 0.16 * clamp(k, 0, 1)));
    grad.addColorStop(0.55, rgba(p.colorA, 0.4 * clamp(k, 0, 1)));
    grad.addColorStop(0.86, rgba(p.colorC, 0.72 * clamp(k, 0, 1)));
    grad.addColorStop(1, rgba(p.colorC, 0));
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.arc(0, 0, R * 1.1, 0, TAU); ctx.fill();
    glow(ctx, p.colorA, 0, 0, R * 1.6, 0.42 * k);
    // Tourbillons
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      const rr = R * (0.92 - i * 0.115);
      const rot = t * TAU * speed * (0.6 + i * 0.25) * (i % 2 ? -1 : 1);
      ctx.lineWidth = Math.max(1, s * (0.012 - i * 0.0012));
      ctx.strokeStyle = rgba(i % 2 ? p.colorA : p.colorC, 0.62 * clamp(k, 0, 1));
      ctx.beginPath();
      ctx.arc(0, 0, rr, rot, rot + 2.3);
      ctx.stroke();
    }
    // Anneaux de bord
    ctx.lineWidth = Math.max(1.5, s * 0.02);
    ctx.strokeStyle = rgba(p.colorA, 0.88 * clamp(k, 0, 1));
    ctx.beginPath(); ctx.arc(0, 0, R, 0, TAU); ctx.stroke();
    ctx.lineWidth = Math.max(1, s * 0.007);
    ctx.strokeStyle = rgba('#ffffff', 0.8);
    ctx.beginPath(); ctx.arc(0, 0, R * 0.94, 0, TAU); ctx.stroke();
    // Particules aspirees
    for (let i = 0; i < 24; i++) {
      const phase = rnd();
      const sp = 0.6 + rnd() * 0.6;
      const dir = rnd() < 0.75 ? 1 : -1;
      const life = ((t * speed * sp + phase) % 1 + 1) % 1;
      const rad = R * (1.42 - life * 1.22);
      const a = phase * TAU * 3 + life * 4.2 * dir;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      const size = s * (0.01 + rnd() * 0.014) * (0.6 + life * 0.7);
      glow(ctx, i % 3 === 0 ? p.colorB : p.colorC, px, py, size * 2.6, (1 - life * 0.55) * 0.85 * clamp(k, 0, 1));
    }
  });
  ctx.restore();
}

function renderFire(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const baseY = cy + s * 0.34;
  const height = s * 0.72;
  withAdditive(ctx, () => {
    glow(ctx, p.colorB, cx, baseY - height * 0.06, s * 0.3, 0.55 * k);
    glow(ctx, p.colorC, cx, baseY - height * 0.08, s * 0.17, 0.5 * k);
    const rnd = mulberry32(p.seed * 53 + 3);
    const count = 34;
    for (let i = 0; i < count; i++) {
      const phase = rnd();
      const sp = 0.75 + rnd() * 0.6;
      const life = ((t * speed * sp + phase) % 1 + 1) % 1;
      const spread = s * 0.17 * (1 - life * 0.82);
      const x = cx + (rnd() * 2 - 1) * spread + Math.sin(life * 5.5 + phase * 20 + env.frame * 0.18) * s * 0.03;
      const y = baseY - life * height;
      const size = s * 0.2 * (1 - life * 0.72) * (0.65 + rnd() * 0.55);
      const hex = life < 0.32 ? p.colorC : life < 0.68 ? p.colorB : p.colorA;
      const a = Math.sin(Math.min(1, life * 1.22) * Math.PI) * 0.72 * k;
      glow(ctx, hex, x, y, size, a);
    }
  });
}

function renderSmoke(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const baseY = cy + s * 0.32;
  ctx.save();
  const rnd = mulberry32(p.seed * 53 + 3);
  const count = 18;
  for (let i = 0; i < count; i++) {
    const phase = rnd();
    const sp = 0.5 + rnd() * 0.5;
    const off = (rnd() * 2 - 1) * s * 0.15;
    const psize = s * (0.16 + rnd() * 0.15);
    const life = ((t * speed * sp + phase) % 1 + 1) % 1;
    const x = cx + off + Math.sin(life * 4 + i) * s * 0.06;
    const y = baseY - life * s * 0.62;
    const r = psize * (0.5 + life * 1.6);
    const a = Math.sin(Math.min(1, life * 1.2) * Math.PI) * 0.34 * k;
    puff(ctx, i % 3 === 0 ? p.colorC : i % 3 === 1 ? p.colorB : p.colorA, x, y, r, a);
  }
  ctx.restore();
}

function renderSparkles(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = p.intensity / 100;
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const rnd = mulberry32(p.seed * 17 + 5);
  withAdditive(ctx, () => {
    for (let i = 0; i < 36; i++) {
      const x = cx + (rnd() * 2 - 1) * s * 0.48;
      const y = cy + (rnd() * 2 - 1) * s * 0.48;
      const phase = rnd();
      const twSpeed = 0.6 + rnd() * 1.6;
      const size = s * (0.016 + rnd() * 0.032);
      const hex = i % 3 === 0 ? p.colorC : i % 3 === 1 ? p.colorB : p.colorA;
      const tw = 0.5 + 0.5 * Math.sin((t * speed * 0.3 + phase) * TAU * twSpeed + env.frame * 0.05);
      const a = tw * tw * clamp(k, 0, 1.4);
      if (a < 0.02) continue;
      glow(ctx, hex, x, y, size * 2.6, a * 0.55);
      star(ctx, x, y, size * (0.8 + tw * 0.9), Math.max(1, size * 0.12), i % 4 === 0 ? '#ffffff' : hex, a, i * 0.4);
    }
  });
}

function renderSpeedLines(ctx, w, h, t, p, env) {
  const s = Math.min(w, h) * (p.size / 100);
  const k = clamp(p.intensity / 100, 0, 1.5);
  const speed = p.speed / 100;
  const cx = w / 2, cy = h / 2;
  const flicker = Math.floor(t * 12 * speed);
  const rnd = mulberry32(p.seed * 211 + flicker * 31);
  const count = 76;
  const maxR = Math.hypot(w, h) * 0.56;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * TAU + (rnd() - 0.5) * 0.07;
    const inner = s * (0.3 + rnd() * 0.18);
    const outer = maxR * (0.78 + rnd() * 0.34);
    const halfW = s * (0.005 + rnd() * 0.012) * (0.6 + 0.4 * k);
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const px = -dy, py = dx;
    const hex = i % 4 === 0 ? p.colorC : '#ffffff';
    ctx.fillStyle = rgba(hex, (0.42 + rnd() * 0.45) * clamp(k, 0, 1.2));
    ctx.beginPath();
    ctx.moveTo(cx + dx * inner, cy + dy * inner);
    ctx.lineTo(cx + dx * outer + px * halfW, cy + dy * outer + py * halfW);
    ctx.lineTo(cx + dx * outer - px * halfW, cy + dy * outer - py * halfW);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Catalogue
// ---------------------------------------------------------------------------
export const VFX_PRESETS = [
  { id: 'energyBurst', name: 'Éclat d’énergie', family: 'Impact', ambient: false, palette: 'energie', description: 'Explosion radiale : éclair central, anneau et étincelles.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderEnergyBurst },
  { id: 'slash', name: 'Slash néon', family: 'Trait', ambient: false, palette: 'energie', description: 'Tranchant lumineux qui balaie l’écran.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderSlash },
  { id: 'shockwave', name: 'Onde de choc', family: 'Impact', ambient: false, palette: 'foudre', description: 'Anneaux concentriques en expansion.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderShockwave },
  { id: 'lightning', name: 'Éclair', family: 'Trait', ambient: false, palette: 'foudre', description: 'Éclair ramifié qui grésille image par image.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderLightning },
  { id: 'fire', name: 'Flamme', family: 'Ambiance', ambient: true, palette: 'feu', description: 'Flamme vivante qui monte et ondule.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderFire },
  { id: 'embers', name: 'Braises', family: 'Ambiance', ambient: true, palette: 'feu', description: 'Pluie d’étincelles montantes en boucle.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderEmbers },
  { id: 'smoke', name: 'Fumée', family: 'Ambiance', ambient: true, palette: 'fumee', description: 'Volutes de fumée qui s’élèvent.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderSmoke },
  { id: 'sparkles', name: 'Étoiles scintillantes', family: 'Ambiance', ambient: true, palette: 'or', description: 'Poussière lumineuse qui scintille.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderSparkles },
  { id: 'magicCircle', name: 'Cercle magique', family: 'Ambiance', ambient: true, palette: 'arcane', description: 'Runes et géométrie sacrée en rotation.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderMagicCircle },
  { id: 'plasmaOrb', name: 'Orbe de plasma', family: 'Ambiance', ambient: true, palette: 'energie', description: 'Sphere d’énergie pulsante avec arcs et particules.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderPlasmaOrb },
  { id: 'portal', name: 'Portail', family: 'Ambiance', ambient: true, palette: 'arcane', description: 'Vortex tourbillonnant qui aspire la lumière.', defaults: { intensity: 100, size: 100, speed: 100 }, render: renderPortal },
  { id: 'speedLines', name: 'Lignes de vitesse', family: 'Cadre', ambient: true, palette: 'energie', description: 'Lignes de concentration façon anime.', defaults: { intensity: 90, size: 100, speed: 100 }, render: renderSpeedLines }
];

export const VFX_PRESET_MAP = new Map(VFX_PRESETS.map((p) => [p.id, p]));

export function getPreset(id) {
  return VFX_PRESET_MAP.get(id) || null;
}

export function defaultVfxParams(presetId, paletteId = null) {
  const preset = getPreset(presetId) || VFX_PRESETS[0];
  const palette = getPalette(paletteId || preset.palette);
  return normalizeVfxParams({
    ...preset.defaults,
    seed: 7,
    colorA: palette.colors[0],
    colorB: palette.colors[1],
    colorC: palette.colors[2]
  });
}

// ---------------------------------------------------------------------------
// Modèles de projet prêts à l’emploi
// ---------------------------------------------------------------------------
export const VFX_TEMPLATES = [
  {
    id: 'empty', name: 'Projet vide', description: 'Toile transparente : ajoutez vos effets et calques.', palette: 'energie', layers: []
  },
  {
    id: 'burst', name: 'Éclat d’énergie', description: 'Explosion radiale violette et cyan.', palette: 'energie',
    layers: [
      { preset: 'shockwave', loop: false, intensity: 90 },
      { preset: 'energyBurst', loop: false, intensity: 100 }
    ]
  },
  {
    id: 'slash', name: 'Slash néon', description: 'Tranchant lumineux et lignes de vitesse.', palette: 'energie',
    layers: [
      { preset: 'speedLines', loop: true, intensity: 70, transform: { opacity: 0.55 } },
      { preset: 'slash', loop: false, intensity: 100 }
    ]
  },
  {
    id: 'portal', name: 'Portail arcanique', description: 'Vortex tourbillonnant, braises et étoiles.', palette: 'arcane',
    layers: [
      { preset: 'sparkles', loop: true, intensity: 70, speed: 60, transform: { opacity: 0.8 } },
      { preset: 'embers', loop: true, intensity: 75 },
      { preset: 'portal', loop: true, intensity: 100 }
    ]
  },
  {
    id: 'fire', name: 'Feu & braises', description: 'Flamme vivante et braises montantes.', palette: 'feu',
    layers: [
      { preset: 'embers', loop: true, intensity: 80 },
      { preset: 'fire', loop: true, intensity: 100 }
    ]
  },
  {
    id: 'storm', name: 'Orage', description: 'Éclair et onde de choc glacés.', palette: 'givre',
    layers: [
      { preset: 'shockwave', loop: false, intensity: 80, speed: 100 },
      { preset: 'lightning', loop: false, intensity: 100 }
    ]
  }
];

export function getTemplate(id) {
  return VFX_TEMPLATES.find((t) => t.id === id) || VFX_TEMPLATES[0];
}

export function buildTemplateLayers(templateId, frameCount, { fps = 24 } = {}) {
  const template = getTemplate(templateId);
  const palette = getPalette(template.palette);
  const outPoint = Math.max(0, frameCount - 1);
  return template.layers.map((spec, index) => {
    const preset = getPreset(spec.preset) || VFX_PRESETS[0];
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
