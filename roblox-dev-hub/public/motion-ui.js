// ---------- Motion design dans l'éditeur vidéo (façon After Effects) ----------
// Images clés (losanges ◆), éditeur de courbes, expressions, effets, masques dessinés sur l'aperçu,
// calques 3D / parentage / caches, formes, particules, caméra, lumières, suivi de mouvement, forme d'onde.

// Réglages de chaque effet : [nom, min, max, pas] ou [nom, 'color'].
const MO_FX = {
  colorCorrect: ['color', [['brightness', -1, 1, 0.01], ['contrast', -1, 1, 0.01], ['saturation', -1, 1, 0.01], ['hue', -180, 180, 1], ['gamma', 0.2, 3, 0.01], ['exposure', -3, 3, 0.05], ['temperature', -1, 1, 0.01], ['tint', -1, 1, 0.01], ['vibrance', -1, 1, 0.01]]],
  levels: ['color', [['inBlack', 0, 1, 0.01], ['inWhite', 0, 1, 0.01], ['gammaL', 0.2, 3, 0.01], ['outBlack', 0, 1, 0.01], ['outWhite', 0, 1, 0.01]]],
  tint: ['color', [['color', 'color'], ['amount', 0, 1, 0.01]]],
  duotone: ['color', [['dark', 'color'], ['light', 'color']]],
  invert: ['color', [['amount', 0, 1, 0.01]]],
  fill: ['color', [['color', 'color'], ['opacity', 0, 1, 0.01]]],
  chromaKey: ['key', [['keyColor', 'color'], ['tolerance', 0, 1, 0.01], ['softness', 0, 1, 0.01], ['spill', 0, 1, 0.01]]],
  lumaKey: ['key', [['threshold', 0, 1, 0.01], ['softness', 0, 1, 0.01], ['invert', 0, 1, 1]]],
  threshold: ['key', [['threshold', 0, 1, 0.01], ['softness', 0, 1, 0.01]]],
  blur: ['blur', [['radius', 0, 200, 0.5]]],
  directionalBlur: ['blur', [['angle', -180, 180, 1], ['length', 0, 500, 1]]],
  radialBlur: ['blur', [['amount', 0, 1, 0.01], ['cx', 0, 1, 0.01], ['cy', 0, 1, 0.01]]],
  wave: ['distort', [['amplitude', 0, 200, 1], ['wavelength', 4, 2000, 1], ['speed', -10, 10, 0.1], ['angle', -180, 180, 1]]],
  turbulent: ['distort', [['amount', 0, 300, 1], ['size', 4, 2000, 1], ['speed', 0, 10, 0.1], ['complexity', 1, 6, 1]]],
  bulge: ['distort', [['cx', 0, 1, 0.01], ['cy', 0, 1, 0.01], ['radius', 10, 2000, 1], ['amount', -1, 1, 0.01]]],
  twirl: ['distort', [['cx', 0, 1, 0.01], ['cy', 0, 1, 0.01], ['radius', 10, 2000, 1], ['angle', -1080, 1080, 1]]],
  mirror: ['distort', [['mode', 0, 3, 1]]],
  kaleidoscope: ['distort', [['segments', 2, 24, 1], ['angle', -180, 180, 1], ['cx', 0, 1, 0.01], ['cy', 0, 1, 0.01]]],
  glow: ['light', [['radius', 1, 300, 1], ['intensity', 0, 4, 0.05], ['threshold', 0, 1, 0.01], ['softness', 0, 1, 0.01], ['color', 'color']]],
  lensFlare: ['light', [['x', 0, 1, 0.01], ['y', 0, 1, 0.01], ['brightness', 0, 3, 0.01], ['color', 'color']]],
  dropShadow: ['stylize', [['color', 'color'], ['opacity', 0, 1, 0.01], ['angle', -180, 180, 1], ['distance', 0, 300, 1], ['softness', 0, 200, 1]]],
  stroke: ['stylize', [['color', 'color'], ['width', 0, 60, 0.5]]],
  vignette: ['stylize', [['amount', 0, 1, 0.01], ['size', 0, 1, 0.01]]],
  rgbSplit: ['stylize', [['amount', 0, 100, 0.5], ['angle', -180, 180, 1]]],
  glitch: ['stylize', [['amount', 0, 1, 0.01], ['speed', 0, 60, 1], ['blocks', 2, 100, 1]]],
  noise: ['stylize', [['amount', 0, 1, 0.01], ['colored', 0, 1, 1]]],
  posterize: ['stylize', [['levels', 2, 32, 1]]],
  pixelate: ['stylize', [['size', 1, 200, 1]]],
  fractalNoise: ['generate', [['scale', 10, 3000, 1], ['complexity', 1, 8, 1], ['evolution', -5, 5, 0.01], ['contrast', 0, 5, 0.05], ['brightness', -1, 1, 0.01], ['color1', 'color'], ['color2', 'color'], ['turbulent', 0, 1, 1]]],
  gradientRamp: ['generate', [['color1', 'color'], ['color2', 'color'], ['x1', 0, 1, 0.01], ['y1', 0, 1, 0.01], ['x2', 0, 1, 0.01], ['y2', 0, 1, 0.01], ['keepAlpha', 0, 1, 1]]],
  lightning: ['generate', [['x1', 0, 1, 0.01], ['y1', 0, 1, 0.01], ['x2', 0, 1, 0.01], ['y2', 0, 1, 0.01], ['speed', 0, 30, 0.5], ['chaos', 0, 1, 0.01], ['branches', 0, 10, 1], ['width', 0.5, 30, 0.5], ['glow', 0, 100, 1], ['color', 'color'], ['core', 'color']]],
  echo: ['time', [['count', 1, 20, 1], ['delay', -1, 1, 0.01], ['decay', 0, 1, 0.01]]],
};
// Valeurs de départ des effets dessinés en canvas 2D (ceux du GPU viennent de MotionGL.FX).
const MO_FX_DEF = {
  glow: { radius: 30, intensity: 1.5, threshold: 0.5, softness: 0.3, color: '' }, blur: { radius: 10 }, directionalBlur: { angle: 0, length: 40 }, radialBlur: { amount: 0.15, cx: 0.5, cy: 0.5 },
  dropShadow: { color: '#000000', opacity: 0.6, angle: 135, distance: 12, softness: 18 }, stroke: { color: '#ffffff', width: 6 }, fill: { color: '#ffffff', opacity: 1 },
  gradientRamp: { color1: '#000000', color2: '#ffffff', x1: 0.5, y1: 0, x2: 0.5, y2: 1, keepAlpha: 1 }, vignette: { amount: 0.7, size: 0.35 },
  lightning: { x1: 0.2, y1: 0.1, x2: 0.8, y2: 0.9, speed: 8, chaos: 0.5, branches: 3, width: 3, glow: 20, color: '#9fd8ff', core: '#ffffff' },
  lensFlare: { x: 0.3, y: 0.3, brightness: 1, color: '#ffd9a0' }, echo: { count: 4, delay: 0.08, decay: 0.6 },
};
const MO_FX_GROUPS = ['color', 'key', 'blur', 'distort', 'light', 'stylize', 'generate', 'time'];
const MO_NOKEY = new Set(['start', 'duration', 'in', 'speed', 'fadeIn', 'fadeOut', 'animStrength', 'tinDur', 'toutDur', 'maxWidth', 'lineHeight', 'shutter', 'repeat', 'sides', 'weight', 'rate', 'life', 'seed', 'burst']);
const MO_LOOPS = ['', 'cycle', 'pingpong', 'offset', 'continue'];
const MO_EASES = ['linear', 'ease', 'easeIn', 'easeOut', 'fast', 'back', 'backIn', 'bounce', 'elastic', 'spring', 'hold'];
const MO_KIND_ICON = { shape: '⬟', particles: '✺', null: '▢', camera: '🎥', light: '💡', adjust: '◐', comp: '⧉' };
// Calques à poser depuis l'onglet Motion.
const MO_SHAPES = {
  rect: { shape: 'rect', w: 480, h: 280, radius: 28, fill: '#7c5cff', fill2: '#00d4ff' },
  ellipse: { shape: 'ellipse', w: 320, h: 320, fill: '#ff4d6d' },
  star: { shape: 'star', w: 320, h: 320, sides: 5, inner: 0.45, fill: '#ffd166', stroke: '#ffffff', strokeWidth: 6 },
  polygon: { shape: 'polygon', w: 320, h: 320, sides: 6, fill: '', stroke: '#06d6a0', strokeWidth: 14 },
  line: { shape: 'line', w: 800, h: 0, fill: '', stroke: '#ffffff', strokeWidth: 10, keys: { trimEnd: [{ t: 0, v: 0, e: 'easeOut' }, { t: 0.8, v: 100 }] } },
  ring: { shape: 'ellipse', w: 400, h: 400, fill: '', stroke: '#4cc9f0', strokeWidth: 16, keys: { trimEnd: [{ t: 0, v: 0, e: 'ease' }, { t: 1, v: 100 }] } },
};
const MO_PARTICLES = {
  sparks: { particle: 'spark', rate: 120, life: 1, speed: 650, spread: 50, gravity: 700, size: 8, sizeEnd: 2, color: '#ffd36b', colorEnd: '#ff4d00', emitY: 0.75, glow: true },
  embers: { particle: 'glow', rate: 70, life: 2, speed: 160, spread: 30, size: 22, sizeEnd: 2, turbulence: 60, color: '#ffb347', colorEnd: '#ff2200', emitY: 0.98, emitW: 0.6, glow: true },
  smoke: { particle: 'smoke', rate: 25, life: 4, speed: 70, spread: 30, size: 140, sizeEnd: 380, opacityStart: 0.45, opacityEnd: 0, turbulence: 40, color: '#9a9a9a', colorEnd: '#444444', emitY: 0.95, emitW: 0.3 },
  snow: { particle: 'soft', rate: 60, life: 9, direction: 90, spread: 20, speed: 90, gravity: 8, turbulence: 35, size: 9, sizeEnd: 9, opacityEnd: 1, color: '#ffffff', emitY: -0.05, emitW: 1.2 },
  confetti: { particle: 'square', burst: 260, life: 3.5, speed: 900, speedVar: 0.6, spread: 70, gravity: 900, drag: 1.2, spin: 400, randomRotation: true, size: 16, sizeEnd: 14, opacityEnd: 1, color: '#ff4d6d', colorEnd: '#4cc9f0', emitY: 0.9 },
  magic: { particle: 'star', rate: 55, life: 1.6, speed: 110, spread: 360, size: 18, sizeEnd: 0, turbulence: 70, color: '#b388ff', colorEnd: '#00e5ff', glow: true },
  bubbles: { particle: 'ring', rate: 18, life: 5, speed: 110, spread: 25, size: 26, sizeVar: 0.7, turbulence: 30, opacityStart: 0.8, color: '#bfefff', emitY: 1.02, emitW: 0.8 },
  dust: { particle: 'soft', rate: 30, life: 6, speed: 25, spread: 360, size: 5, sizeEnd: 5, turbulence: 40, opacityStart: 0.6, opacityEnd: 0, color: '#ffe9c4', emitW: 1, emitH: 1 },
};

const moRound = (v, step) => { const d = String(step).includes('.') ? String(step).split('.')[1].length : 0; return Number(Number(v).toFixed(Math.min(4, d + 1))); };
const moFps = () => (VD && VD.p.fps) || 30;
const moLocal = (c) => Math.max(0, Math.min(c.duration, VD.engine.time - c.start));
const moKeys = (c, p) => (c.keys && Array.isArray(c.keys[p]) ? c.keys[p] : []);
const moAnimated = (c, p) => moKeys(c, p).length > 0 || Boolean(c.expr && c.expr[p]);
function moVal(c, p, base) {
  if (!moAnimated(c, p)) return base;
  const v = Motion.propValue(c, p, moLocal(c), base, VD.engine.env());
  return typeof v === 'number' ? v : base;
}
const moKeyAt = (c, p) => moKeys(c, p).findIndex((k) => Math.abs(k.t - moLocal(c)) < 0.5 / moFps());
// Pose (ou remplace) une image clé au temps de la tête de lecture.
function moSetKey(c, p, v) {
  c.keys = c.keys || {};
  const list = moKeys(c, p).slice();
  const i = moKeyAt(c, p);
  if (i >= 0) list[i] = { ...list[i], v };
  else { list.push({ t: Math.round(moLocal(c) * 1000) / 1000, v, e: 'ease' }); list.sort((a, b) => a.t - b.t); }
  c.keys[p] = list;
}
// Losange d'image clé à côté d'une propriété : plein = clé à cet instant, contour = propriété animée.
function moDiamond(c, p) {
  if (MO_NOKEY.has(p) || (c.kind === 'audio' && p !== 'volume')) return '';
  const st = moKeyAt(c, p) >= 0 ? 'on' : moKeys(c, p).length ? 'anim' : '';
  const ex = c.expr && c.expr[p] ? '<i class="mo-expr-dot" title="= expression">=</i>' : '';
  return `<button type="button" class="mo-kf ${st}" data-kf="${esc(p)}" title="${t('mo.keyHint')}">◆</button>${ex}`;
}
// Valeur affichée dans le champ (au temps de la tête de lecture si la propriété est animée).
const moShown = (c, p, v, step) => (moAnimated(c, p) ? moRound(moVal(c, p, v ?? 0), step) : v);

// ---------- Onglet « Motion » : poser des calques ----------
function moTab(box) {
  const at = Math.round(VD.engine.time * 10) / 10;
  const SH = vdNames('mo.shapeNames', Object.keys(MO_SHAPES));
  const PA = vdNames('mo.particleNames', Object.keys(MO_PARTICLES));
  box.innerHTML = `
    <h4>${t('mo.shapes')}</h4><div class="vd-chips">${Object.keys(MO_SHAPES).map((k) => `<button class="chip" data-mshape="${k}">${icon('grid')} ${esc(SH[k])}</button>`).join('')}</div>
    <h4>${t('mo.particles')}</h4><div class="vd-chips">${Object.keys(MO_PARTICLES).map((k) => `<button class="chip" data-mpart="${k}">${icon('spark')} ${esc(PA[k])}</button>`).join('')}</div>
    <h4>${t('mo.layers')}</h4><div class="vd-chips">
      <button class="chip" data-mkind="camera">${icon('video')} ${t('vd.k.camera')}</button><button class="chip" data-mkind="light">${icon('spark')} ${t('vd.k.light')}</button>
      <button class="chip" data-mkind="null">${icon('target')} ${t('vd.k.null')}</button><button class="chip" data-mkind="adjust">${icon('sliders')} ${t('vd.k.adjust')}</button></div>
    <p class="muted small">${t('mo.layersHint')}</p>
    <h4>${t('mo.precomp')}</h4><div class="row"><select class="select" id="mo-comp"><option value="">…</option></select><button class="btn" id="mo-comp-add">＋</button></div>
    <p class="muted small">${t('mo.precompHint')}</p>
    <h4>${t('mo.presets')}</h4><p class="muted small">${t('mo.presetsHint')}</p>
    <div class="vd-chips">${MO_PRESET_IDS.map((k) => `<button class="chip" data-mpre="${k}">${esc(t('mo.pre.' + k))}</button>`).join('')}</div>`;
  const over = () => (VD.p.tracks.find((x) => x.id === 'V2' && x.kind === 'video') || VD.p.tracks.find((x) => x.kind === 'video')).id;
  const add = (clip) => vdOps([{ op: 'add', clip: { start: at, duration: 5, ...clip } }]).then((d) => { if (d) { VD.sel = d[0].id; vdTimeline(); vdInspector(); } });
  $$('[data-mshape]', box).forEach((b) => b.onclick = () => add({ kind: 'shape', track: over(), name: SH[b.dataset.mshape], ...MO_SHAPES[b.dataset.mshape] }));
  $$('[data-mpart]', box).forEach((b) => b.onclick = () => add({ kind: 'particles', track: over(), name: PA[b.dataset.mpart], ...MO_PARTICLES[b.dataset.mpart] }));
  $$('[data-mkind]', box).forEach((b) => b.onclick = () => {
    const k = b.dataset.mkind;
    const extra = k === 'adjust' ? { track: VD.p.tracks.find((x) => x.kind === 'video').id, fx: [{ type: 'colorCorrect', contrast: 0.15, saturation: 0.2 }] } : k === 'light' ? { lightType: 'point' } : {};
    add({ kind: k, name: t('vd.k.' + k), duration: Math.max(5, Math.ceil(VD.engine.duration || 5)), start: k === 'camera' || k === 'light' ? 0 : at, ...extra });
  });
  api('/video').then(({ projects }) => {
    const s = $('#mo-comp');
    if (s) s.innerHTML = `<option value="">…</option>` + projects.filter((x) => x.id !== VD.p.id).map((x) => `<option value="${esc(x.id)}">${esc(x.name)} · ${vdTime(x.duration)}</option>`).join('');
  }).catch(() => {});
  $('#mo-comp-add').onclick = () => { const id = $('#mo-comp').value; if (id) add({ kind: 'comp', comp: id, track: over(), name: $('#mo-comp').selectedOptions[0].textContent.split(' · ')[0] }); };
  $$('[data-mpre]', box).forEach((b) => b.onclick = () => {
    const c = VD.p.clips.find((x) => x.id === VD.sel && x.kind !== 'audio');
    if (!c) return toast(t('vd.selectVisual'), true);
    const set = moPreset(b.dataset.mpre, c);
    if (!set) return toast(t('mo.textOnly'), true);
    vdOps([{ op: 'update', id: c.id, set }]);
  });
}

// Animations toutes faites : images clés / expressions posées sur le calque choisi.
const MO_PRESET_IDS = ['fadeIn', 'fadeOut', 'popIn', 'slideLeft', 'slideRight', 'slideUp', 'bounceIn', 'spinIn', 'zoomExit', 'wiggle', 'pulse', 'float', 'swing', 'spinLoop', 'beat', 'typeOn', 'cascade', 'trackingIn', 'blurIn', 'drawOn'];
function moPreset(id, c) {
  const d = c.duration;
  const keys = { ...(c.keys || {}) };
  const expr = { ...(c.expr || {}) };
  const x = c.x ?? 0.5, y = c.y ?? 0.5, s = c.scale ?? 1, o = c.opacity ?? 1, r = c.rotation || 0;
  const K = (...a) => a.map(([tt, v, e]) => ({ t: Math.max(0, Math.min(d, tt)), v, e: e || 'ease' }));
  switch (id) {
    case 'fadeIn': keys.opacity = K([0, 0, 'easeOut'], [0.5, o]); break;
    case 'fadeOut': keys.opacity = K([d - 0.5, o, 'easeIn'], [d, 0]); break;
    case 'popIn': keys.scale = K([0, 0, 'back'], [0.45, s]); break;
    case 'slideLeft': keys.x = K([0, x - 0.7, 'fast'], [0.6, x]); break;
    case 'slideRight': keys.x = K([0, x + 0.7, 'fast'], [0.6, x]); break;
    case 'slideUp': keys.y = K([0, y + 0.6, 'fast'], [0.6, y]); break;
    case 'bounceIn': keys.y = K([0, y - 0.6, 'bounce'], [1, y]); break;
    case 'spinIn': keys.rotation = K([0, r - 180, 'easeOut'], [0.7, r]); keys.scale = K([0, 0, 'easeOut'], [0.7, s]); break;
    case 'zoomExit': keys.scale = K([d - 0.5, s, 'backIn'], [d, 0]); break;
    case 'wiggle': expr.x = 'wiggle(3, 0.006)'; expr.y = 'wiggle(3, 0.01)'; expr.rotation = 'wiggle(2, 3)'; break;
    case 'pulse': expr.scale = 'value * (1 + 0.06 * sin(time * 6))'; break;
    case 'float': expr.y = 'value + 0.012 * sin(time * 2)'; break;
    case 'swing': expr.rotation = 'value + 12 * sin(time * 3)'; break;
    case 'spinLoop': expr.rotation = 'value + time * 90'; break;
    case 'beat': expr.scale = 'value * (1 + audio(0, 0.05) * 0.35)'; break;
    case 'typeOn': case 'cascade': case 'trackingIn': {
      if (c.kind !== 'text') return null;
      const an = (c.animators || []).slice();
      if (id === 'trackingIn') { keys.tracking = K([0, 60, 'easeOut'], [1, c.tracking || 0]); keys.opacity = K([0, 0], [0.6, o]); break; }
      an.push(id === 'typeOn' ? { shape: 'square', start: 0, end: 100, opacity: 0 } : { shape: 'rampUp', start: 0, end: 35, opacity: 0, y: 60, blur: 10 });
      const n = an.length - 1;
      if (id === 'typeOn') keys[`animators.${n}.start`] = K([0, 0, 'linear'], [Math.min(d, 1.6), 100]);
      else keys[`animators.${n}.offset`] = K([0, -35, 'easeOut'], [Math.min(d, 1.4), 100]);
      return { animators: an, keys };
    }
    case 'blurIn': {
      const fx = (c.fx || []).slice();
      fx.push({ type: 'blur', radius: 0 });
      keys[`fx.${fx.length - 1}.radius`] = K([0, 40, 'easeOut'], [0.6, 0]);
      keys.opacity = K([0, 0], [0.4, o]);
      return { fx, keys };
    }
    case 'drawOn':
      if (c.kind !== 'shape') return null;
      keys.trimEnd = K([0, 0, 'easeOut'], [1, 100]);
      break;
  }
  return { keys, expr };
}

// ---------- Sections motion de l'inspecteur ----------
function moSections(c, h) {
  const { num, sel, col, chk } = h;
  let html = '';
  const others = VD.p.clips.filter((x) => x.id !== c.id && x.kind !== 'audio' && !['camera', 'light'].includes(x.kind));
  const label = (x) => `${MO_KIND_ICON[x.kind] || { video: '🎞', image: '🖼', text: 'T', color: '■', effect: '✦' }[x.kind] || ''} ${String(x.kind === 'text' ? x.text : x.name || t('vd.k.' + x.kind)).slice(0, 28)}`;
  if (c.kind === 'shape') {
    html += `<h4>${t('mo.shape')}</h4>
      ${sel('shape', t('mo.shapeType'), ['rect', 'ellipse', 'polygon', 'star', 'line', 'path'], vdNames('mo.shapeTypes', ['rect', 'ellipse', 'polygon', 'star', 'line', 'path']), c.shape)}
      <div class="vd-grid2">${num('w', t('mo.w'), 0, 3000, 1, c.w)}${num('h', t('mo.h'), 0, 3000, 1, c.h)}</div>
      ${c.shape === 'rect' ? num('radius', t('mo.radius'), 0, 500, 1, c.radius) : ''}
      ${c.shape === 'star' || c.shape === 'polygon' ? `<div class="vd-grid2">${num('sides', t('mo.sides'), 3, 24, 1, c.sides)}${c.shape === 'star' ? num('inner', t('mo.inner'), 0.05, 1, 0.01, c.inner) : ''}</div>` : ''}
      ${c.shape === 'path' ? `<label>${t('mo.svgPath')}<input class="input mono" data-k="d" value="${esc(c.d || '')}" placeholder="M0 0 C100 -100 200 100 300 0"></label>${chk('smooth', t('mo.smooth'), c.smooth)}` : ''}
      <div class="vd-grid2">${col('fill', t('mo.fill'), c.fill, true)}${col('fill2', t('mo.fill2'), c.fill2, true)}</div>
      ${c.fill2 ? `<div class="vd-grid2">${sel('gradType', t('mo.gradType'), ['linear', 'radial'], vdNames('mo.gradTypes', ['linear', 'radial']), c.gradType)}${num('gradAngle', t('vd.angle'), -180, 180, 1, c.gradAngle)}</div>` : ''}
      <div class="vd-grid2">${col('stroke', t('vd.stroke'), c.stroke, true)}${num('strokeWidth', t('vd.strokeWidth'), 0, 200, 0.5, c.strokeWidth)}</div>
      <h4>${t('mo.trim')}</h4>
      <div class="vd-grid2">${num('trimStart', t('mo.trimStart'), 0, 100, 0.5, c.trimStart)}${num('trimEnd', t('mo.trimEnd'), 0, 100, 0.5, c.trimEnd)}</div>
      ${num('trimOffset', t('mo.trimOffset'), -720, 720, 1, c.trimOffset)}
      <h4>${t('mo.repeater')}</h4>
      <div class="vd-grid2">${num('repeat', t('mo.copies'), 1, 50, 1, c.repeat)}${num('repeatRotation', t('vd.rotation'), -180, 180, 1, c.repeatRotation)}</div>
      <div class="vd-grid2">${num('repeatX', 'X', -1000, 1000, 1, c.repeatX)}${num('repeatY', 'Y', -1000, 1000, 1, c.repeatY)}</div>
      <div class="vd-grid2">${num('repeatScale', t('vd.scale'), 0, 2, 0.01, c.repeatScale)}${num('repeatOpacity', t('vd.opacity'), 0, 1, 0.01, c.repeatOpacity)}</div>`;
  }
  if (c.kind === 'particles') {
    const PS = ['circle', 'square', 'star', 'ring', 'spark', 'soft', 'smoke', 'glow', 'image'];
    html += `<h4>${t('mo.emitter')}</h4>
      <div class="vd-grid2">${sel('particle', t('mo.particle'), PS, vdNames('mo.particleShapes', PS), c.particle)}${num('rate', t('mo.rate'), 0, 800, 1, c.rate)}</div>
      <div class="vd-grid2">${num('emitX', t('mo.emitX'), -0.5, 1.5, 0.01, c.emitX ?? 0.5)}${num('emitY', t('mo.emitY'), -0.5, 1.5, 0.01, c.emitY ?? 0.5)}</div>
      <div class="vd-grid2">${num('emitW', t('mo.emitW'), 0, 2, 0.01, c.emitW || 0)}${num('emitH', t('mo.emitH'), 0, 2, 0.01, c.emitH || 0)}</div>
      <div class="vd-grid2">${num('direction', t('mo.direction'), -180, 180, 1, c.direction ?? -90)}${num('spread', t('mo.spread'), 0, 360, 1, c.spread ?? 60)}</div>
      <div class="vd-grid2">${num('speed', t('vd.speed'), 0, 3000, 1, c.speed ?? 300)}${num('gravity', t('mo.gravity'), -3000, 3000, 1, c.gravity || 0)}</div>
      <div class="vd-grid2">${num('life', t('mo.life'), 0.1, 20, 0.1, c.life)}${num('burst', t('mo.burst'), 0, 2000, 1, c.burst || 0)}</div>
      <div class="vd-grid2">${num('size', t('vd.size'), 0, 600, 1, c.size ?? 12)}${num('sizeEnd', t('mo.sizeEnd'), 0, 600, 1, c.sizeEnd ?? c.size ?? 12)}</div>
      <div class="vd-grid2">${num('opacityStart', t('mo.opacityStart'), 0, 1, 0.01, c.opacityStart ?? 1)}${num('opacityEnd', t('mo.opacityEnd'), 0, 1, 0.01, c.opacityEnd ?? 0)}</div>
      <div class="vd-grid2">${num('turbulence', t('mo.turbulence'), 0, 400, 1, c.turbulence || 0)}${num('drag', t('mo.drag'), 0, 5, 0.05, c.drag || 0)}</div>
      <div class="vd-grid2">${num('spin', t('mo.spin'), -1440, 1440, 1, c.spin || 0)}${num('seed', t('mo.seed'), 1, 999, 1, c.seed || 1)}</div>
      <div class="vd-grid2">${col('color', t('vd.color'), c.color)}${col('colorEnd', t('mo.colorEnd'), c.colorEnd, true)}</div>
      ${c.particle === 'image' ? `<label>${t('mo.sprite')}<select class="select" data-k="media"><option value="">…</option>${VD.p.media.filter((m) => m.kind === 'image').map((m) => `<option value="${m.id}" ${m.id === c.media ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}</select></label>` : ''}
      <div class="row">${chk('glow', t('mo.additive'), c.glow)}${chk('randomRotation', t('mo.randomRot'), c.randomRotation)}</div>`;
  }
  if (c.kind === 'camera') {
    html += `<h4>${icon('video')} ${t('vd.k.camera')}</h4><p class="muted small">${t('mo.cameraHint')}</p>
      <div class="vd-grid2">${num('x', 'X', -2, 3, 0.01, c.x)}${num('y', 'Y', -2, 3, 0.01, c.y)}</div>
      ${num('z', 'Z', -10000, 2000, 1, c.z)}
      <div class="vd-grid2">${num('poiX', t('mo.poi') + ' X', -2, 3, 0.01, c.poiX)}${num('poiY', t('mo.poi') + ' Y', -2, 3, 0.01, c.poiY)}</div>
      ${num('poiZ', t('mo.poi') + ' Z', -5000, 5000, 1, c.poiZ)}
      <div class="vd-grid2">${num('zoom', t('mo.zoom'), 50, 10000, 1, c.zoom)}${num('roll', t('mo.roll'), -180, 180, 1, c.roll)}</div>
      ${chk('dof', t('mo.dof'), c.dof)}
      ${c.dof ? `<div class="vd-grid2">${num('focus', t('mo.focus'), 1, 10000, 1, c.focus)}${num('aperture', t('mo.aperture'), 0, 200, 1, c.aperture)}</div>` : ''}`;
    return html + moAnimSection(c);
  }
  if (c.kind === 'light') {
    const LT = ['point', 'parallel', 'ambient', 'spot'];
    html += `<h4>${icon('spark')} ${t('vd.k.light')}</h4><p class="muted small">${t('mo.lightHint')}</p>
      <div class="vd-grid2">${sel('lightType', t('mo.lightType'), LT, vdNames('mo.lightTypes', LT), c.lightType)}${num('intensity', t('mo.intensity'), 0, 5, 0.01, c.intensity)}</div>
      ${col('color', t('vd.color'), c.color)}
      <div class="vd-grid2">${num('x', 'X', -2, 3, 0.01, c.x)}${num('y', 'Y', -2, 3, 0.01, c.y)}</div>${num('z', 'Z', -5000, 5000, 1, c.z)}
      ${c.lightType === 'spot' || c.lightType === 'parallel' ? `<div class="vd-grid2">${num('poiX', t('mo.poi') + ' X', -2, 3, 0.01, c.poiX)}${num('poiY', t('mo.poi') + ' Y', -2, 3, 0.01, c.poiY)}</div>` : ''}
      ${c.lightType === 'spot' ? num('cone', t('mo.cone'), 1, 180, 1, c.cone) : ''}`;
    return html + moAnimSection(c);
  }
  if (c.kind === 'text') {
    html += `<h4>${t('mo.textAnimators')}</h4>${num('tracking', t('mo.tracking'), -50, 400, 0.5, c.tracking || 0)}
      <p class="muted small">${t('mo.animatorHint')}</p>
      ${(c.animators || []).map((a, i) => {
        const P = `animators.${i}.`;
        const SS = ['square', 'rampUp', 'rampDown', 'triangle', 'round', 'smooth'];
        return `<div class="mo-box"><div class="mo-box-head"><b>${t('mo.animator')} ${i + 1}</b><span><button class="icon-btn" data-arm="${i}">×</button></span></div>
          <div class="vd-grid2">${sel(P + 'shape', t('mo.selShape'), SS, vdNames('mo.selShapes', SS), a.shape)}${sel(P + 'basedOn', t('mo.basedOn'), ['characters', 'words', 'lines'], vdNames('mo.basedOnNames', ['characters', 'words', 'lines']), a.basedOn)}</div>
          <div class="vd-grid2">${num(P + 'start', t('vd.start') + ' %', 0, 100, 1, a.start ?? 0)}${num(P + 'end', t('mo.end') + ' %', 0, 100, 1, a.end ?? 100)}</div>
          <div class="vd-grid2">${num(P + 'offset', t('mo.offset') + ' %', -100, 100, 1, a.offset || 0)}${num(P + 'amount', t('mo.amount') + ' %', 0, 100, 1, a.amount ?? 100)}</div>
          <div class="vd-grid2">${num(P + 'x', 'X px', -1000, 1000, 1, a.x || 0)}${num(P + 'y', 'Y px', -1000, 1000, 1, a.y || 0)}</div>
          <div class="vd-grid2">${num(P + 'scale', t('vd.scale'), 0, 5, 0.01, a.scale ?? 1)}${num(P + 'rotation', t('vd.rotation'), -360, 360, 1, a.rotation || 0)}</div>
          <div class="vd-grid2">${num(P + 'opacity', t('vd.opacity'), 0, 1, 0.01, a.opacity ?? 1)}${num(P + 'blur', t('mo.blurPx'), 0, 60, 0.5, a.blur || 0)}</div>
          <div class="vd-grid2">${num(P + 'tracking', t('mo.tracking'), -50, 300, 0.5, a.tracking || 0)}${col(P + 'fill', t('mo.fill'), a.fill, true)}</div></div>`;
      }).join('')}
      <button class="btn" id="mo-add-anim">＋ ${t('mo.addAnimator')}</button>`;
  }
  if (c.kind === 'video') html += `<h4>${t('mo.time')}</h4>${chk('_remap', t('mo.timeRemap'), Boolean(c.keys && c.keys.time))}
    <p class="muted small">${t('mo.timeRemapHint')}</p>
    <h4>${icon('target')} ${t('mo.tracking3')}</h4><p class="muted small">${t('mo.trackHint')}</p><button class="btn" id="mo-track">${icon('target')} ${t('mo.trackPoint')}</button>`;
  if (c.kind === 'audio' || c.kind === 'video') {
    const m = VD.p.media.find((x) => x.id === c.media);
    if (c.kind === 'audio') html += `<p class="muted small">${m && m.env ? '〰 ' + t('mo.audioReady') : t('mo.audioWait')}</p>`;
    if (c.kind === 'audio') return html + moAnimSection(c);
  }
  // Transformation et composition (calques visibles).
  html += `<h4>${t('mo.transform')}</h4>
    <div class="row">${chk('threeD', icon('cube') + ' ' + t('mo.threeD'), c.threeD)}${chk('motionBlur', icon('trending') + ' ' + t('mo.motionBlur'), c.motionBlur)}</div>
    ${c.threeD ? `${num('z', 'Z', -5000, 5000, 1, c.z)}<div class="vd-grid2">${num('rotX', t('mo.rotX'), -360, 360, 1, c.rotX)}${num('rotY', t('mo.rotY'), -360, 360, 1, c.rotY)}</div>` : ''}
    <div class="vd-grid2">${num('scaleX', t('mo.scaleX'), -5, 5, 0.01, c.scaleX ?? 1)}${num('scaleY', t('mo.scaleY'), -5, 5, 0.01, c.scaleY ?? 1)}</div>
    <div class="vd-grid2">${num('anchorX', t('mo.anchor') + ' X', -2000, 2000, 1, c.anchorX || 0)}${num('anchorY', t('mo.anchor') + ' Y', -2000, 2000, 1, c.anchorY || 0)}</div>
    <label>${t('mo.parent')}<select class="select" data-k="parent"><option value="">${t('vd.none')}</option>${others.map((x) => `<option value="${x.id}" ${x.id === c.parent ? 'selected' : ''}>${esc(label(x))}</option>`).join('')}</select></label>
    <div class="vd-grid2"><label>${t('mo.matte')}<select class="select" data-k="_matteLayer"><option value="">${t('vd.none')}</option>${others.map((x) => `<option value="${x.id}" ${c.matte && x.id === c.matte.layer ? 'selected' : ''}>${esc(label(x))}</option>`).join('')}</select></label>
    ${sel('_matteMode', t('mo.matteMode'), ['alpha', 'alpha-inverted', 'luma', 'luma-inverted'], vdNames('mo.matteModes', ['alpha', 'alpha-inverted', 'luma', 'luma-inverted']), (c.matte || {}).mode || 'alpha')}</div>`;
  // Effets.
  const FN = vdNames('mo.fxNames', Object.keys(MO_FX));
  html += `<h4>${t('mo.effects')}</h4>
    ${(c.fx || []).map((f, i) => {
      const def = MO_FX[f.type];
      if (!def) return '';
      return `<div class="mo-box ${f.on === false ? 'off' : ''}"><div class="mo-box-head"><label class="vd-chk"><input type="checkbox" data-fxon="${i}" ${f.on === false ? '' : 'checked'}> <b>${esc(FN[f.type])}</b></label>
        <span><button class="icon-btn" data-fxup="${i}" title="↑">↑</button><button class="icon-btn" data-fxrm="${i}">×</button></span></div>
        ${def[1].map(([k, a, b, s]) => (a === 'color' ? col(`fx.${i}.${k}`, t('mo.p.' + k), f[k], true) : num(`fx.${i}.${k}`, t('mo.p.' + k), a, b, s, f[k] ?? moFxDefault(f.type)[k] ?? 0))).join('')}</div>`;
    }).join('')}
    <select class="select" id="mo-fx-add"><option value="">＋ ${t('mo.addEffect')}</option>${MO_FX_GROUPS.map((g) => `<optgroup label="${esc(t('mo.fxg.' + g))}">${Object.keys(MO_FX).filter((k) => MO_FX[k][0] === g).map((k) => `<option value="${k}">${esc(FN[k])}</option>`).join('')}</optgroup>`).join('')}</select>`;
  // Masques.
  const MS = ['rect', 'ellipse', 'polygon', 'star', 'path'];
  html += `<h4>${t('mo.masks')}</h4><p class="muted small">${t('mo.maskHint')}</p>
    ${(c.masks || []).map((m, i) => {
      const P = `masks.${i}.`;
      const editing = VD.maskEdit && VD.maskEdit.clip === c.id && VD.maskEdit.i === i;
      return `<div class="mo-box ${m.on === false ? 'off' : ''}"><div class="mo-box-head"><label class="vd-chk"><input type="checkbox" data-mkon="${i}" ${m.on === false ? '' : 'checked'}> <b>${t('mo.mask')} ${i + 1}</b></label><span><button class="icon-btn" data-mkrm="${i}">×</button></span></div>
        <div class="vd-grid2">${sel(P + 'shape', t('mo.shapeType'), MS, vdNames('mo.shapeTypes', ['rect', 'ellipse', 'polygon', 'star', 'line', 'path']), m.shape)}${sel(P + 'mode', t('mo.maskMode'), ['add', 'subtract', 'intersect'], vdNames('mo.maskModes', ['add', 'subtract', 'intersect']), m.mode)}</div>
        ${m.shape === 'path' ? `<div class="row"><button class="btn ${editing ? 'primary' : ''}" data-mkedit="${i}">✎ ${t(editing ? 'mo.maskDone' : 'mo.maskDraw')}</button>${chk(P + 'smooth', t('mo.smooth'), m.smooth)}</div><p class="muted small">${t('mo.maskPoints', { n: (m.points || []).length })}</p>`
          : `<div class="vd-grid2">${num(P + 'x', 'X', -0.5, 1.5, 0.005, m.x ?? 0.5)}${num(P + 'y', 'Y', -0.5, 1.5, 0.005, m.y ?? 0.5)}</div><div class="vd-grid2">${num(P + 'w', t('mo.w'), 0, 2, 0.005, m.w ?? 0.5)}${num(P + 'h', t('mo.h'), 0, 2, 0.005, m.h ?? 0.5)}</div>${num(P + 'rotation', t('vd.rotation'), -180, 180, 1, m.rotation || 0)}`}
        <div class="vd-grid2">${num(P + 'feather', t('mo.feather'), 0, 300, 1, m.feather || 0)}${num(P + 'expansion', t('mo.expansion'), -300, 300, 1, m.expansion || 0)}</div>
        <div class="vd-grid2">${num(P + 'opacity', t('vd.opacity'), 0, 1, 0.01, m.opacity ?? 1)}${chk(P + 'invert', t('mo.invert'), m.invert)}</div></div>`;
    }).join('')}
    <div class="vd-chips"><button class="chip" data-mkadd="rect">▭ ${t('mo.shapeTypes').split('|')[0]}</button><button class="chip" data-mkadd="ellipse">◯ ${t('mo.shapeTypes').split('|')[1]}</button><button class="chip" data-mkadd="path">✎ ${t('mo.penMask')}</button></div>`;
  return html + moAnimSection(c);
}
const moFxDefault = (type) => (window.MotionGL && MotionGL.FX[type] ? MotionGL.FX[type].u : MO_FX_DEF[type] || {});

// Propriétés animées du calque (images clés, boucles, courbes) et expressions.
function moAnimSection(c) {
  const paths = [...new Set([...Object.keys(c.keys || {}), ...Object.keys(c.expr || {})])];
  const LN = vdNames('mo.loopNames', MO_LOOPS.map((x) => x || 'none'));
  const errs = VD.engine.exprErrors;
  return `<h4>◆ ${t('mo.animation')}</h4>
    ${paths.length ? '' : `<p class="muted small">${t('mo.noKeys')}</p>`}
    ${paths.map((p) => {
      const n = moKeys(c, p).length;
      const err = errs.get(c.id + ':' + p);
      return `<div class="mo-prop"><div class="mo-prop-head"><b class="mono">${esc(p)}</b>${n ? `<small>${n} ◆</small>` : ''}<span>
        ${n ? `<button class="icon-btn" data-kprev="${esc(p)}" title="${t('mo.prevKey')}">◀</button><button class="icon-btn" data-knext="${esc(p)}" title="${t('mo.nextKey')}">▶</button><button class="icon-btn" data-graph="${esc(p)}" title="${t('mo.graph')}">📈</button>` : ''}
        <button class="icon-btn" data-kclear="${esc(p)}" title="${t('mo.clearProp')}">×</button></span></div>
        ${n > 1 ? `<label class="mo-inline">${t('mo.loop')}<select class="select" data-loop="${esc(p)}">${MO_LOOPS.map((l) => `<option value="${l}" ${((c.loops || {})[p] || '') === l ? 'selected' : ''}>${esc(LN[l || 'none'])}</option>`).join('')}</select></label>` : ''}
        <textarea class="input mono mo-expr" data-expr="${esc(p)}" rows="1" placeholder="${t('mo.exprPh')}" spellcheck="false">${esc((c.expr || {})[p] || '')}</textarea>
        ${err ? `<p class="vd-err">⚠ ${esc(err)}</p>` : ''}</div>`;
    }).join('')}
    <div class="row"><input class="input mono" id="mo-expr-path" list="mo-paths" placeholder="${t('mo.exprPath')}"><datalist id="mo-paths">${['x', 'y', 'scale', 'rotation', 'opacity', 'z', 'rotX', 'rotY', 'volume', 'size', 'tracking', 'trimEnd', 'time'].map((x) => `<option value="${x}">`).join('')}</datalist><button class="btn" id="mo-expr-add">＋ =</button></div>
    <p class="muted small">${t('mo.exprHint')}</p>`;
}

// Branche les commandes motion de l'inspecteur. change(k, v) = modification normale (aperçu + envoi).
function moBind(box, c, change, send) {
  const local = () => moLocal(c);
  $$('[data-kf]', box).forEach((b) => b.onclick = (e) => {
    e.preventDefault();
    const p = b.dataset.kf;
    const base = Motion.getPath(c, p);
    const cur = moVal(c, p, base ?? 0);
    const i = moKeyAt(c, p);
    c.keys = c.keys || {};
    if (i >= 0) {
      const list = moKeys(c, p).filter((_, j) => j !== i);
      if (list.length) c.keys[p] = list;
      else { delete c.keys[p]; if (!p.includes('.')) c[p] = cur; else Motion.setPath(c, p, cur); }
    } else moSetKey(c, p, cur);
    const top = p.split('.')[0];
    send({ keys: c.keys, ...(top !== p ? { [top]: c[top] } : { [p]: c[p] }) });
  });
  $$('[data-kprev],[data-knext]', box).forEach((b) => b.onclick = () => {
    const p = b.dataset.kprev || b.dataset.knext;
    const l = local();
    const ks = moKeys(c, p).map((k) => k.t);
    const tt = b.dataset.kprev ? ks.filter((x) => x < l - 1e-3).pop() : ks.find((x) => x > l + 1e-3);
    if (tt !== undefined) VD.engine.seek(c.start + tt).then(() => vdInspector());
  });
  $$('[data-kclear]', box).forEach((b) => b.onclick = () => {
    const p = b.dataset.kclear;
    const cur = moVal(c, p, Motion.getPath(c, p) ?? 0);
    if (c.keys) delete c.keys[p];
    if (c.expr) delete c.expr[p];
    if (c.loops) delete c.loops[p];
    if (p !== 'time') Motion.setPath(c, p, cur);
    const top = p.split('.')[0];
    send({ keys: c.keys || {}, expr: c.expr || {}, loops: c.loops || {}, ...(p !== 'time' && { [top]: c[top] }) });
  });
  $$('[data-loop]', box).forEach((s) => s.onchange = () => { c.loops = { ...(c.loops || {}) }; if (s.value) c.loops[s.dataset.loop] = s.value; else delete c.loops[s.dataset.loop]; send({ loops: c.loops }); });
  $$('[data-graph]', box).forEach((b) => b.onclick = () => moGraph(c, b.dataset.graph));
  $$('[data-expr]', box).forEach((ta) => {
    ta.oninput = () => { ta.rows = Math.min(8, ta.value.split('\n').length); };
    ta.onchange = () => { c.expr = { ...(c.expr || {}) }; if (ta.value.trim()) c.expr[ta.dataset.expr] = ta.value; else delete c.expr[ta.dataset.expr]; send({ expr: c.expr }); };
  });
  const ea = $('#mo-expr-add', box);
  if (ea) ea.onclick = () => {
    const p = $('#mo-expr-path', box).value.trim();
    if (!/^(?:(?:fx|masks|animators)\.\d{1,2}\.)?[a-zA-Z][a-zA-Z0-9]{0,30}$/.test(p)) return toast(t('mo.badPath'), true);
    c.expr = { ...(c.expr || {}), [p]: (c.expr || {})[p] || 'value' };
    send({ expr: c.expr });
  };
  // Effets.
  const fxSend = () => send({ fx: c.fx, keys: c.keys || {} });
  const fa = $('#mo-fx-add', box);
  if (fa) fa.onchange = () => { if (!fa.value) return; c.fx = [...(c.fx || []), { type: fa.value, ...moFxDefault(fa.value) }]; fxSend(); };
  $$('[data-fxon]', box).forEach((i) => i.onchange = () => { c.fx[i.dataset.fxon].on = i.checked; fxSend(); });
  $$('[data-fxrm]', box).forEach((b) => b.onclick = () => { const i = Number(b.dataset.fxrm); c.fx.splice(i, 1); moShiftPaths(c, 'fx', i, -1); fxSend(); });
  $$('[data-fxup]', box).forEach((b) => b.onclick = () => { const i = Number(b.dataset.fxup); if (!i) return; [c.fx[i - 1], c.fx[i]] = [c.fx[i], c.fx[i - 1]]; moSwapPaths(c, 'fx', i - 1, i); fxSend(); });
  // Masques.
  $$('[data-mkadd]', box).forEach((b) => b.onclick = () => {
    const shape = b.dataset.mkadd;
    c.masks = [...(c.masks || []), shape === 'path' ? { shape: 'path', points: [], smooth: false } : { shape, x: 0.5, y: 0.5, w: 0.5, h: 0.5 }];
    if (shape === 'path') VD.maskEdit = { clip: c.id, i: c.masks.length - 1 };
    send({ masks: c.masks });
  });
  $$('[data-mkon]', box).forEach((i) => i.onchange = () => { c.masks[i.dataset.mkon].on = i.checked; send({ masks: c.masks }); });
  $$('[data-mkrm]', box).forEach((b) => b.onclick = () => { const i = Number(b.dataset.mkrm); c.masks.splice(i, 1); moShiftPaths(c, 'masks', i, -1); VD.maskEdit = null; send({ masks: c.masks, keys: c.keys || {} }); });
  $$('[data-mkedit]', box).forEach((b) => b.onclick = () => { const i = Number(b.dataset.mkedit); VD.maskEdit = VD.maskEdit && VD.maskEdit.i === i && VD.maskEdit.clip === c.id ? null : { clip: c.id, i }; vdInspector(); moOverlay(); });
  // Animateurs de texte.
  const aa = $('#mo-add-anim', box);
  if (aa) aa.onclick = () => { c.animators = [...(c.animators || []), { shape: 'rampUp', start: 0, end: 100, opacity: 0.2, y: 0 }]; send({ animators: c.animators }); };
  $$('[data-arm]', box).forEach((b) => b.onclick = () => { const i = Number(b.dataset.arm); c.animators.splice(i, 1); moShiftPaths(c, 'animators', i, -1); send({ animators: c.animators, keys: c.keys || {} }); });
  const tr = $('#mo-track', box);
  if (tr) tr.onclick = () => moTrackStart(c);
}
// Après suppression d'un effet / masque : les chemins animés « fx.3.x » suivent leur élément.
function moShiftPaths(c, list, removed) {
  for (const obj of ['keys', 'expr', 'loops']) {
    if (!c[obj]) continue;
    const out = {};
    for (const [p, v] of Object.entries(c[obj])) {
      const m = p.match(/^(\w+)\.(\d+)\.(.+)$/);
      if (!m || m[1] !== list) { out[p] = v; continue; }
      const n = Number(m[2]);
      if (n === removed) continue;
      out[n > removed ? `${list}.${n - 1}.${m[3]}` : p] = v;
    }
    c[obj] = out;
  }
}
function moSwapPaths(c, list, a, b) {
  for (const obj of ['keys', 'expr', 'loops']) {
    if (!c[obj]) continue;
    const out = {};
    for (const [p, v] of Object.entries(c[obj])) {
      const m = p.match(/^(\w+)\.(\d+)\.(.+)$/);
      const n = m && m[1] === list ? Number(m[2]) : -1;
      out[n === a ? `${list}.${b}.${m[3]}` : n === b ? `${list}.${a}.${m[3]}` : p] = v;
    }
    c[obj] = out;
  }
}
// Valeur modifiée dans l'inspecteur : image clé si la propriété est animée, sinon valeur de base.
function moChange(c, k, v, set) {
  if (k === '_matteLayer' || k === '_matteMode') {
    const m = { layer: (c.matte || {}).layer || '', mode: (c.matte || {}).mode || 'alpha' };
    if (k === '_matteLayer') m.layer = v; else m.mode = v;
    c.matte = m.layer ? m : null;
    set.matte = c.matte;
    return true;
  }
  if (k === '_remap') {
    c.keys = { ...(c.keys || {}) };
    if (v) c.keys.time = [{ t: 0, v: c.in || 0, e: 'linear' }, { t: c.duration, v: (c.in || 0) + c.duration * (c.speed || 1), e: 'linear' }];
    else delete c.keys.time;
    set.keys = c.keys;
    return true;
  }
  if (typeof v === 'number' && moKeys(c, k).length) { moSetKey(c, k, v); set.keys = c.keys; return true; }
  if (k.includes('.')) {
    const top = k.split('.')[0];
    Motion.setPath(c, k, v);
    set[top] = c[top];
    return true;
  }
  return false;
}

// ---------- Éditeur de courbes (Graph Editor) ----------
function moGraph(c, path) {
  let keys = JSON.parse(JSON.stringify(moKeys(c, path)));
  if (!keys.length) return;
  let selK = 0;
  let speed = false;
  const W = 640, H = 280, PAD = 28;
  const ENA = vdNames('mo.easeNames', MO_EASES);
  openModal(`<h2>${icon('trending')} ${t('mo.graph')} · <span class="mono">${esc(path)}</span></h2>
    <div class="row"><button class="chip on" id="mog-val">${t('mo.valueGraph')}</button><button class="chip" id="mog-spd">${t('mo.speedGraph')}</button><span style="flex:1"></span><button class="btn" id="mog-add">◆ ${t('mo.addKeyHere')}</button><button class="btn" id="mog-del">× ${t('mo.delKey')}</button></div>
    <canvas id="mog-cv" width="${W}" height="${H}" class="mo-graph"></canvas>
    <div class="mo-graph-low"><div><p class="muted small">${t('mo.easeHint')}</p><div class="vd-chips" id="mog-eases">${MO_EASES.map((e) => `<button class="chip" data-ease="${e}">${esc(ENA[e])}</button>`).join('')}</div>
      <div class="vd-grid2"><label>t (s)<input class="input" type="number" step="0.01" id="mog-t"></label><label>${t('mo.value')}<input class="input" id="mog-v"></label></div></div>
      <div><p class="muted small">${t('mo.bezierHint')}</p><canvas id="mog-bz" width="170" height="170" class="mo-bz"></canvas></div></div>
    <div class="row"><span style="flex:1"></span><button class="btn" id="mog-cancel">${t('vd.cancel')}</button><button class="btn primary" id="mog-save">${t('vd.save')}</button></div>`);
  const cv = $('#mog-cv'), g = cv.getContext('2d');
  const bz = $('#mog-bz'), bg = bz.getContext('2d');
  const isNum = () => keys.every((k) => typeof k.v === 'number');
  const fake = () => ({ ...c, keys: { [path]: keys }, expr: {}, loops: {} });
  const val = (tt) => { const v = Motion.propValue(fake(), path, tt, 0, null); return typeof v === 'number' ? v : Array.isArray(v) && typeof v[0] === 'number' ? v[0] : 0; };
  const range = () => {
    const vs = [];
    for (let i = 0; i <= 120; i++) { const tt = (i / 120) * c.duration; vs.push(speed ? (val(tt + 0.01) - val(tt)) / 0.01 : val(tt)); }
    let lo = Math.min(...vs), hi = Math.max(...vs);
    if (hi - lo < 1e-6) { lo -= 1; hi += 1; }
    const p = (hi - lo) * 0.12;
    return [lo - p, hi + p, vs];
  };
  const X = (tt) => PAD + (tt / c.duration) * (W - PAD * 2);
  const TT = (x) => Math.max(0, Math.min(c.duration, ((x - PAD) / (W - PAD * 2)) * c.duration));
  let lo = 0, hi = 1;
  const Y = (v) => H - PAD - ((v - lo) / (hi - lo)) * (H - PAD * 2);
  const V = (y) => lo + ((H - PAD - y) / (H - PAD * 2)) * (hi - lo);
  const draw = () => {
    let vs;
    [lo, hi, vs] = range();
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#0f0c18'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(255,255,255,.07)'; g.lineWidth = 1;
    for (let i = 0; i <= 10; i++) { g.beginPath(); g.moveTo(X((i / 10) * c.duration), PAD); g.lineTo(X((i / 10) * c.duration), H - PAD); g.stroke(); }
    g.fillStyle = 'rgba(255,255,255,.45)'; g.font = '11px Inter, sans-serif';
    g.fillText(moRound(hi, 0.01), 4, PAD - 8); g.fillText(moRound(lo, 0.01), 4, H - 8); g.fillText(`${moRound(c.duration, 0.01)} s`, W - PAD - 30, H - 8);
    // Tête de lecture.
    const l = moLocal(c);
    g.strokeStyle = '#ff4d6d'; g.beginPath(); g.moveTo(X(l), PAD); g.lineTo(X(l), H - PAD); g.stroke();
    g.strokeStyle = speed ? '#06d6a0' : '#a78bfa'; g.lineWidth = 2; g.beginPath();
    vs.forEach((v, i) => { const x = X((i / 120) * c.duration); const y = Y(v); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.stroke();
    if (!speed) keys.forEach((k, i) => {
      const v = typeof k.v === 'number' ? k.v : Array.isArray(k.v) && typeof k.v[0] === 'number' ? k.v[0] : 0;
      g.save(); g.translate(X(k.t), Y(v)); g.rotate(Math.PI / 4);
      g.fillStyle = i === selK ? '#ffd166' : '#ffffff'; g.fillRect(-5, -5, 10, 10); g.restore();
    });
    const k = keys[selK];
    if (k) {
      $('#mog-t').value = k.t;
      $('#mog-v').value = typeof k.v === 'number' ? moRound(k.v, 0.001) : JSON.stringify(k.v);
      $$('[data-ease]').forEach((b) => b.classList.toggle('on', b.dataset.ease === (typeof k.e === 'string' ? k.e : 'ease') && !Array.isArray(k.e)));
    }
    drawBz();
  };
  // Courbe de Bézier de la clé choisie (vitesse du segment qui part de cette clé).
  const bezOf = (e) => Array.isArray(e) ? e : { linear: [0, 0, 1, 1], ease: [0.33, 0, 0.67, 1], easeIn: [0.42, 0, 1, 1], easeOut: [0, 0, 0.58, 1], fast: [0.16, 1, 0.3, 1] }[e || 'ease'] || null;
  const BZ = (x, y) => [15 + x * 140, 155 - y * 140];
  const drawBz = () => {
    bg.clearRect(0, 0, 170, 170);
    bg.fillStyle = '#0f0c18'; bg.fillRect(0, 0, 170, 170);
    const k = keys[selK];
    const b = k && bezOf(k.e);
    bg.strokeStyle = 'rgba(255,255,255,.15)'; bg.strokeRect(15, 15, 140, 140);
    if (!b) { bg.fillStyle = 'rgba(255,255,255,.5)'; bg.font = '11px Inter'; bg.fillText(ENA[k && k.e] || '', 20, 88); return; }
    const [p0, p1, p2, p3] = [BZ(0, 0), BZ(b[0], b[1]), BZ(b[2], b[3]), BZ(1, 1)];
    bg.strokeStyle = 'rgba(255,255,255,.35)'; bg.beginPath(); bg.moveTo(...p0); bg.lineTo(...p1); bg.moveTo(...p3); bg.lineTo(...p2); bg.stroke();
    bg.strokeStyle = '#a78bfa'; bg.lineWidth = 2; bg.beginPath(); bg.moveTo(...p0); bg.bezierCurveTo(...p1, ...p2, ...p3); bg.stroke();
    bg.fillStyle = '#ffd166'; for (const p of [p1, p2]) { bg.beginPath(); bg.arc(p[0], p[1], 5, 0, 7); bg.fill(); }
  };
  draw();
  $('#mog-val').onclick = () => { speed = false; $('#mog-val').classList.add('on'); $('#mog-spd').classList.remove('on'); draw(); };
  $('#mog-spd').onclick = () => { speed = true; $('#mog-spd').classList.add('on'); $('#mog-val').classList.remove('on'); draw(); };
  $$('[data-ease]').forEach((b) => b.onclick = () => { if (keys[selK]) { keys[selK].e = b.dataset.ease; draw(); } });
  $('#mog-t').onchange = () => { const k = keys[selK]; k.t = Math.max(0, Math.min(c.duration, Number($('#mog-t').value) || 0)); keys.sort((a, b) => a.t - b.t); selK = keys.indexOf(k); draw(); };
  $('#mog-v').onchange = () => { const s = $('#mog-v').value; try { keys[selK].v = /^[\[{]/.test(s.trim()) ? JSON.parse(s) : /^#|rgb/.test(s) ? s : Number(s); } catch {} draw(); };
  $('#mog-add').onclick = () => { const l = moLocal(c); const v = val(l); keys.push({ t: Math.round(l * 1000) / 1000, v: isNum() ? v : JSON.parse(JSON.stringify(keys[0].v)), e: 'ease' }); keys.sort((a, b) => a.t - b.t); selK = keys.findIndex((k) => k.t === Math.round(l * 1000) / 1000); draw(); };
  $('#mog-del').onclick = () => { if (keys.length > 1) { keys.splice(selK, 1); selK = Math.max(0, selK - 1); draw(); } };
  // Glisser une clé : temps (aimanté aux images) et valeur.
  cv.onpointerdown = (e) => {
    if (speed) return;
    const r = cv.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W, py = ((e.clientY - r.top) / r.height) * H;
    const i = keys.findIndex((k) => Math.hypot(X(k.t) - px, Y(typeof k.v === 'number' ? k.v : (k.v || [0])[0] || 0) - py) < 10);
    if (i < 0) return;
    selK = i;
    const k = keys[i];
    const [lo0, hi0] = [lo, hi];
    const mv = (ev) => {
      const x = ((ev.clientX - r.left) / r.width) * W, y = ((ev.clientY - r.top) / r.height) * H;
      k.t = Math.round(TT(x) * moFps()) / moFps();
      if (typeof k.v === 'number') { lo = lo0; hi = hi0; k.v = Number(V(y).toFixed(4)); }
      draw();
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); keys.sort((a, b) => a.t - b.t); selK = keys.indexOf(k); draw(); };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
    draw();
  };
  // Poignées de Bézier (vitesse personnalisée).
  bz.onpointerdown = (e) => {
    const k = keys[selK];
    if (!k) return;
    let b = bezOf(k.e) || [0.33, 0, 0.67, 1];
    const r = bz.getBoundingClientRect();
    const pt = (ev) => [((ev.clientX - r.left) / r.width) * 170, ((ev.clientY - r.top) / r.height) * 170];
    const [px, py] = pt(e);
    const h1 = BZ(b[0], b[1]), h2 = BZ(b[2], b[3]);
    const which = Math.hypot(h1[0] - px, h1[1] - py) < Math.hypot(h2[0] - px, h2[1] - py) ? 0 : 2;
    const mv = (ev) => {
      const [x, y] = pt(ev);
      b = b.slice();
      b[which] = Math.max(0, Math.min(1, (x - 15) / 140));
      b[which + 1] = Math.max(-1, Math.min(2, (155 - y) / 140));
      k.e = b.map((n) => Math.round(n * 1000) / 1000);
      draw();
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
    mv(e);
  };
  $('#mog-cancel').onclick = closeModal;
  $('#mog-save').onclick = () => { closeModal(); c.keys = { ...(c.keys || {}), [path]: keys }; vdOps([{ op: 'update', id: c.id, set: { keys: c.keys } }]); };
}

// ---------- Aperçu : masques dessinés à la plume, point de suivi ----------
// Repère : fractions de l'image au repos du calque ↔ pixels de la composition.
function moLayerMat(c) {
  if (c.threeD) return [1, 0, 0, 1, VD.p.width / 2, VD.p.height / 2];
  const m = VD.engine.matrixOf(c, VD.engine.time, null);
  return [m[0], m[1], m[4], m[5], m[12], m[13]];
}
function moToComp(c, fx, fy) {
  const [a, b, cc, d, e, f] = moLayerMat(c);
  const lx = fx * VD.p.width - VD.p.width / 2, ly = fy * VD.p.height - VD.p.height / 2;
  return [a * lx + cc * ly + e, b * lx + d * ly + f];
}
function moFromComp(c, x, y) {
  const [a, b, cc, d, e, f] = moLayerMat(c);
  const det = a * d - b * cc || 1;
  const px = x - e, py = y - f;
  const lx = (d * px - cc * py) / det, ly = (-b * px + a * py) / det;
  return [(lx + VD.p.width / 2) / VD.p.width, (ly + VD.p.height / 2) / VD.p.height];
}
// Position d'un clic dans l'aperçu, en pixels de la composition.
function moCanvasPoint(e) {
  const cv = $('#vd-canvas');
  const r = cv.getBoundingClientRect();
  return [((e.clientX - r.left) / r.width) * VD.p.width, ((e.clientY - r.top) / r.height) * VD.p.height];
}
function moOverlay() {
  const wrap = $('#vd-wrap');
  if (!wrap) return;
  let svg = $('#mo-overlay');
  const me = VD.maskEdit;
  const c = me && VD.p.clips.find((x) => x.id === me.clip);
  const m = c && c.masks && c.masks[me.i];
  if (!m) { if (svg) svg.remove(); if (me) VD.maskEdit = null; return; }
  const cv = $('#vd-canvas');
  const r = cv.getBoundingClientRect(), wr = wrap.getBoundingClientRect();
  if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.id = 'mo-overlay'; wrap.appendChild(svg); }
  Object.assign(svg.style, { left: `${r.left - wr.left}px`, top: `${r.top - wr.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  svg.setAttribute('viewBox', `0 0 ${VD.p.width} ${VD.p.height}`);
  const pts = moVal(c, `masks.${me.i}.points`, null) || m.points || [];
  const P = (Array.isArray(pts) ? pts : []).map((p) => moToComp(c, p[0], p[1]));
  const sw = VD.p.width / r.width;
  svg.innerHTML = `<path d="${P.length ? 'M' + P.map((p) => p.map((n) => n.toFixed(1)).join(' ')).join(' L') + 'Z' : ''}" fill="rgba(124,92,255,.12)" stroke="#ffd166" stroke-width="${2 * sw}"/>
    ${P.map((p, i) => `<circle data-pt="${i}" cx="${p[0]}" cy="${p[1]}" r="${6 * sw}" fill="${i ? '#fff' : '#ffd166'}" stroke="#000" stroke-width="${sw}"/>`).join('')}`;
  const save = (list) => {
    const path = `masks.${me.i}.points`;
    const set = {};
    if (moKeys(c, path).length) { moSetKey(c, path, list); set.keys = c.keys; } else { m.points = list; set.masks = c.masks; }
    vdOps([{ op: 'update', id: c.id, set }]);
  };
  // Clic sur l'image : ajoute un point ; glisser un point : le déplace ; double-clic : le retire.
  svg.onpointerdown = (e) => {
    e.stopPropagation();
    const list = (Array.isArray(pts) ? pts : []).map((p) => p.slice());
    const idx = e.target.dataset.pt !== undefined ? Number(e.target.dataset.pt) : -1;
    if (idx < 0) { const [x, y] = moCanvasPoint(e); list.push(moFromComp(c, x, y).map((n) => Math.round(n * 10000) / 10000)); save(list); return; }
    const mv = (ev) => {
      const [x, y] = moCanvasPoint(ev);
      list[idx] = moFromComp(c, x, y).map((n) => Math.round(n * 10000) / 10000);
      const cc = e.target;
      const [px, py] = moToComp(c, ...list[idx]);
      cc.setAttribute('cx', px); cc.setAttribute('cy', py);
    };
    const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(list); };
    addEventListener('pointermove', mv);
    addEventListener('pointerup', up);
  };
  svg.ondblclick = (e) => { if (e.target.dataset.pt === undefined) return; const list = pts.filter((_, i) => i !== Number(e.target.dataset.pt)); save(list); };
}

// ---------- Suivi de mouvement (point) et stabilisation ----------
function moTrackStart(c) {
  toast(t('mo.trackPick'));
  VD.pick = (x, y) => {
    VD.pick = null;
    const others = VD.p.clips.filter((x2) => x2.id !== c.id && x2.kind !== 'audio');
    openModal(`<h2>${icon('target')} ${t('mo.trackPoint')}</h2>
      <p class="muted">${t('mo.trackFrom', { t: vdTime(VD.engine.time) })}</p>
      <label>${t('mo.trackMode')}<select class="select" id="mot-mode">
        <option value="null">${t('mo.trackNull')}</option><option value="follow">${t('mo.trackFollow')}</option><option value="stabilize">${t('mo.trackStab')}</option></select></label>
      <label id="mot-tg-l">${t('mo.trackTarget')}<select class="select" id="mot-target">${others.map((o) => `<option value="${o.id}">${esc(o.kind === 'text' ? o.text : o.name || t('vd.k.' + o.kind))}</option>`).join('')}</select></label>
      <div class="vd-progress"><i id="mot-bar"></i></div>
      <div class="row"><span style="flex:1"></span><button class="btn" id="mot-cancel">${t('vd.cancel')}</button><button class="btn primary" id="mot-go">${t('mo.trackGo')}</button></div>`);
    let stop = false;
    $('#mot-cancel').onclick = () => { stop = true; closeModal(); };
    $('#mot-go').onclick = async () => {
      $('#mot-go').disabled = true;
      try {
        const r = await moTrack(VD.p, c.id, { x: x / VD.p.width, y: y / VD.p.height, time: VD.engine.time, mode: $('#mot-mode').value, target: $('#mot-target').value, onProgress: (f) => { const b = $('#mot-bar'); if (b) b.style.width = `${f * 100}%`; }, shouldStop: () => stop });
        closeModal();
        await vdOps(r.ops);
        toast(t('mo.trackDone', { n: r.points.length }));
      } catch (e) { if (!stop) toast(e.message, true); closeModal(); }
    };
  };
}
// Suit un point d'une vidéo (correspondance de motifs sur une version réduite en niveaux de gris) puis prépare les opérations.
// pt : fractions de la composition au temps time. Renvoie { points, ops }.
async function moTrack(p, clipId, { x, y, time, to, mode = 'null', target, onProgress, shouldStop } = {}) {
  const c = p.clips.find((z) => z.id === clipId);
  if (!c || c.kind !== 'video') throw new Error('Tracking needs a video clip');
  const m = p.media.find((z) => z.id === c.media);
  const eng = VideoEngine.math(p);
  const t0 = Math.max(c.start, Math.min(time ?? c.start, c.start + c.duration - 0.05));
  const t1 = Math.min(c.start + c.duration, to ?? c.start + c.duration);
  const el = document.createElement('video');
  el.muted = true; el.preload = 'auto'; el.src = m.url;
  await new Promise((res, rej) => { el.onloadeddata = res; el.onerror = () => rej(new Error('Video cannot be read')); });
  const sw = el.videoWidth, sh = el.videoHeight;
  const AW = Math.min(480, sw), s = AW / sw, AH = Math.round(sh * s);
  const work = document.createElement('canvas'); work.width = AW; work.height = AH;
  const g = work.getContext('2d', { willReadFrequently: true });
  // Taille dessinée du média (comme le moteur) pour passer des pixels vidéo au repère du calque.
  const W = p.width, H = p.height;
  const r0 = c.fit === 'fill' ? null : (c.fit === 'contain' ? Math.min : Math.max)(W / sw, H / sh);
  const dw = c.fit === 'fill' ? W : c.fit === 'none' ? sw : sw * r0, dh = c.fit === 'fill' ? H : c.fit === 'none' ? sh : sh * r0;
  const mat = (tt) => { const q = eng.matrixOf(c, tt, null); return [q[0], q[1], q[4], q[5], q[12], q[13]]; };
  const toComp = (tt, vx, vy) => { const [a, b, cc, d, e, f] = mat(tt); const lx = (vx / sw) * dw - dw / 2, ly = (vy / sh) * dh - dh / 2; return [a * lx + cc * ly + e, b * lx + d * ly + f]; };
  const fromComp = (tt, X, Y) => { const [a, b, cc, d, e, f] = mat(tt); const det = a * d - b * cc || 1; const px = X - e, py = Y - f; const lx = (d * px - cc * py) / det, ly = (-b * px + a * py) / det; return [((lx + dw / 2) / dw) * sw, ((ly + dh / 2) / dh) * sh]; };
  const seekTo = (tt) => new Promise((res) => { const mt = (c.in || 0) + (tt - c.start) * (c.speed || 1); if (Math.abs(el.currentTime - mt) < 1e-3) return res(); el.onseeked = () => res(); el.currentTime = mt; });
  const gray = () => { g.drawImage(el, 0, 0, AW, AH); const d = g.getImageData(0, 0, AW, AH).data; const o = new Float32Array(AW * AH); for (let i = 0; i < o.length; i++) o[i] = d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114; return o; };
  const R = 10, SR = 28; // demi-taille du motif, rayon de recherche (pixels réduits)
  const patch = (img, cx, cy) => { const o = new Float32Array((2 * R + 1) ** 2); let k = 0; for (let j = -R; j <= R; j++) for (let i = -R; i <= R; i++) { const xx = Math.min(AW - 1, Math.max(0, Math.round(cx) + i)), yy = Math.min(AH - 1, Math.max(0, Math.round(cy) + j)); o[k++] = img[yy * AW + xx]; } return o; };
  const ssd = (img, tpl, cx, cy, best) => { let s2 = 0, k = 0; for (let j = -R; j <= R; j++) { const yy = Math.min(AH - 1, Math.max(0, cy + j)) * AW; for (let i = -R; i <= R; i++) { const d = img[yy + Math.min(AW - 1, Math.max(0, cx + i))] - tpl[k++]; s2 += d * d; } if (s2 > best) return s2; } return s2; };
  const rate = Math.min(Math.min(30, p.fps || 30), 480 / Math.max(0.1, t1 - t0));
  const n = Math.max(1, Math.floor((t1 - t0) * rate));
  await seekTo(t0);
  let [vx, vy] = fromComp(t0, x * W, y * H);
  let cx = vx * s, cy = vy * s;
  let img = gray();
  const ref = patch(img, cx, cy);
  let tpl = ref;
  const points = [{ t: t0, x: x * W, y: y * H }];
  for (let i = 1; i <= n; i++) {
    if (shouldStop && shouldStop()) throw Object.assign(new Error('cancelled'), { cancelled: true });
    const tt = t0 + i / rate;
    await seekTo(tt);
    img = gray();
    let best = Infinity, bx = cx, by = cy;
    const scan = (x0, y0, rad, step) => { for (let dy = -rad; dy <= rad; dy += step) for (let dx = -rad; dx <= rad; dx += step) { const sx = Math.round(x0 + dx), sy = Math.round(y0 + dy); const v = ssd(img, tpl, sx, sy, best) + ((sx - cx) ** 2 + (sy - cy) ** 2) * 0.5; if (v < best) { best = v; bx = sx; by = sy; } } };
    scan(cx, cy, SR, 3);
    scan(bx, by, 3, 1);
    cx = bx; cy = by;
    // Motif mis à jour peu à peu (suit les changements d'éclairage sans dériver trop).
    const cur = patch(img, cx, cy);
    tpl = tpl.map((v, k) => v * 0.6 + cur[k] * 0.25 + ref[k] * 0.15);
    const [X, Y] = toComp(tt, cx / s, cy / s);
    points.push({ t: tt, x: X, y: Y });
    if (onProgress && i % 5 === 0) onProgress(i / n);
  }
  el.removeAttribute('src');
  // Opérations : un nul qui suit, un calque qui suit, ou la vidéo stabilisée.
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const p0 = points[0];
  const ops = [];
  if (mode === 'stabilize') {
    const k = 1.1;
    const kx = points.map((q) => ({ t: r4(q.t - c.start), v: r4((c.x ?? 0.5) - ((q.x - p0.x) / W) * k), e: 'linear' }));
    const ky = points.map((q) => ({ t: r4(q.t - c.start), v: r4((c.y ?? 0.5) - ((q.y - p0.y) / H) * k), e: 'linear' }));
    ops.push({ op: 'update', id: c.id, set: { keys: { ...(c.keys || {}), x: kx, y: ky }, scale: r4((c.scale ?? 1) * k) } });
  } else {
    const tg = mode === 'follow' && p.clips.find((z) => z.id === target);
    if (mode === 'follow' && !tg) throw new Error('Target layer not found');
    const base = tg ? tg.start : c.start;
    const ox = tg ? (tg.x ?? 0.5) - p0.x / W : 0, oy = tg ? (tg.y ?? 0.5) - p0.y / H : 0;
    const kx = points.map((q) => ({ t: r4(q.t - base), v: r4(q.x / W + ox), e: 'linear' }));
    const ky = points.map((q) => ({ t: r4(q.t - base), v: r4(q.y / H + oy), e: 'linear' }));
    if (tg) ops.push({ op: 'update', id: tg.id, set: { keys: { ...(tg.keys || {}), x: kx, y: ky } } });
    else ops.push({ op: 'add', clip: { kind: 'null', name: 'Track', track: (p.tracks.find((z) => z.kind === 'video') || {}).id, start: c.start, duration: c.duration, keys: { x: kx, y: ky } } });
  }
  return { points: points.map((q) => ({ t: r4(q.t), x: r4(q.x / W), y: r4(q.y / H) })), ops };
}

// ---------- Son : enveloppe (niveau) pour la forme d'onde et l'expression audio() ----------
async function moAudioEnv(m) {
  const r = await fetch(m.url);
  const len = Number(r.headers.get('content-length') || 0);
  if (len > 400 * 1048576) return null;
  const buf = await r.arrayBuffer();
  const ac = new OfflineAudioContext(1, 44100, 44100);
  const audio = await ac.decodeAudioData(buf);
  const rate = 20;
  const step = Math.floor(audio.sampleRate / rate);
  const n = Math.min(Math.ceil(audio.length / step), rate * 3600);
  const chans = [...Array(audio.numberOfChannels).keys()].map((i) => audio.getChannelData(i));
  const out = new Array(n);
  let peak = 1e-6;
  for (let i = 0; i < n; i++) {
    let s = 0;
    const a = i * step, b = Math.min(audio.length, a + step);
    for (const ch of chans) for (let j = a; j < b; j += 4) s += ch[j] * ch[j];
    out[i] = Math.sqrt(s / Math.max(1, ((b - a) / 4) * chans.length));
    peak = Math.max(peak, out[i]);
  }
  return out.map((v) => Math.round((v / peak) * 100));
}
// Médias son / vidéo sans enveloppe : calculée ici puis enregistrée dans le projet.
function moAudioScan() {
  if (!VD) return;
  for (const m of VD.p.media) {
    if (m.kind === 'image' || m.env || (VD.envScan = VD.envScan || new Set()).has(m.id)) continue;
    VD.envScan.add(m.id);
    moAudioEnv(m).then((env) => { if (env && VD) vdOps([{ op: 'media', media: m.id, env }]); }).catch(() => {});
  }
}
// Forme d'onde dessinée dans les clips son et vidéo de la timeline, et repères d'images clés.
function moTimelineDecor() {
  if (!VD) return;
  for (const el of $$('.vd-clip')) {
    const c = VD.p.clips.find((x) => x.id === el.dataset.clip);
    if (!c) continue;
    const m = c.media && VD.p.media.find((x) => x.id === c.media);
    if (m && m.env && (c.kind === 'audio' || c.kind === 'video')) {
      const w = Math.max(4, Math.round(c.duration * VD.zoom)), h = 34;
      const cv = document.createElement('canvas');
      cv.className = 'mo-wave';
      cv.width = Math.min(4000, w); cv.height = h;
      const g = cv.getContext('2d');
      g.fillStyle = c.kind === 'audio' ? 'rgba(255,255,255,.55)' : 'rgba(255,255,255,.3)';
      for (let x = 0; x < cv.width; x++) {
        const tt = (c.in || 0) + (x / cv.width) * c.duration * (c.speed || 1);
        const v = (m.env[Math.floor(tt * 20)] || 0) / 100 * (c.volume ?? 1);
        const bh = Math.max(1, v * h * 0.9);
        g.fillRect(x, (h - bh) / 2, 1, bh);
      }
      el.prepend(cv);
    }
    const times = [...new Set(Object.values(c.keys || {}).flat().map((k) => k.t))].filter((tt) => tt >= 0 && tt <= c.duration);
    if (times.length && c.id === VD.sel) for (const tt of times.slice(0, 300)) { const d = document.createElement('b'); d.className = 'mo-kmark'; d.style.left = `${tt * VD.zoom}px`; el.appendChild(d); }
  }
}

// ---------- Export : préréglages par plateforme ----------
const MO_EXPORT = {
  'youtube-1080': { w: 1920, h: 1080, fps: 30, mbps: 16 }, 'youtube-4k': { w: 3840, h: 2160, fps: 30, mbps: 45 }, 'youtube-1080-60': { w: 1920, h: 1080, fps: 60, mbps: 24 },
  tiktok: { w: 1080, h: 1920, fps: 30, mbps: 14 }, reels: { w: 1080, h: 1920, fps: 30, mbps: 12 }, shorts: { w: 1080, h: 1920, fps: 60, mbps: 16 },
  'instagram-square': { w: 1080, h: 1080, fps: 30, mbps: 10 }, 'instagram-portrait': { w: 1080, h: 1350, fps: 30, mbps: 10 }, x: { w: 1280, h: 720, fps: 30, mbps: 8 },
  discord: { w: 1280, h: 720, fps: 30, mbps: 4 }, custom: null,
};
// p : projet à exporter (celui de l'éditeur par défaut), at : instant de l'image PNG.
function moExportModal(p = VD && p, at = VD ? at : 0) {
  const dur = p ? p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0) : 0;
  if (!dur) return toast(t('vd.emptyTimeline'), true);
  const EN = vdNames('mo.exportNames', Object.keys(MO_EXPORT));
  const aspect = p.width / p.height;
  openModal(`<h2>${icon('film')} ${t('vd.export')} · ${esc(p.name)}</h2>
    <label>${t('mo.exportPreset')}<select class="select" id="moe-preset">${Object.keys(MO_EXPORT).map((k) => `<option value="${k}">${esc(EN[k])}${MO_EXPORT[k] ? ` · ${MO_EXPORT[k].w}×${MO_EXPORT[k].h}` : ''}</option>`).join('')}</select></label>
    <p class="vd-err" id="moe-warn" hidden></p>
    <div class="vd-grid2"><label>${t('mo.resolution')}<select class="select" id="moe-scale">${[0.5, 0.6667, 1, 1.5, 2].map((s) => `<option value="${s}" ${s === 1 ? 'selected' : ''}>${Math.round(p.width * s / 2) * 2}×${Math.round(p.height * s / 2) * 2}</option>`).join('')}</select></label>
    <label>FPS<select class="select" id="moe-fps">${[24, 25, 30, 50, 60].map((f) => `<option ${f === p.fps ? 'selected' : ''}>${f}</option>`).join('')}</select></label></div>
    <div class="vd-grid2"><label>${t('mo.bitrate')}<input class="input" type="number" id="moe-mbps" min="1" max="120" value="16"></label>
    <label>${t('mo.container')}<select class="select" id="moe-fmt"><option value="mp4">MP4 (H.264)</option><option value="webm">WebM (VP9)</option></select></label></div>
    <div class="vd-grid2"><label>${t('mo.from')}<input class="input" type="number" id="moe-from" min="0" step="0.1" value="0"></label><label>${t('mo.to')}<input class="input" type="number" id="moe-to" min="0" step="0.1" value="${moRound(dur, 0.1)}"></label></div>
    <p class="muted small">${t('mo.exportHint')}</p>
    <div class="row"><button class="btn" id="moe-png">${icon('image')} ${t('mo.stillPng')}</button><span style="flex:1"></span><button class="btn" id="moe-cancel">${t('vd.cancel')}</button><button class="btn primary" id="moe-go">${icon('film')} ${t('vd.export')}</button></div>`);
  const apply = () => {
    const pr = MO_EXPORT[$('#moe-preset').value];
    const warn = $('#moe-warn');
    if (!pr) { warn.hidden = true; return; }
    $('#moe-fps').value = pr.fps;
    $('#moe-mbps').value = pr.mbps;
    const s = pr.w / p.width;
    let opt = [...$('#moe-scale').options].find((o) => Math.abs(Number(o.value) - s) < 0.01);
    if (!opt) { opt = new Option(`${pr.w}×${Math.round(p.height * s)}`, s); $('#moe-scale').add(opt); }
    $('#moe-scale').value = opt.value;
    const bad = Math.abs(pr.w / pr.h - aspect) > 0.01;
    warn.hidden = !bad;
    warn.textContent = bad ? t('mo.aspectWarn', { a: `${pr.w}×${pr.h}` }) : '';
  };
  // Préréglage le plus proche du format du projet.
  const best = Object.keys(MO_EXPORT).find((k) => MO_EXPORT[k] && Math.abs(MO_EXPORT[k].w / MO_EXPORT[k].h - aspect) < 0.01 && MO_EXPORT[k].w === p.width) || 'custom';
  $('#moe-preset').value = best;
  apply();
  $('#moe-preset').onchange = apply;
  $('#moe-cancel').onclick = closeModal;
  $('#moe-png').onclick = async () => {
    const s = Number($('#moe-scale').value) || 1;
    const eng = new VideoEngine(document.createElement('canvas'), p, { scale: s });
    try {
      await eng.whenReady();
      const url = await eng.still(at, 99999, 'image/png');
      const a = document.createElement('a');
      a.href = url; a.download = `${p.name.replace(/[^\w-]+/g, '_')}-${moRound(at, 0.01)}s.png`;
      a.click();
    } finally { eng.destroy(); }
  };
  $('#moe-go').onclick = () => {
    const opts = { scale: Number($('#moe-scale').value) || 1, fps: Number($('#moe-fps').value), bitrate: Number($('#moe-mbps').value), from: Number($('#moe-from').value) || 0, to: Number($('#moe-to').value) || undefined };
    const fmt = $('#moe-fmt').value;
    closeModal();
    vdExport(fmt, opts, p.id);
  };
}
