import { store } from './store.js';
import { bus } from './bus.js';
import * as actions from './actions.js';
import { pluginRegistry } from './plugins.js';
import { icon } from './icons.js';
import { toast } from './ui.js';
import { openTextDialog } from './dialogs.js';
import { renderMain, drawOverlay, setOverlayDrawer, getStage, getOverlayCanvas, zoomAt, zoomByStep, setZoomDirect, panBy, invalidateLayerFx } from './render.js';
import { clamp, hexToRgb, rgbToHex, hexToRgbaString, createCanvas, cloneCanvas, maskToCanvas, canvasAlphaToMask, combineMasks, floodFillMask, isMaskEmpty, escapeHtml } from './core.js';

const TAU = Math.PI * 2;

const state = {
  activeTool: 'move',
  fg: '#8B5CF6',
  bg: '#f3ead8',
  recent: [],
  options: {
    marquee: { shape: 'rect', mode: 'new' },
    lasso: { mode: 'new' },
    wand: { tolerance: 32, contiguous: true, mode: 'new' },
    brush: { size: 28, hardness: 85, opacity: 95 },
    pencil: { size: 2 },
    eraser: { size: 36, hardness: 55, opacity: 100 },
    bucket: { tolerance: 32, contiguous: true },
    gradient: { type: 'linear', style: 'fg-bg' },
    text: { font: 'Georgia', size: 84, bold: true, italic: false, lineHeight: 1.12, align: 'left' },
    rect: { fill: true, strokeWidth: 0, radius: 14 },
    ellipse: { fill: true, strokeWidth: 0 },
    line: { width: 6 }
  },
  pluginOptions: {},
  drag: null,
  hover: null,
  spaceHeld: false,
  cropRect: null
};

const BUILTIN_TOOLS = [
  {
    id: 'move', name: 'Déplacer', shortcut: 'V', icon: 'move', cursor: 'move', group: 1,
    hint: 'Glissez le calque actif. Avec une sélection, seuls les pixels sélectionnés se déplacent.',
    options: []
  },
  {
    id: 'marquee', name: 'Sélection', shortcut: 'M', icon: 'marquee', cursor: 'crosshair', group: 2,
    options: [
      { type: 'seg', key: 'shape', label: 'Forme', default: 'rect', choices: [{ value: 'rect', label: 'Rectangle' }, { value: 'ellipse', label: 'Ellipse' }] },
      { type: 'seg', key: 'mode', label: 'Mode', default: 'new', choices: [{ value: 'new', label: 'Nouvelle' }, { value: 'add', label: 'Ajouter' }, { value: 'subtract', label: 'Soustraire' }] }
    ]
  },
  {
    id: 'lasso', name: 'Lasso', shortcut: 'L', icon: 'lasso', cursor: 'crosshair', group: 2,
    options: [
      { type: 'seg', key: 'mode', label: 'Mode', default: 'new', choices: [{ value: 'new', label: 'Nouvelle' }, { value: 'add', label: 'Ajouter' }, { value: 'subtract', label: 'Soustraire' }] }
    ]
  },
  {
    id: 'wand', name: 'Baguette magique', shortcut: 'W', icon: 'wand', cursor: 'crosshair', group: 2,
    options: [
      { type: 'range', key: 'tolerance', label: 'Tolérance', min: 0, max: 120, step: 1, default: 32 },
      { type: 'checkbox', key: 'contiguous', label: 'Contigu', default: true },
      { type: 'seg', key: 'mode', label: 'Mode', default: 'new', choices: [{ value: 'new', label: 'Nouvelle' }, { value: 'add', label: 'Ajouter' }, { value: 'subtract', label: 'Soustraire' }] }
    ]
  },
  {
    id: 'crop', name: 'Recadrer', shortcut: 'C', icon: 'crop', cursor: 'crosshair', group: 3,
    options: [
      { type: 'hint', text: 'Tracez une zone sur le canevas, puis validez.' },
      { type: 'button', id: 'crop-apply', label: 'Appliquer', kind: 'primary' },
      { type: 'button', id: 'crop-cancel', label: 'Annuler', kind: 'ghost' }
    ]
  },
  {
    id: 'eyedropper', name: 'Pipette', shortcut: 'I', icon: 'eyedropper', cursor: 'crosshair', group: 3,
    options: [
      { type: 'hint', text: 'Cliquez pour prélever une couleur (Alt + clic : couleur d’arrière-plan).' }
    ]
  },
  {
    id: 'brush', name: 'Pinceau', shortcut: 'B', icon: 'brush', cursor: 'none', group: 4,
    options: [
      { type: 'range', key: 'size', label: 'Taille', min: 1, max: 300, step: 1, default: 28, unit: 'px' },
      { type: 'range', key: 'hardness', label: 'Dureté', min: 0, max: 100, step: 1, default: 85, unit: '%' },
      { type: 'range', key: 'opacity', label: 'Opacité', min: 1, max: 100, step: 1, default: 95, unit: '%' }
    ]
  },
  {
    id: 'pencil', name: 'Crayon', shortcut: 'N', icon: 'pencil', cursor: 'none', group: 4,
    options: [
      { type: 'range', key: 'size', label: 'Taille', min: 1, max: 40, step: 1, default: 2, unit: 'px' }
    ]
  },
  {
    id: 'eraser', name: 'Gomme', shortcut: 'E', icon: 'eraser', cursor: 'none', group: 4,
    options: [
      { type: 'range', key: 'size', label: 'Taille', min: 1, max: 300, step: 1, default: 36, unit: 'px' },
      { type: 'range', key: 'hardness', label: 'Dureté', min: 0, max: 100, step: 1, default: 55, unit: '%' },
      { type: 'range', key: 'opacity', label: 'Opacité', min: 1, max: 100, step: 1, default: 100, unit: '%' }
    ]
  },
  {
    id: 'bucket', name: 'Pot de peinture', shortcut: 'K', icon: 'bucket', cursor: 'crosshair', group: 4,
    options: [
      { type: 'range', key: 'tolerance', label: 'Tolérance', min: 0, max: 120, step: 1, default: 32 },
      { type: 'checkbox', key: 'contiguous', label: 'Contigu', default: true }
    ]
  },
  {
    id: 'gradient', name: 'Dégradé', shortcut: 'G', icon: 'gradient', cursor: 'crosshair', group: 4,
    options: [
      { type: 'select', key: 'type', label: 'Type', default: 'linear', choices: [{ value: 'linear', label: 'Linéaire' }, { value: 'radial', label: 'Radial' }] },
      { type: 'select', key: 'style', label: 'Couleurs', default: 'fg-bg', choices: [{ value: 'fg-bg', label: 'Avant-plan → arrière-plan' }, { value: 'fg-transparent', label: 'Avant-plan → transparent' }] }
    ]
  },
  {
    id: 'text', name: 'Texte', shortcut: 'T', icon: 'text', cursor: 'text', group: 5,
    options: [
      { type: 'select', key: 'font', label: 'Police', default: 'Georgia', choices: [{ value: 'Georgia', label: 'Georgia' }, { value: 'Segoe UI', label: 'Segoe UI' }, { value: 'Impact', label: 'Impact' }, { value: 'Trebuchet MS', label: 'Trebuchet MS' }, { value: 'Courier New', label: 'Courier New' }, { value: 'Arial', label: 'Arial' }, { value: 'Verdana', label: 'Verdana' }, { value: 'Palatino', label: 'Palatino' }] },
      { type: 'range', key: 'size', label: 'Taille', min: 10, max: 240, step: 1, default: 84, unit: 'px' },
      { type: 'toggle', key: 'bold', label: 'Gras', text: 'G', default: true },
      { type: 'toggle', key: 'italic', label: 'Italique', text: 'I', default: false },
      { type: 'hint', text: 'Cliquez sur le canevas pour écrire.' }
    ]
  },
  {
    id: 'rect', name: 'Rectangle', shortcut: 'U', icon: 'rect', cursor: 'crosshair', group: 5,
    options: [
      { type: 'checkbox', key: 'fill', label: 'Remplir', default: true },
      { type: 'range', key: 'strokeWidth', label: 'Contour', min: 0, max: 40, step: 1, default: 0, unit: 'px' },
      { type: 'range', key: 'radius', label: 'Arrondi', min: 0, max: 120, step: 1, default: 14, unit: 'px' }
    ]
  },
  {
    id: 'ellipse', name: 'Ellipse', shortcut: 'O', icon: 'ellipse', cursor: 'crosshair', group: 5,
    options: [
      { type: 'checkbox', key: 'fill', label: 'Remplir', default: true },
      { type: 'range', key: 'strokeWidth', label: 'Contour', min: 0, max: 40, step: 1, default: 0, unit: 'px' }
    ]
  },
  {
    id: 'line', name: 'Trait', shortcut: 'P', icon: 'line', cursor: 'crosshair', group: 5,
    options: [
      { type: 'range', key: 'width', label: 'Épaisseur', min: 1, max: 60, step: 1, default: 6, unit: 'px' }
    ]
  },
  {
    id: 'hand', name: 'Main', shortcut: 'H', icon: 'hand', cursor: 'grab', group: 6,
    options: [{ type: 'hint', text: 'Glissez pour déplacer la vue. Astuce : maintenez Espace avec n’importe quel outil.' }]
  },
  {
    id: 'zoom', name: 'Zoom', shortcut: 'Z', icon: 'zoom', cursor: 'zoom-in', group: 6,
    options: [{ type: 'hint', text: 'Cliquez pour zoomer, Alt + clic pour dézoomer. Molette + Ctrl pour un zoom libre.' }]
  }
];

let toolbarEl = null;
let optionsEl = null;
let stageEl = null;
let overlayEl = null;

function allTools() {
  return [...BUILTIN_TOOLS, ...pluginRegistry.tools];
}

export function getActiveToolId() {
  return state.activeTool;
}

export function getActiveTool() {
  return allTools().find((t) => t.id === state.activeTool) || BUILTIN_TOOLS[0];
}

export function getForeground() { return state.fg; }
export function getBackground() { return state.bg; }
export function getRecentColors() { return [...state.recent]; }

export function getToolOptions(toolId = state.activeTool) {
  const tool = allTools().find((t) => t.id === toolId);
  if (tool?.extId) {
    if (!state.pluginOptions[toolId]) state.pluginOptions[toolId] = {};
    const bag = state.pluginOptions[toolId];
    for (const opt of tool.options || []) {
      if (opt.key && bag[opt.key] === undefined) bag[opt.key] = opt.default ?? (opt.type === 'checkbox' ? false : opt.type === 'range' ? opt.min ?? 0 : opt.type === 'select' ? opt.choices?.[0]?.value : false);
    }
    return bag;
  }
  if (!state.options[toolId]) state.options[toolId] = {};
  return state.options[toolId];
}

export function setColor(slot, color) {
  const value = String(color).toLowerCase();
  if (slot === 'bg') state.bg = value;
  else {
    state.fg = value;
    state.recent = [value, ...state.recent.filter((c) => c !== value)].slice(0, 10);
  }
  updateColorWells();
  bus.emit('tool:change', { type: 'color', slot, color: value });
  drawOverlay();
}

export function swapColors() {
  const fg = state.fg;
  state.fg = state.bg;
  state.bg = fg;
  state.recent = [state.fg, ...state.recent.filter((c) => c !== state.fg)].slice(0, 10);
  updateColorWells();
  bus.emit('tool:change', { type: 'color', slot: 'swap' });
  drawOverlay();
}

function updateColorWells() {
  if (!toolbarEl) return;
  const fgInput = toolbarEl.querySelector('[data-color-input="fg"]');
  const bgInput = toolbarEl.querySelector('[data-color-input="bg"]');
  const fgChip = toolbarEl.querySelector('[data-chip="fg"]');
  const bgChip = toolbarEl.querySelector('[data-chip="bg"]');
  if (fgInput) fgInput.value = state.fg;
  if (bgInput) bgInput.value = state.bg;
  if (fgChip) fgChip.style.background = state.fg;
  if (bgChip) bgChip.style.background = state.bg;
}

export function adjustActiveBrushSize(delta) {
  const tool = getActiveTool();
  if (!['brush', 'eraser', 'pencil'].includes(tool.id)) return false;
  const bag = getToolOptions(tool.id);
  const schema = (tool.options || []).find((o) => o.key === 'size');
  if (!schema) return false;
  const current = Number(bag.size) || 1;
  const step = Math.max(1, Math.round(current * 0.15));
  const next = clamp(current + step * Math.sign(delta), schema.min, schema.max);
  bag.size = next;
  const range = optionsEl?.querySelector('.opt-range[data-opt="size"]');
  const num = optionsEl?.querySelector('.opt-num[data-opt="size"]');
  if (range) range.value = String(next);
  if (num) num.value = String(Math.round(next));
  drawOverlay();
  bus.emit('tool:change', { type: 'option', toolId: tool.id, key: 'size', value: next });
  return true;
}

export function refreshTools() {
  const exist = allTools().some((t) => t.id === state.activeTool);
  if (!exist) state.activeTool = 'move';
  for (const tool of pluginRegistry.tools) getToolOptions(tool.id);
  renderToolbar();
  renderOptionsBar();
  updateCursor();
  drawOverlay();
}

export function initTools() {
  toolbarEl = document.getElementById('tool-rail');
  optionsEl = document.getElementById('options-bar');
  stageEl = getStage();
  overlayEl = getOverlayCanvas();
  for (const tool of BUILTIN_TOOLS) getToolOptions(tool.id);
  renderToolbar();
  renderOptionsBar();
  setOverlayDrawer(drawToolOverlay);
  bindEvents();
  const initial = new URLSearchParams(location.search).get('tool');
  if (initial && allTools().some((t) => t.id === initial)) setActiveTool(initial);
}

function toolIconMarkup(tool, size = 19) {
  const raw = tool.icon || '';
  if (raw.trim().startsWith('<svg')) return raw;
  return icon(raw || 'info', size);
}

function renderToolbar() {
  if (!toolbarEl) return;
  const tools = allTools();
  let html = '<div class="tool-list">';
  let prevGroup = null;
  for (const tool of tools) {
    const group = tool.group ?? (tool.extId ? 7 : 1);
    if (prevGroup !== null && group !== prevGroup) html += '<div class="tool-sep" role="separator"></div>';
    prevGroup = group;
    const shortcut = tool.shortcut ? ` (${tool.shortcut})` : '';
    html += `<button type="button" class="tool-btn${tool.id === state.activeTool ? ' active' : ''}" data-tool="${escapeHtml(tool.id)}" title="${escapeHtml(tool.name + shortcut)}" aria-label="${escapeHtml(tool.name)}" aria-pressed="${tool.id === state.activeTool}">${toolIconMarkup(tool)}</button>`;
  }
  html += '</div>';
  html += `
    <div class="toolbar-colors" aria-label="Couleurs">
      <div class="well well-bg" title="Couleur d’arrière-plan">
        <span class="well-chip" data-chip="bg" style="background:${state.bg}"></span>
        <input type="color" data-color-input="bg" value="${state.bg}" aria-label="Couleur d’arrière-plan">
      </div>
      <div class="well well-fg" title="Couleur d’avant-plan">
        <span class="well-chip" data-chip="fg" style="background:${state.fg}"></span>
        <input type="color" data-color-input="fg" value="${state.fg}" aria-label="Couleur d’avant-plan">
      </div>
      <button type="button" class="swap-colors" data-swap-colors title="Inverser les couleurs (X)" aria-label="Inverser les couleurs">${icon('refresh', 12)}</button>
    </div>`;
  toolbarEl.innerHTML = html;
}

function optionControlHtml(opt, bag) {
  const value = bag[opt.key];
  const id = 'opt-' + opt.key + '-' + Math.random().toString(36).slice(2, 6);
  if (opt.type === 'range') {
    return `<label class="opt-group" for="${id}"><span class="opt-label">${escapeHtml(opt.label)}</span><input id="${id}" class="opt-range" type="range" data-opt="${escapeHtml(opt.key)}" min="${opt.min}" max="${opt.max}" step="${opt.step ?? 1}" value="${value}"><input class="opt-num" type="number" data-opt="${escapeHtml(opt.key)}" min="${opt.min}" max="${opt.max}" step="${opt.step ?? 1}" value="${value}" aria-label="${escapeHtml(opt.label)}">${opt.unit ? `<span class="opt-unit">${escapeHtml(opt.unit)}</span>` : ''}</label>`;
  }
  if (opt.type === 'select') {
    return `<label class="opt-group" for="${id}"><span class="opt-label">${escapeHtml(opt.label)}</span><select id="${id}" class="opt-select" data-opt="${escapeHtml(opt.key)}">${(opt.choices || []).map((c) => `<option value="${escapeHtml(c.value)}"${String(c.value) === String(value) ? ' selected' : ''}>${escapeHtml(c.label)}</option>`).join('')}</select></label>`;
  }
  if (opt.type === 'seg') {
    return `<div class="opt-group"><span class="opt-label">${escapeHtml(opt.label)}</span><div class="segmented" role="group" aria-label="${escapeHtml(opt.label)}">${(opt.choices || []).map((c) => `<button type="button" class="seg-btn${String(c.value) === String(value) ? ' active' : ''}" data-opt-seg="${escapeHtml(opt.key)}" data-value="${escapeHtml(c.value)}" aria-pressed="${String(c.value) === String(value)}">${escapeHtml(c.label)}</button>`).join('')}</div></div>`;
  }
  if (opt.type === 'checkbox') {
    return `<label class="opt-check"><input type="checkbox" data-opt="${escapeHtml(opt.key)}"${value ? ' checked' : ''}><span>${escapeHtml(opt.label)}</span></label>`;
  }
  if (opt.type === 'toggle') {
    return `<button type="button" class="opt-toggle${value ? ' active' : ''}" data-opt-toggle="${escapeHtml(opt.key)}" title="${escapeHtml(opt.label)}" aria-label="${escapeHtml(opt.label)}" aria-pressed="${value ? 'true' : 'false'}">${escapeHtml(opt.text || opt.label)}</button>`;
  }
  if (opt.type === 'button') {
    return `<button type="button" class="btn btn-small ${opt.kind === 'primary' ? 'btn-primary' : 'btn-ghost'}" data-opt-action="${escapeHtml(opt.id)}">${escapeHtml(opt.label)}</button>`;
  }
  if (opt.type === 'divider') return '<span class="opt-divider"></span>';
  if (opt.type === 'hint') return `<span class="opt-hint">${escapeHtml(opt.text)}</span>`;
  return '';
}

export function renderOptionsBar() {
  if (!optionsEl) return;
  const tool = getActiveTool();
  const bag = getToolOptions(tool.id);
  let html = `<div class="options-tool">${toolIconMarkup(tool, 16)}<span>${escapeHtml(tool.name)}</span>${tool.extId ? '<span class="ext-pill">Extension</span>' : ''}</div><span class="opt-divider"></span>`;
  if (tool.hint) html += `<span class="opt-hint">${escapeHtml(tool.hint)}</span>`;
  for (const opt of tool.options || []) html += optionControlHtml(opt, bag);
  optionsEl.innerHTML = html;
  syncCropButtons();
}

function syncCropButtons() {
  if (!optionsEl) return;
  const applyBtn = optionsEl.querySelector('[data-opt-action="crop-apply"]');
  const cancelBtn = optionsEl.querySelector('[data-opt-action="crop-cancel"]');
  const has = Boolean(state.cropRect);
  if (applyBtn) applyBtn.disabled = !has;
  if (cancelBtn) cancelBtn.disabled = !has;
}

function setOptionValue(key, value) {
  const tool = getActiveTool();
  const bag = getToolOptions(tool.id);
  bag[key] = value;
  bus.emit('tool:change', { type: 'option', toolId: tool.id, key, value });
  drawOverlay();
}

function updateCursor() {
  if (!overlayEl) return;
  const tool = getActiveTool();
  let cursor = tool.cursor || 'default';
  if (state.spaceHeld) cursor = 'grab';
  if (state.drag?.kind === 'pan') cursor = 'grabbing';
  overlayEl.style.cursor = cursor;
  stageEl?.classList.toggle('space-held', state.spaceHeld);
}

export function setActiveTool(id) {
  if (!allTools().some((t) => t.id === id)) return;
  if (state.activeTool === id) return;
  state.drag = null;
  if (state.activeTool === 'crop') state.cropRect = null;
  state.hover = null;
  state.activeTool = id;
  getToolOptions(id);
  toolbarEl?.querySelectorAll('.tool-btn').forEach((btn) => {
    const active = btn.dataset.tool === id;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  renderOptionsBar();
  updateCursor();
  drawOverlay();
  bus.emit('tool:change', { type: 'active', toolId: id });
}

export function activateToolByShortcut(key) {
  const k = key.toUpperCase();
  const tool = allTools().find((t) => t.shortcut && t.shortcut.toUpperCase() === k);
  if (tool) {
    setActiveTool(tool.id);
    return true;
  }
  return false;
}

export function setSpaceHeld(held) {
  if (state.spaceHeld === held) return;
  state.spaceHeld = held;
  updateCursor();
}

export function cancelInteraction() {
  const doc = store.doc;
  if (state.drag?.kind === 'tool') {
    const drag = state.drag;
    if (drag.base && drag.layerId && doc) {
      const layer = doc.layers.find((l) => l.id === drag.layerId);
      if (layer) layer.canvas = drag.base;
    }
    state.drag = null;
    state.hover = null;
    store.renderOnly();
    updateCursor();
    return true;
  }
  if (state.drag?.kind === 'pan') {
    state.drag = null;
    updateCursor();
    return true;
  }
  if (state.activeTool === 'crop' && state.cropRect) {
    state.cropRect = null;
    syncCropButtons();
    drawOverlay();
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// Événements du canevas
// ---------------------------------------------------------------------------
function eventToDoc(evt) {
  const doc = store.doc;
  if (!doc) return null;
  const rect = overlayEl.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  return {
    x: (evt.clientX - rect.left) * (doc.width / rect.width),
    y: (evt.clientY - rect.top) * (doc.height / rect.height)
  };
}

function bindEvents() {
  // Barre d'outils
  toolbarEl.addEventListener('click', (evt) => {
    const toolBtn = evt.target.closest('[data-tool]');
    if (toolBtn) { setActiveTool(toolBtn.dataset.tool); return; }
    if (evt.target.closest('[data-swap-colors]')) swapColors();
  });
  toolbarEl.addEventListener('input', (evt) => {
    const input = evt.target.closest('[data-color-input]');
    if (input) setColor(input.dataset.colorInput, input.value);
  });

  // Barre d'options
  optionsEl.addEventListener('input', (evt) => {
    const el = evt.target;
    const key = el.dataset.opt;
    if (!key) return;
    if (el.type === 'range' || el.type === 'number') {
      const tool = getActiveTool();
      const schema = (tool.options || []).find((o) => o.key === key);
      if (!schema) return;
      if (el.type === 'number' && el.value === '') return;
      const raw = Number(el.value);
      if (!Number.isFinite(raw)) return;
      const val = clamp(raw, schema.min ?? -Infinity, schema.max ?? Infinity);
      const group = el.closest('.opt-group');
      if (el.type === 'range') {
        const num = group?.querySelector('.opt-num');
        if (num) num.value = String(Math.round(val));
      } else {
        const range = group?.querySelector('.opt-range');
        if (range) range.value = String(val);
      }
      setOptionValue(key, val);
    }
  });
  optionsEl.addEventListener('change', (evt) => {
    const el = evt.target;
    const key = el.dataset.opt;
    if (!key) return;
    if (el.type === 'checkbox') setOptionValue(key, el.checked);
    else if (el.tagName === 'SELECT') setOptionValue(key, el.value);
  });
  optionsEl.addEventListener('click', (evt) => {
    const seg = evt.target.closest('[data-opt-seg]');
    if (seg) {
      const key = seg.dataset.optSeg;
      const value = seg.dataset.value;
      seg.parentElement.querySelectorAll('.seg-btn').forEach((b) => {
        const active = b === seg;
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      setOptionValue(key, value);
      return;
    }
    const toggle = evt.target.closest('[data-opt-toggle]');
    if (toggle) {
      const key = toggle.dataset.optToggle;
      const bag = getToolOptions();
      const next = !bag[key];
      toggle.classList.toggle('active', next);
      toggle.setAttribute('aria-pressed', next ? 'true' : 'false');
      setOptionValue(key, next);
      return;
    }
    const action = evt.target.closest('[data-opt-action]');
    if (action) handleOptionAction(action.dataset.optAction);
  });

  // Scène : panoramique, outils, molette, double-clic
  stageEl.addEventListener('pointerdown', onStagePointerDown);
  window.addEventListener('pointermove', onWindowPointerMove);
  window.addEventListener('pointerup', onWindowPointerUp);
  window.addEventListener('pointercancel', onWindowPointerCancel);
  overlayEl.addEventListener('pointerleave', () => {
    if (!state.drag && state.hover) { state.hover = null; drawOverlay(); }
  });
  stageEl.addEventListener('wheel', onWheel, { passive: false });
  overlayEl.addEventListener('dblclick', onOverlayDoubleClick);
  window.addEventListener('blur', () => { if (state.spaceHeld) setSpaceHeld(false); });
  bus.on('tool:set-color', ({ slot, color }) => setColor(slot, color));
}

function onStagePointerDown(evt) {
  const doc = store.doc;
  if (!doc) return;
  const panMode = evt.button === 1 || state.spaceHeld || (state.activeTool === 'hand' && evt.button === 0);
  if (panMode) {
    evt.preventDefault();
    state.drag = { kind: 'pan', lastX: evt.clientX, lastY: evt.clientY, pointerId: evt.pointerId };
    updateCursor();
    return;
  }
  if (evt.button !== 0 || evt.target !== overlayEl) return;
  evt.preventDefault();
  const pt = eventToDoc(evt);
  if (!pt) return;
  const tool = getActiveTool();
  state.hover = pt;
  const drag = { kind: 'tool', toolId: tool.id, pointerId: evt.pointerId };
  state.drag = drag;
  try {
    if (tool.extId) {
      pluginToolDown(tool, pt, evt, drag);
    } else {
      builtinDown(tool.id, pt, evt, drag);
    }
  } catch (err) {
    console.error('[The Forge] erreur de l’outil', tool.id, err);
    toast(`Outil « ${tool.name} » : ${err.message}`, 'error');
    cancelInteraction();
  }
  if (state.drag === drag && drag.kind === 'tool' && drag.needsDrag === false) state.drag = null;
  updateCursor();
}

function onWindowPointerMove(evt) {
  const doc = store.doc;
  if (!doc) return;
  const drag = state.drag;
  if (!drag) {
    if (evt.target === overlayEl && ['brush', 'pencil', 'eraser'].includes(state.activeTool)) {
      const pt = eventToDoc(evt);
      if (pt) { state.hover = pt; drawOverlay(); }
    }
    return;
  }
  if (drag.kind === 'pan') {
    actionsPan(doc, evt.clientX - drag.lastX, evt.clientY - drag.lastY);
    drag.lastX = evt.clientX;
    drag.lastY = evt.clientY;
    return;
  }
  if (drag.kind !== 'tool') return;
  const pt = eventToDoc(evt);
  if (!pt) return;
  state.hover = pt;
  if (drag.plugin && drag.env) drag.env.lastPt = pt;
  const tool = allTools().find((t) => t.id === drag.toolId || (drag.plugin && t.id === drag.tool?.id));
  if (!tool) return;
  try {
    if (drag.toolId === '__plugin__' || drag.plugin) {
      drag.tool.onMove?.(pt, drag.env, evt);
      if (drag.changed) { invalidateLayerFx(drag.layer?.canvas); store.renderOnly(); }
    } else {
      builtinMove(drag, pt, evt);
    }
  } catch (err) {
    console.error('[The Forge] erreur pendant le glissement', err);
    toast(`Outil « ${tool.name} » : ${err.message}`, 'error');
    cancelInteraction();
  }
}

function actionsPan(doc, dx, dy) {
  doc.view.panX += dx;
  doc.view.panY += dy;
  doc.view.fitted = false;
  panBy(doc, 0, 0);
}

function onWindowPointerUp(evt) {
  const drag = state.drag;
  if (!drag) return;
  const doc = store.doc;
  if (drag.kind === 'pan') {
    state.drag = null;
    updateCursor();
    return;
  }
  if (drag.kind !== 'tool' || !doc) return;
  state.drag = null;
  try {
    if (drag.plugin) {
      const changedReturn = drag.tool.onUp?.(drag.env.lastPt || drag.lastPt || { x: 0, y: 0 }, drag.env, evt) === true;
      if (changedReturn) drag.changed = true;
      invalidateLayerFx(drag.layer?.canvas);
      if (drag.changed && !drag.canceled) {
        doc.commit(drag.tool.commitLabel || drag.tool.name);
        store.refresh('plugin-tool');
      } else {
        store.renderOnly();
      }
    } else {
      builtinUp(drag, doc, evt);
    }
  } catch (err) {
    console.error('[The Forge] erreur de fin d’outil', err);
    toast(`Erreur de l’outil : ${err.message}`, 'error');
    cancelInteraction();
  }
  updateCursor();
}

function onWindowPointerCancel() {
  if (state.drag?.kind === 'tool') cancelInteraction();
  else if (state.drag?.kind === 'pan') { state.drag = null; updateCursor(); }
}

function onWheel(evt) {
  const doc = store.doc;
  if (!doc) return;
  evt.preventDefault();
  if (evt.ctrlKey || evt.metaKey) {
    const factor = Math.exp(-evt.deltaY * 0.0014);
    zoomAt(doc, doc.view.zoom * factor, evt.clientX, evt.clientY);
  } else {
    let dx = evt.deltaX;
    let dy = evt.deltaY;
    if (evt.deltaMode === 1) { dx *= 16; dy *= 16; }
    if (evt.shiftKey) { dx = dy; dy = 0; }
    doc.view.panX -= dx;
    doc.view.panY -= dy;
    doc.view.fitted = false;
    panBy(doc, 0, 0);
  }
}

function onOverlayDoubleClick(evt) {
  const doc = store.doc;
  if (!doc) return;
  if (state.activeTool === 'crop' && state.cropRect) {
    applyCrop();
  } else if (state.activeTool === 'zoom') {
    setZoomDirect(doc, 1);
  }
}

// ---------------------------------------------------------------------------
// Boîte à outils : implémentations intégrées
// ---------------------------------------------------------------------------
function nearestPixel(pt) {
  const doc = store.doc;
  return {
    x: clamp(Math.floor(pt.x), 0, doc.width - 1),
    y: clamp(Math.floor(pt.y), 0, doc.height - 1)
  };
}

function builtinDown(toolId, pt, evt, drag) {
  const doc = store.doc;
  if (!doc) return;
  drag.needsDrag = true;

  if (toolId === 'move') {
    const layer = actions.ensureEditableLayer(doc);
    if (!layer) { drag.needsDrag = false; return; }
    drag.start = pt;
    drag.layerId = layer.id;
    drag.base = layer.canvas;
    drag.mask = doc.selection ? new Uint8Array(doc.selection) : null;
    drag.lastDx = 0; drag.lastDy = 0; drag.moved = false;
    return;
  }

  if (toolId === 'marquee') {
    const o = getToolOptions('marquee');
    drag.shape = o.shape; drag.mode = o.mode;
    drag.start = pt; drag.current = pt; drag.moved = false;
    return;
  }

  if (toolId === 'lasso') {
    const o = getToolOptions('lasso');
    drag.mode = o.mode;
    drag.points = [pt]; drag.current = pt; drag.moved = false;
    return;
  }

  if (toolId === 'wand') {
    drag.needsDrag = false;
    const o = getToolOptions('wand');
    const layer = doc.activeLayer;
    if (!layer) return;
    const p = nearestPixel(pt);
    const img = layer.canvas.getContext('2d').getImageData(0, 0, doc.width, doc.height);
    const mask = floodFillMask(img.data, doc.width, doc.height, p.x, p.y, o.tolerance, o.contiguous);
    actions.applySelectionMask(doc, mask, o.mode, 'Sélection magique');
    return;
  }

  if (toolId === 'crop') {
    drag.start = pt; drag.current = pt; drag.moved = false;
    state.cropRect = null;
    syncCropButtons();
    drawOverlay();
    return;
  }

  if (toolId === 'eyedropper') {
    drag.needsDrag = false;
    const p = nearestPixel(pt);
    const main = document.getElementById('main-canvas');
    const data = main.getContext('2d').getImageData(p.x, p.y, 1, 1).data;
    if (data[3] === 0) { toast('Pixel transparent : aucune couleur à prélever.', 'info'); return; }
    const hex = rgbToHex(data[0], data[1], data[2]);
    setColor(evt.altKey ? 'bg' : 'fg', hex);
    return;
  }

  if (toolId === 'brush' || toolId === 'pencil' || toolId === 'eraser') {
    const layer = actions.ensureEditableLayer(doc);
    if (!layer) { drag.needsDrag = false; return; }
    const o = getToolOptions(toolId);
    const isEraser = toolId === 'eraser';
    drag.layerId = layer.id;
    drag.base = layer.canvas;
    drag.mask = doc.selection ? new Uint8Array(doc.selection) : null;
    drag.stroke = createCanvas(doc.width, doc.height);
    drag.sctx = drag.stroke.getContext('2d');
    drag.size = o.size;
    drag.hardness = toolId === 'pencil' ? 1 : clamp((o.hardness ?? 100) / 100, 0, 1);
    drag.opacity = toolId === 'pencil' ? 1 : clamp((o.opacity ?? 100) / 100, 0.01, 1);
    drag.erase = isEraser;
    drag.color = state.fg;
    drag.last = pt;
    drag.changed = true;
    stampAt(drag, pt);
    applyStrokePreview(doc, drag);
    store.renderOnly();
    return;
  }

  if (toolId === 'bucket') {
    drag.needsDrag = false;
    const layer = actions.ensureEditableLayer(doc);
    if (!layer) return;
    const o = getToolOptions('bucket');
    const p = nearestPixel(pt);
    const base = layer.canvas;
    const data = base.getContext('2d').getImageData(0, 0, doc.width, doc.height).data;
    let mask = floodFillMask(data, doc.width, doc.height, p.x, p.y, o.tolerance, o.contiguous);
    if (doc.selection) mask = combineMasks(doc.selection, mask, 'intersect');
    if (isMaskEmpty(mask)) return;
    const fill = createCanvas(doc.width, doc.height);
    const fctx = fill.getContext('2d');
    fctx.fillStyle = state.fg;
    fctx.fillRect(0, 0, doc.width, doc.height);
    layer.canvas = actions.overlayWithMask(base, fill, mask, { opacity: 1 });
    doc.commit('Remplissage');
    store.refresh('fill');
    return;
  }

  if (toolId === 'gradient') {
    const layer = actions.ensureEditableLayer(doc);
    if (!layer) { drag.needsDrag = false; return; }
    const o = getToolOptions('gradient');
    drag.layerId = layer.id;
    drag.base = layer.canvas;
    drag.mask = doc.selection ? new Uint8Array(doc.selection) : null;
    drag.start = pt; drag.current = pt;
    drag.type = o.type; drag.style = o.style;
    drag.moved = false;
    return;
  }

  if (toolId === 'text') {
    drag.needsDrag = false;
    const o = getToolOptions('text');
    openTextDialog({ doc, x: pt.x, y: pt.y, options: { ...o, color: state.fg } });
    return;
  }

  if (toolId === 'rect' || toolId === 'ellipse' || toolId === 'line') {
    const layer = actions.ensureEditableLayer(doc);
    if (!layer) { drag.needsDrag = false; return; }
    const o = getToolOptions(toolId);
    drag.layerId = layer.id;
    drag.base = layer.canvas;
    drag.mask = doc.selection ? new Uint8Array(doc.selection) : null;
    drag.start = pt; drag.current = pt; drag.moved = false;
    drag.opts = { ...o };
    return;
  }

  if (toolId === 'zoom') {
    drag.needsDrag = false;
    if (evt.altKey) zoomByStep(doc, -1, evt.clientX, evt.clientY);
    else zoomByStep(doc, 1, evt.clientX, evt.clientY);
    return;
  }
}

function builtinMove(drag, pt, evt) {
  const doc = store.doc;
  if (!doc) return;
  const toolId = drag.toolId;

  if (toolId === 'move') {
    const dx = Math.round(pt.x - drag.start.x);
    const dy = Math.round(pt.y - drag.start.y);
    if (dx === drag.lastDx && dy === drag.lastDy) return;
    drag.lastDx = dx; drag.lastDy = dy;
    drag.moved = dx !== 0 || dy !== 0;
    const layer = doc.layers.find((l) => l.id === drag.layerId);
    if (!layer) return;
    layer.canvas = translatedLayerCanvas(doc, drag.base, dx, dy, drag.mask);
    store.renderOnly();
    return;
  }

  if (toolId === 'marquee') {
    drag.current = pt;
    drag.moved = Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > 1;
    drawOverlay();
    return;
  }

  if (toolId === 'lasso') {
    const last = drag.points[drag.points.length - 1];
    if (Math.hypot(pt.x - last.x, pt.y - last.y) * doc.view.zoom >= 1.5) drag.points.push(pt);
    drag.current = pt;
    drag.moved = drag.points.length > 2;
    drawOverlay();
    return;
  }

  if (toolId === 'crop') {
    drag.current = pt;
    drag.moved = Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > 1;
    drawOverlay();
    return;
  }

  if (toolId === 'brush' || toolId === 'pencil' || toolId === 'eraser') {
    const dist = Math.hypot(pt.x - drag.last.x, pt.y - drag.last.y);
    if (dist < 0.35) return;
    stampLine(drag, drag.last, pt);
    drag.last = pt;
    applyStrokePreview(doc, drag);
    store.renderOnly();
    return;
  }

  if (toolId === 'gradient') {
    drag.current = pt;
    drag.moved = Math.hypot(pt.x - drag.start.x, pt.y - drag.start.y) > 1;
    if (drag.moved) {
      applyGradientPreview(doc, drag);
      store.renderOnly();
    } else {
      drawOverlay();
    }
    return;
  }

  if (toolId === 'rect' || toolId === 'ellipse' || toolId === 'line') {
    const end = constrainedShapeEnd(drag, pt, evt.shiftKey);
    drag.current = end;
    drag.moved = Math.hypot(end.x - drag.start.x, end.y - drag.start.y) > 1.5;
    if (!drag.moved) return;
    const layer = doc.layers.find((l) => l.id === drag.layerId);
    if (!layer) return;
    const shapeCanvas = buildShapeCanvas(doc, drag);
    layer.canvas = actions.overlayWithMask(drag.base, shapeCanvas, drag.mask, { opacity: 1 });
    store.renderOnly();
    return;
  }
}

function builtinUp(drag, doc, evt) {
  const toolId = drag.toolId;

  if (toolId === 'move') {
    if (drag.moved) {
      doc.commit('Déplacer le calque');
      store.refresh('move');
    } else {
      const layer = doc.layers.find((l) => l.id === drag.layerId);
      if (layer) layer.canvas = drag.base;
      store.renderOnly();
    }
    return;
  }

  if (toolId === 'marquee') {
    const o = { shape: drag.shape, mode: drag.mode };
    const rect = normalizedRect(drag.start, drag.current, doc.width, doc.height);
    if (rect.width < 1 || rect.height < 1) {
      if (o.mode === 'new') {
        if (doc.selection) actions.deselect(doc);
        else drawOverlay();
      } else drawOverlay();
      return;
    }
    const c = createCanvas(doc.width, doc.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    if (o.shape === 'ellipse') ctx.ellipse(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width / 2, rect.height / 2, 0, 0, TAU);
    else ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.fill();
    const mask = canvasAlphaToMask(c, 127);
    actions.applySelectionMask(doc, mask, o.mode, o.shape === 'ellipse' ? 'Sélection elliptique' : 'Sélection rectangulaire');
    return;
  }

  if (toolId === 'lasso') {
    if (drag.points.length < 3) {
      if (drag.mode === 'new') {
        if (doc.selection) actions.deselect(doc);
        else drawOverlay();
      } else drawOverlay();
      return;
    }
    const c = createCanvas(doc.width, doc.height);
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(drag.points[0].x, drag.points[0].y);
    for (let i = 1; i < drag.points.length; i++) ctx.lineTo(drag.points[i].x, drag.points[i].y);
    ctx.closePath();
    ctx.fill();
    const mask = canvasAlphaToMask(c, 127);
    actions.applySelectionMask(doc, mask, drag.mode, 'Sélection au lasso');
    return;
  }

  if (toolId === 'crop') {
    const rect = normalizedRect(drag.start, drag.current, doc.width, doc.height);
    state.cropRect = drag.moved && rect.width >= 2 && rect.height >= 2 ? rect : null;
    syncCropButtons();
    drawOverlay();
    if (!state.cropRect && drag.moved) toast('Zone trop petite : tracez un rectangle plus grand.', 'info');
    return;
  }

  if (toolId === 'brush' || toolId === 'pencil' || toolId === 'eraser') {
    const label = toolId === 'brush' ? 'Coup de pinceau' : toolId === 'pencil' ? 'Crayon' : 'Gomme';
    doc.commit(label);
    store.refresh('paint');
    return;
  }

  if (toolId === 'gradient') {
    if (!drag.moved) { drawOverlay(); return; }
    doc.commit('Dégradé');
    store.refresh('gradient');
    return;
  }

  if (toolId === 'rect' || toolId === 'ellipse' || toolId === 'line') {
    if (!drag.moved) {
      const layer = doc.layers.find((l) => l.id === drag.layerId);
      if (layer) layer.canvas = drag.base;
      store.renderOnly();
      return;
    }
    doc.commit(toolId === 'rect' ? 'Rectangle' : toolId === 'ellipse' ? 'Ellipse' : 'Trait');
    store.refresh('shape');
    return;
  }
}

// ---------------------------------------------------------------------------
// Outils d'extension
// ---------------------------------------------------------------------------
function pluginToolDown(tool, pt, evt, drag) {
  const doc = store.doc;
  if (!doc) return;
  drag.plugin = true;
  drag.tool = tool;
  drag.toolId = '__plugin__';
  const layer = actions.ensureEditableLayer(doc);
  if (!layer) { drag.needsDrag = false; return; }
  drag.layerId = layer.id;
  drag.base = layer.canvas;
  const canvas = doc.beginEdit(layer);
  drag.layer = layer;
  const options = getToolOptions(tool.id);
  const env = {
    doc,
    layer,
    ctx: canvas.getContext('2d'),
    options,
    color: { fg: state.fg, bg: state.bg },
    markDirty() { drag.changed = true; },
    render() { invalidateLayerFx(layer.canvas); store.renderOnly(); },
    toast: (msg, tone) => toast(msg, tone),
    actions
  };
  drag.env = env;
  drag.lastPt = pt;
  env.lastPt = pt;
  tool.onDown(pt, env, evt);
  if (drag.changed) { invalidateLayerFx(layer.canvas); store.renderOnly(); }
}

// ---------------------------------------------------------------------------
// Boîte à outils : primitives de dessin
// ---------------------------------------------------------------------------
export function translatedLayerCanvas(doc, base, dx, dy, mask = null) {
  const out = createCanvas(doc.width, doc.height);
  const ctx = out.getContext('2d');
  if (mask) {
    ctx.drawImage(base, 0, 0);
    const maskCanvas = maskToCanvas(mask, doc.width, doc.height);
    const cut = cloneCanvas(base);
    const cctx = cut.getContext('2d');
    cctx.globalCompositeOperation = 'destination-in';
    cctx.drawImage(maskCanvas, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(cut, 0, 0);
    ctx.restore();
    const sel = cloneCanvas(base);
    const sctx = sel.getContext('2d');
    sctx.globalCompositeOperation = 'destination-in';
    sctx.drawImage(maskCanvas, 0, 0);
    ctx.drawImage(sel, dx, dy);
  } else {
    ctx.drawImage(base, dx, dy);
  }
  return out;
}

export function nudgeActiveLayer(dx, dy) {
  const doc = store.doc;
  if (!doc) return false;
  const layer = actions.ensureEditableLayer(doc);
  if (!layer) return false;
  layer.canvas = translatedLayerCanvas(doc, layer.canvas, dx, dy, doc.selection);
  doc.commit('Déplacer le calque');
  store.refresh('move');
  return true;
}

function clampToDoc(pt, w, h) {
  return { x: clamp(Math.round(pt.x), 0, w), y: clamp(Math.round(pt.y), 0, h) };
}

function normalizedRect(a, b, w, h) {
  const p1 = clampToDoc(a, w, h);
  const p2 = clampToDoc(b, w, h);
  const x = Math.min(p1.x, p2.x), y = Math.min(p1.y, p2.y);
  return { x, y, width: Math.abs(p2.x - p1.x), height: Math.abs(p2.y - p1.y) };
}

function stampBrush(ctx, x, y, size, hardness, color, erase) {
  const rgb = erase ? { r: 0, g: 0, b: 0 } : hexToRgb(color);
  if (size <= 2.4) {
    const s = Math.max(1, size);
    ctx.fillStyle = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
    return;
  }
  const r = size / 2;
  if (hardness >= 0.995) {
    ctx.fillStyle = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    return;
  }
  const inner = Math.min(r * hardness, r - 0.01);
  const g = ctx.createRadialGradient(x, y, Math.max(0, inner), x, y, r);
  g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 1)`);
  g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, TAU);
  ctx.fill();
}

function stampAt(drag, pt) {
  stampBrush(drag.sctx, pt.x, pt.y, drag.size, drag.hardness, drag.color, drag.erase);
}

function stampLine(drag, from, to) {
  const dist = Math.hypot(to.x - from.x, to.y - from.y);
  const spacing = Math.max(0.65, drag.size * 0.12);
  const steps = Math.max(1, Math.ceil(dist / spacing));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    stampBrush(drag.sctx, from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, drag.size, drag.hardness, drag.color, drag.erase);
  }
}

function applyStrokePreview(doc, drag) {
  const layer = doc.layers.find((l) => l.id === drag.layerId);
  if (!layer) return;
  layer.canvas = actions.overlayWithMask(drag.base, drag.stroke, drag.mask, { opacity: drag.opacity, erase: drag.erase });
}

function applyGradientPreview(doc, drag) {
  const layer = doc.layers.find((l) => l.id === drag.layerId);
  if (!layer) return;
  const edited = createCanvas(doc.width, doc.height);
  const ctx = edited.getContext('2d');
  const dx = drag.current.x - drag.start.x;
  const dy = drag.current.y - drag.start.y;
  const dist = Math.max(0.5, Math.hypot(dx, dy));
  let grad;
  if (drag.type === 'radial') grad = ctx.createRadialGradient(drag.start.x, drag.start.y, 0, drag.start.x, drag.start.y, dist);
  else grad = ctx.createLinearGradient(drag.start.x, drag.start.y, drag.start.x + dx, drag.start.y + dy);
  grad.addColorStop(0, drag.style === 'fg-transparent' ? hexToRgbaString(state.fg, 1) : state.fg);
  grad.addColorStop(1, drag.style === 'fg-transparent' ? hexToRgbaString(state.fg, 0) : state.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, doc.width, doc.height);
  layer.canvas = actions.overlayWithMask(drag.base, edited, drag.mask, { opacity: 1 });
}

function constrainedShapeEnd(drag, pt, shift) {
  const doc = store.doc;
  const start = drag.start;
  let x = clamp(pt.x, 0, doc.width);
  let y = clamp(pt.y, 0, doc.height);
  if (!shift) return { x, y };
  if (drag.toolId === 'line') {
    const dx = x - start.x, dy = y - start.y;
    const ang = Math.atan2(dy, dx);
    const snapped = Math.round(ang / (Math.PI / 4)) * (Math.PI / 4);
    const len = Math.hypot(dx, dy);
    return { x: start.x + Math.cos(snapped) * len, y: start.y + Math.sin(snapped) * len };
  }
  const len = Math.max(Math.abs(x - start.x), Math.abs(y - start.y));
  return { x: start.x + (x >= start.x ? len : -len), y: start.y + (y >= start.y ? len : -len) };
}

function roundedRectPath(ctx, x, y, w, h, radius) {
  const r = Math.max(0, Math.min(radius || 0, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function buildShapeCanvas(doc, drag) {
  const c = createCanvas(doc.width, doc.height);
  const ctx = c.getContext('2d');
  const s = drag.start, e = drag.current;
  const o = drag.opts;
  ctx.fillStyle = state.fg;
  ctx.strokeStyle = drag.toolId === 'line' ? state.fg : state.bg;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (drag.toolId === 'line') {
    ctx.lineWidth = o.width || 1;
    ctx.beginPath();
    ctx.moveTo(s.x, s.y);
    ctx.lineTo(e.x, e.y);
    ctx.stroke();
    return c;
  }
  const x = Math.min(s.x, e.x), y = Math.min(s.y, e.y);
  const w = Math.abs(e.x - s.x), h = Math.abs(e.y - s.y);
  if (w < 0.5 || h < 0.5) return c;
  ctx.lineWidth = o.strokeWidth || 0;
  if (drag.toolId === 'rect') {
    roundedRectPath(ctx, x, y, w, h, o.radius);
  } else {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, TAU);
  }
  if (o.fill) ctx.fill();
  if ((o.strokeWidth || 0) > 0) ctx.stroke();
  return c;
}

export function applyCrop() {
  const doc = store.doc;
  if (!doc || !state.cropRect) return;
  const rect = state.cropRect;
  state.cropRect = null;
  syncCropButtons();
  actions.cropDocument(doc, rect, `Recadrer ${Math.round(rect.width)} × ${Math.round(rect.height)}`);
}

export function cancelCrop() {
  state.cropRect = null;
  state.drag = null;
  syncCropButtons();
  drawOverlay();
}

function handleOptionAction(action) {
  if (action === 'crop-apply') applyCrop();
  else if (action === 'crop-cancel') cancelCrop();
}

// ---------------------------------------------------------------------------
// Superpositions (aperçus d'outils, sélection en cours, recadrage)
// ---------------------------------------------------------------------------
function doubleStroke(ctx, zoom, buildPath, dash = []) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(8, 9, 11, 0.85)';
  ctx.lineWidth = 3 / zoom;
  buildPath();
  ctx.stroke();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.5 / zoom;
  ctx.setLineDash(dash.map((v) => v / zoom));
  buildPath();
  ctx.stroke();
  ctx.restore();
}

function drawToolOverlay(ctx, doc) {
  const zoom = doc.view.zoom;
  const drag = state.drag;
  const toolId = state.activeTool;
  const cropCandidate = drag?.kind === 'tool' && drag.toolId === 'crop' ? normalizedRect(drag.start, drag.current, doc.width, doc.height) : null;
  const cropRect = cropCandidate && (drag.moved || drag.current !== drag.start) ? cropCandidate : state.cropRect;

  if (state.cropRect || (toolId === 'crop' && drag?.toolId === 'crop')) {
    const rect = cropCandidate || cropRect;
    if (rect && rect.width > 0 && rect.height > 0) drawCropOverlay(ctx, doc, rect, zoom);
  }

  if (drag?.kind === 'tool') {
    if (drag.toolId === 'marquee') {
      const rect = normalizedRect(drag.start, drag.current, doc.width, doc.height);
      if (rect.width > 0 || rect.height > 0) {
        doubleStroke(ctx, zoom, () => {
          ctx.beginPath();
          const cx = rect.x, cy = rect.y, cw = rect.width, ch = rect.height;
          if (drag.shape === 'ellipse') ctx.ellipse(cx + cw / 2, cy + ch / 2, Math.max(cw / 2, 0.01), Math.max(ch / 2, 0.01), 0, 0, TAU);
          else ctx.rect(cx, cy, cw, ch);
        }, [6, 5]);
      }
    } else if (drag.toolId === 'lasso') {
      const pts = [...drag.points, drag.current];
      if (pts.length > 1) {
        doubleStroke(ctx, zoom, () => {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        }, [6, 5]);
      }
    } else if (drag.toolId === 'gradient' && drag.moved) {
      const grad = ctx.createLinearGradient(drag.start.x, drag.start.y, drag.current.x, drag.current.y);
      grad.addColorStop(0, state.fg);
      grad.addColorStop(1, state.bg);
      ctx.save();
      ctx.strokeStyle = grad;
      ctx.lineWidth = 3 / zoom;
      ctx.beginPath();
      ctx.moveTo(drag.start.x, drag.start.y);
      ctx.lineTo(drag.current.x, drag.current.y);
      ctx.stroke();
      ctx.setLineDash([4 / zoom, 4 / zoom]);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)';
      ctx.lineWidth = 1 / zoom;
      ctx.stroke();
      ctx.restore();
    } else if (drag.toolId === 'rect' || drag.toolId === 'ellipse') {
      const x = Math.min(drag.start.x, drag.current.x), y = Math.min(drag.start.y, drag.current.y);
      const w = Math.abs(drag.current.x - drag.start.x), h = Math.abs(drag.current.y - drag.start.y);
      if (w > 1 && h > 1) doubleStroke(ctx, zoom, () => ctx.strokeRect(x, y, w, h), [4, 4]);
    }
  }

  // Anneau du pinceau / de la gomme sous le curseur
  if (!drag && state.hover && ['brush', 'pencil', 'eraser'].includes(toolId)) {
    const size = getToolOptions(toolId).size || 1;
    const radius = Math.max(1.5, size / 2);
    const ring = () => {
      ctx.beginPath();
      ctx.arc(state.hover.x, state.hover.y, radius, 0, TAU);
    };
    ctx.save();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(8, 9, 11, 0.75)';
    ctx.lineWidth = 3 / zoom + 1 / zoom;
    ring(); ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.lineWidth = 1.2 / zoom;
    ring(); ctx.stroke();
    ctx.restore();
  }
}

function drawCropOverlay(ctx, doc, rect, zoom) {
  const { x, y, width: w, height: h } = rect;
  ctx.save();
  ctx.fillStyle = 'rgba(8, 9, 11, 0.58)';
  ctx.fillRect(0, 0, doc.width, y);
  ctx.fillRect(0, y + h, doc.width, Math.max(0, doc.height - y - h));
  ctx.fillRect(0, y, x, h);
  ctx.fillRect(x + w, y, Math.max(0, doc.width - x - w), h);
  // Règle des tiers
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1 / zoom;
  ctx.beginPath();
  for (let i = 1; i <= 2; i++) {
    ctx.moveTo(x + (w * i) / 3, y); ctx.lineTo(x + (w * i) / 3, y + h);
    ctx.moveTo(x, y + (h * i) / 3); ctx.lineTo(x + w, y + (h * i) / 3);
  }
  ctx.stroke();
  doubleStroke(ctx, zoom, () => ctx.strokeRect(x, y, w, h));
  // Poignées aux coins
  const hs = 7 / zoom;
  ctx.fillStyle = '#ffffff';
  for (const [hx, hy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
    ctx.fillRect(hx - hs / 2, hy - hs / 2, hs, hs);
  }
  ctx.restore();
}

export function getToolStateSnapshot() {
  return { activeTool: state.activeTool, fg: state.fg, bg: state.bg, options: { ...getToolOptions() } };
}
