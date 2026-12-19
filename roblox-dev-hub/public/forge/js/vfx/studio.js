// VFX Studio : espace de travail d’animation et d’effets visuels (calques, chronologie, images clés, outils).
import { store, DocumentSession } from '../store.js';
import { bus } from '../bus.js';
import * as actions from '../actions.js';
import { getForeground, setColor } from '../tools.js';
import { $, toast, escapeHtml } from '../ui.js';
import { icon } from '../icons.js';
import {
  clamp, createCanvas, cloneCanvas, baseName, readFileAsText, loadImageFromUrl,
  hexToRgb, rgbToHex, downloadBlob, sanitizeFilename, maskBounds
} from '../core.js';
import { vfxStore, VfxProject } from './store.js';
import { serializeVfxProject, parseVfxProject, projectFromCanvas } from './serialize.js';
import { renderVfxFrame, renderProjectToCanvas, renderLayerThumbnail, layerCorners, invalidateVfxCache } from './render.js';
import {
  TRANSFORM_CHANNELS, CHANNEL_LABELS, CHANNEL_UNITS, CHANNEL_RANGES, EASING_OPTIONS, LOOP_MODES, VFX_BLEND_MODES,
  evaluateTransform, keyframeAt, channelHasTrack, setKeyframe, removeKeyframe, moveKeyframe, toggleKeyframeAt,
  setChannelValueAtFrame, setKeyframeEasing, layerKeyframeFrames, layerTypeLabel, blendLabel, setBaseChannel,
  createVfxLayer, createRasterLayer, bumpLayerRev, makeTransform, makeTracks, normalizeVfxParams
} from './model.js';
import { VFX_PRESETS, VFX_TEMPLATES, VFX_PALETTES, getPreset, getPalette, defaultVfxParams, buildTemplateLayers } from './presets.js';
import { openNewVfxProjectDialog, openVfxExportDialog, openModeHub, createVfxProject, createRobloxProject } from './dialogs.js';
import { getVfxFlavor } from '../mode.js';
import {
  ROBLOX_TEMPLATES, ROBLOX_GRIDS, ROBLOX_SHEET_SIZES, ROBLOX_FLIPBOOK_MODES,
  getRobloxGrid, getRobloxFlipbookMode, getRobloxTemplate, gridForFrameCount, planRobloxFlipbook, mapCellToFrame
} from './roblox.js';
import { openRobloxTexturesDialog as openRobloxTexturesModal } from './roblox-dialogs.js';
import { openAiGenerateDialog, openAiSettingsDialog } from '../ai/dialogs.js';

const TAU = Math.PI * 2;

const VFX_TOOLS = [
  { id: 'move', name: 'Déplacer', shortcut: 'V', icon: 'move', cursor: 'move', hint: 'Glissez pour déplacer le calque actif. S’il est animé, une image clé est ajoutée à l’image courante.' },
  { id: 'brush', name: 'Pinceau', shortcut: 'B', icon: 'brush', cursor: 'none', hint: 'Peignez sur le calque image ou dessin actif, à l’image courante.' },
  { id: 'eraser', name: 'Gomme', shortcut: 'E', icon: 'eraser', cursor: 'none', hint: 'Effacez sur le calque image ou dessin actif.' },
  { id: 'eyedropper', name: 'Pipette', shortcut: 'I', icon: 'eyedropper', cursor: 'crosshair', hint: 'Cliquez sur l’aperçu pour prélever une couleur.' },
  { id: 'hand', name: 'Main', shortcut: 'H', icon: 'hand', cursor: 'grab', hint: 'Glissez pour déplacer la vue. Astuce : maintenez Espace.' }
];

const ui = {
  initialized: false,
  hidden: true,
  tool: 'move',
  tab: 'presets',
  palette: 'energie',
  brush: { size: 26, hardness: 85, opacity: 100 },
  eraser: { size: 34, hardness: 60, opacity: 100 },
  spaceHeld: false,
  spaceTap: false,
  drag: null,
  playing: false,
  raf: 0,
  playFrom: 0,
  playStart: 0,
  frameW: 14,
  liveParam: false,
  thumbCache: new Map(),
  previewCache: new Map(),
  resizeRaf: 0,
  flavor: null,
  roblox: { projectId: null, grid: null, sheetSize: 1024, mode: 'oneshot', startRandom: false, previewTimer: 0 }
};

const els = {};

function currentProject() {
  return vfxStore.project;
}

// ---------------------------------------------------------------------------
// Initialisation
// ---------------------------------------------------------------------------
export function initVfxStudio() {
  if (ui.initialized) return;
  ui.initialized = true;
  for (const id of ['vfx-workspace', 'vfx-options-bar', 'vfx-tool-rail', 'vfx-tabs', 'vfx-stage', 'vfx-frame', 'vfx-canvas', 'vfx-overlay', 'vfx-empty', 'vfx-timeline', 'vfx-transport', 'vfx-tracks-head', 'vfx-tracks-scroll', 'vfx-ruler', 'vfx-tracks', 'vfx-playhead', 'vfx-top-tabs', 'vfx-top-body', 'vfx-layer-list', 'vfx-layer-actions', 'vfx-layer-count', 'vfx-file-open', 'vfx-file-image']) {
    els[id] = document.getElementById(id);
  }
  els.root = els['vfx-workspace'];
  els.canvas = els['vfx-canvas'];
  els.overlay = els['vfx-overlay'];
  els.stage = els['vfx-stage'];
  els.frame = els['vfx-frame'];
  els.empty = els['vfx-empty'];
  els.timeline = els['vfx-timeline'];
  els.transport = els['vfx-transport'];
  els.tracksHead = els['vfx-tracks-head'];
  els.tracksScroll = els['vfx-tracks-scroll'];
  els.ruler = els['vfx-ruler'];
  els.tracks = els['vfx-tracks'];
  els.playhead = els['vfx-playhead'];
  els.topTabs = els['vfx-top-tabs'];
  els.topBody = els['vfx-top-body'];
  els.layerList = els['vfx-layer-list'];
  els.layerActions = els['vfx-layer-actions'];
  els.layerCount = els['vfx-layer-count'];
  els.optionsBar = els['vfx-options-bar'];
  els.toolRail = els['vfx-tool-rail'];
  els.tabs = els['vfx-tabs'];

  ui.flavor = getVfxFlavor();
  buildEmptyState();
  buildEmptyStateCards();
  bindEmptyStateEvents();
  buildTransport();
  renderToolRail();
  renderToolOptions();

  els.tabs.addEventListener('click', (evt) => {
    const closeBtn = evt.target.closest('[data-vfx-tab-close]');
    if (closeBtn) { evt.stopPropagation(); closeProject(closeBtn.dataset.vfxTabClose); return; }
    const tab = evt.target.closest('[data-vfx-tab-id]');
    if (tab) { stopPlayback(); vfxStore.setActive(tab.dataset.vfxTabId); return; }
    if (evt.target.closest('#vfx-new-tab')) openModeHub();
  });

  els.topTabs.addEventListener('click', (evt) => {
    const tab = evt.target.closest('[data-vfx-tab]');
    if (!tab) return;
    ui.tab = tab.dataset.vfxTab;
    renderTopTabs();
    renderTopPanel();
    if (els.topBody) els.topBody.scrollTop = 0;
  });
  els.topBody.addEventListener('click', onTopBodyClick);
  els.topBody.addEventListener('input', onTopBodyInput);
  els.topBody.addEventListener('change', onTopBodyChange);

  els.layerList.addEventListener('click', onLayerListClick);
  els.layerList.addEventListener('dblclick', onLayerListDblClick);
  els.layerActions.addEventListener('click', (evt) => {
    const btn = evt.target.closest('[data-vfx-layer-action]');
    if (!btn) return;
    handleLayerAction(btn.dataset.vfxLayerAction);
  });

  els.toolRail.addEventListener('click', (evt) => {
    const btn = evt.target.closest('[data-vfx-tool]');
    if (btn) { setTool(btn.dataset.vfxTool); return; }
    if (evt.target.closest('[data-vfx-swap]')) { /* une seule couleur en VFX */ }
  });
  els.toolRail.addEventListener('input', (evt) => {
    if (evt.target.matches('[data-vfx-color-input]')) {
      setColor('fg', evt.target.value);
      updateColorWell();
      renderToolOptions();
    }
  });
  els.optionsBar.addEventListener('input', onToolOptionInput);

  els.transport.addEventListener('click', (evt) => {
    const cmd = evt.target.closest('[data-vfx-cmd]');
    if (cmd) {
      const c = cmd.dataset.vfxCmd;
      if (c === 'play') togglePlay();
      else if (c === 'first') gotoFrame(0);
      else if (c === 'last') gotoFrame(-1);
      else if (c === 'prev') stepFrame(-1);
      else if (c === 'next') stepFrame(1);
      else if (c === 'zoom-in') zoomIn();
      else if (c === 'zoom-out') zoomOut();
      else if (c === 'zoom-fit') zoomFit();
      return;
    }
    if (evt.target.closest('#vfx-onion')) { toggleOnion(); return; }
    if (evt.target.closest('#vfx-key-add')) { addKeyframeAll(); return; }
    if (evt.target.closest('#vfx-kf-delete')) { deleteSelectedKeyframe(); return; }
  });
  els.transport.addEventListener('change', (evt) => {
    const t = evt.target;
    const p = currentProject();
    if (!p) return;
    if (t.id === 'vfx-fps') {
      const v = clamp(Math.round(Number(t.value) || p.fps), 1, 60);
      p.fps = v;
      if (ui.playing) restartPlaybackClock();
      commit('Cadence : ' + v + ' IPS');
    } else if (t.id === 'vfx-frames') {
      const v = clamp(Math.round(Number(t.value) || p.frameCount), 1, 300);
      if (v === p.frameCount) { t.value = String(v); return; }
      p.frameCount = v;
      for (const layer of p.layers) {
        layer.outPoint = clamp(layer.outPoint ?? v - 1, 0, v - 1);
        layer.inPoint = clamp(layer.inPoint ?? 0, 0, layer.outPoint);
      }
      p.currentFrame = clamp(p.currentFrame, 0, v - 1);
      if (ui.playing) restartPlaybackClock();
      commit('Durée : ' + v + ' images');
    } else if (t.id === 'vfx-loop-mode') {
      p.loopMode = LOOP_MODES.some((m) => m.value === t.value) ? t.value : 'loop';
      commit('Mode de lecture');
    } else if (t.id === 'vfx-kf-easing') {
      const sel = p.selectedKeyframe;
      const layer = sel ? p.layers.find((l) => l.id === sel.layerId) : null;
      if (layer && setKeyframeEasing(layer, sel.channel, sel.frame, t.value)) commit('Courbe d’interpolation');
    }
  });
  els.transport.addEventListener('input', (evt) => {
    if (evt.target.id === 'vfx-zoom-label') return;
  });

  els.overlay.addEventListener('pointerdown', onCanvasPointerDown);
  els.overlay.addEventListener('contextmenu', (evt) => evt.preventDefault());
  els.overlay.addEventListener('dblclick', (evt) => { if (ui.tool === 'hand') zoomTo100(); });
  els.stage.addEventListener('wheel', onStageWheel, { passive: false });
  bindStageDrop();

  els.timeline.addEventListener('pointerdown', onTimelinePointerDown);
  els.tracksScroll.addEventListener('scroll', () => {
    if (els.tracksHead.scrollTop !== els.tracksScroll.scrollTop) els.tracksHead.scrollTop = els.tracksScroll.scrollTop;
  });
  els.tracks.addEventListener('pointerdown', onKeyframePointerDown);
  els.tracks.addEventListener('dblclick', onTracksDblClick);
  els.tracksHead.addEventListener('click', onTracksHeadClick);

  els['vfx-file-open'].addEventListener('change', async (evt) => {
    const file = evt.target.files?.[0];
    evt.target.value = '';
    if (!file) return;
    try {
      const project = await parseVfxProject(await readFileAsText(file), file.name);
      vfxStore.addProject(project);
      toast(`Projet VFX « ${project.name} » ouvert.`, 'success');
    } catch (err) {
      console.error('[VFX] ouverture impossible', err);
      toast('Ouverture impossible : ' + (err.message || 'fichier illisible'), 'error');
    }
  });
  els['vfx-file-image'].addEventListener('change', async (evt) => {
    const files = [...(evt.target.files || [])];
    evt.target.value = '';
    for (const file of files) {
      try {
        await importImageFile(file);
      } catch (err) {
        console.error('[VFX] import impossible', err);
        toast('Import impossible : ' + (err.message || 'image illisible'), 'error');
      }
    }
  });

  window.addEventListener('resize', () => {
    if (ui.hidden) return;
    if (ui.resizeRaf) cancelAnimationFrame(ui.resizeRaf);
    ui.resizeRaf = requestAnimationFrame(() => {
      ui.resizeRaf = 0;
      const p = currentProject();
      if (!p) return;
      if (p.view.fitted) fitVfxView();
      renderTimeline();
    });
  });

  bus.on('vfx:change', (detail) => {
    if (ui.hidden && !['add', 'close', 'activate'].includes(detail?.reason)) return;
    if (detail?.reason === 'add' || detail?.reason === 'close' || detail?.reason === 'activate') stopPlayback();
    updateAll();
  });
  bus.on('vfx:render', () => { if (!ui.hidden) renderCanvasOnly(); });
  bus.on('vfx:command', (detail) => {
    if (detail?.name === 'undo') undo();
    else if (detail?.name === 'redo') redo();
    else if (detail?.name === 'export') openExportDialog();
  });
  bus.on('tool:change', (detail) => {
    if (detail?.type === 'color' && !ui.hidden) updateColorWell();
  });
}

export function show() {
  els.root.hidden = false;
  ui.hidden = false;
  syncFlavorUi();
  const p = currentProject();
  if (p && p.view.fitted) fitVfxView();
  updateAll();
}

export function hide() {
  stopPlayback();
  stopRobloxPreview();
  ui.hidden = true;
  els.root.hidden = true;
}

// Bascule l'interface du studio entre VFX Studio générique et VFX Roblox.
function syncFlavorUi() {
  const flavor = getVfxFlavor();
  if (ui.flavor === flavor) return;
  ui.flavor = flavor;
  if (flavor === 'roblox') ui.tab = 'roblox';
  else if (ui.tab === 'roblox') ui.tab = 'presets';
  if (els.topBody) els.topBody.scrollTop = 0;
  buildEmptyState();
  buildEmptyStateCards();
}

// ---------------------------------------------------------------------------
// Barre d’outils VFX et options
// ---------------------------------------------------------------------------
function renderToolRail() {
  const fg = getForeground();
  let html = '<div class="tool-list">';
  for (const tool of VFX_TOOLS) {
    html += `<button type="button" class="vfx-tool-btn${tool.id === ui.tool ? ' active' : ''}" data-vfx-tool="${tool.id}" title="${escapeHtml(tool.name)} (${tool.shortcut})" aria-label="${escapeHtml(tool.name)}" aria-pressed="${tool.id === ui.tool}">${icon(tool.icon, 19)}</button>`;
  }
  html += '</div>';
  html += `
    <div class="toolbar-colors" aria-label="Couleur d’avant-plan">
      <div class="well well-fg" title="Couleur d’avant-plan">
        <span class="well-chip" data-vfx-chip style="background:${fg}"></span>
        <input type="color" data-vfx-color-input value="${fg}" aria-label="Couleur d’avant-plan">
      </div>
    </div>`;
  els.toolRail.innerHTML = html;
}

function updateColorWell() {
  const fg = getForeground();
  const chip = els.toolRail.querySelector('[data-vfx-chip]');
  if (chip) chip.style.background = fg;
  const input = els.toolRail.querySelector('[data-vfx-color-input]');
  if (input && input.value !== fg) input.value = fg;
}

function setTool(id) {
  if (!VFX_TOOLS.some((t) => t.id === id) || ui.tool === id) return;
  ui.tool = id;
  els.toolRail.querySelectorAll('.vfx-tool-btn').forEach((btn) => {
    const active = btn.dataset.vfxTool === id;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
  updateCursor();
  renderToolOptions();
  drawOverlayCanvas();
}

function updateCursor() {
  let cursor = VFX_TOOLS.find((t) => t.id === ui.tool)?.cursor || 'default';
  if (ui.spaceHeld) cursor = 'grab';
  if (ui.drag?.kind === 'pan') cursor = 'grabbing';
  els.overlay.style.cursor = cursor;
}

function renderToolOptions() {
  const tool = VFX_TOOLS.find((t) => t.id === ui.tool) || VFX_TOOLS[0];
  let html = `<div class="options-tool">${icon(tool.icon, 16)}<span>${escapeHtml(tool.name)}</span><span class="vfx-pill">VFX</span></div><span class="opt-divider"></span>`;
  html += `<span class="opt-hint">${escapeHtml(tool.hint)}</span>`;
  if (tool.id === 'brush' || tool.id === 'eraser') {
    const bag = tool.id === 'eraser' ? ui.eraser : ui.brush;
    html += rangeOptionHtml('size', 'Taille', 1, 220, bag.size, 'px');
    html += rangeOptionHtml('hardness', 'Dureté', 0, 100, bag.hardness, '%');
    html += rangeOptionHtml('opacity', 'Opacité', 1, 100, bag.opacity, '%');
    if (tool.id === 'brush') {
      const fg = getForeground();
      html += `<label class="opt-group vfx-color-opt"><span class="opt-label">Couleur</span><input type="color" class="vfx-opt-color" data-vfx-opt-color value="${fg}" aria-label="Couleur du pinceau"></label>`;
    }
  }
  els.optionsBar.innerHTML = html;
}

function rangeOptionHtml(key, label, min, max, value, unit) {
  return `<label class="opt-group"><span class="opt-label">${label}</span><input class="opt-range" type="range" data-vfx-opt="${key}" min="${min}" max="${max}" step="1" value="${value}"><input class="opt-num" type="number" data-vfx-opt="${key}" min="${min}" max="${max}" step="1" value="${value}" aria-label="${label}"><span class="opt-unit">${unit}</span></label>`;
}

function onToolOptionInput(evt) {
  const t = evt.target;
  if (t.matches('[data-vfx-opt-color]')) {
    setColor('fg', t.value);
    updateColorWell();
    return;
  }
  const key = t.dataset?.vfxOpt;
  if (!key) return;
  const bag = ui.tool === 'eraser' ? ui.eraser : ui.brush;
  const v = clamp(Number(t.value), Number(t.min), Number(t.max));
  if (!Number.isFinite(v)) return;
  bag[key] = Math.round(v);
  els.optionsBar.querySelectorAll(`[data-vfx-opt="${key}"]`).forEach((el) => { if (el !== t) el.value = String(bag[key]); });
}

// ---------------------------------------------------------------------------
// État vide et onglets
// ---------------------------------------------------------------------------
function emptyStateHtml() {
  if (getVfxFlavor() === 'roblox') {
    return `
    <div class="vfx-empty-inner">
      <div class="vfx-empty-icon rbx-empty-icon">${icon('grid', 36)}</div>
      <h2>VFX Roblox</h2>
      <p>Flipbooks et textures de particules pour Roblox : grilles 2×2, 4×4 et 8×8, export PNG + script Luau, textures prêtes à l’emploi et génération IA (Claude / ChatGPT).</p>
      <div class="empty-actions">
        <button type="button" class="btn btn-primary" data-vfx-empty="new">Nouveau flipbook Roblox</button>
        <button type="button" class="btn btn-ghost-light" data-vfx-empty="open">Ouvrir un projet .vfx</button>
      </div>
      <div class="vfx-empty-templates">
        <span class="field-label">Démarrer avec un modèle de flipbook</span>
        <div class="vfx-template-cards" id="vfx-empty-templates"></div>
      </div>
      <p class="vfx-empty-hint">Après création, l’onglet <strong>Roblox</strong> (à droite) permet de choisir la grille, la taille de la feuille et le mode de lecture. Le bouton <strong>IA</strong> en haut à droite connecte Claude ou ChatGPT pour générer des textures.</p>
    </div>`;
  }
  return `
    <div class="vfx-empty-inner">
      <div class="vfx-empty-icon">${icon('film', 36)}</div>
      <h2>VFX Studio</h2>
      <p>Composez des effets animés image par image : calques VFX procéduraux, dessin, images clés et chronologie.<br>Exportez en GIF animé, feuille de sprites, séquence PNG ou WebM.</p>
      <div class="empty-actions">
        <button type="button" class="btn btn-primary" data-vfx-empty="new">Nouveau projet VFX</button>
        <button type="button" class="btn btn-ghost-light" data-vfx-empty="open">Ouvrir un projet .vfx</button>
      </div>
      <div class="vfx-empty-templates">
        <span class="field-label">Démarrer avec un modèle</span>
        <div class="vfx-template-cards" id="vfx-empty-templates"></div>
      </div>
      <p class="vfx-empty-hint">Astuce : dans l’éditeur d’images, <code>Fichier → Envoyer vers VFX Studio</code> transforme un calque ou une image en calque VFX. Le chemin inverse existe dans <code>Fichier → Envoyer la frame courante vers l’éditeur d’images</code>. Pour les flipbooks Roblox, passez par <code>VFX Roblox</code>.</p>
    </div>`;
}

function buildEmptyState() {
  if (!els.empty) return;
  els.empty.innerHTML = emptyStateHtml();
}

function buildEmptyStateCards() {
  const host = els.empty?.querySelector('#vfx-empty-templates');
  if (!host) return;
  if (getVfxFlavor() === 'roblox') {
    host.innerHTML = ROBLOX_TEMPLATES.map((t) => {
      const pal = getPalette(t.palette);
      const g = getRobloxGrid(t.grid);
      return `<button type="button" class="vfx-template-card" data-vfx-template-start="${t.id}">
        <span class="vfx-template-swatches">${pal.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
        <span class="vfx-template-text"><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(t.description)} · ${g.label}</small></span>
      </button>`;
    }).join('');
    return;
  }
  host.innerHTML = VFX_TEMPLATES.filter((t) => t.id !== 'empty').map((t) => {
    const pal = getPalette(t.palette);
    return `<button type="button" class="vfx-template-card" data-vfx-template-start="${t.id}">
      <span class="vfx-template-swatches">${pal.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
      <span class="vfx-template-text"><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(t.description)}</small></span>
    </button>`;
  }).join('');
}

function bindEmptyStateEvents() {
  if (!els.empty) return;
  els.empty.addEventListener('click', (evt) => {
    const action = evt.target.closest('[data-vfx-empty]');
    if (action) {
      if (action.dataset.vfxEmpty === 'new') openNewVfxProjectDialog();
      else if (action.dataset.vfxEmpty === 'open') els['vfx-file-open'].click();
      return;
    }
    const card = evt.target.closest('[data-vfx-template-start]');
    if (!card) return;
    const templateId = card.dataset.vfxTemplateStart;
    if (getVfxFlavor() === 'roblox') {
      const tpl = getRobloxTemplate(templateId);
      const g = getRobloxGrid(tpl.grid);
      createRobloxProject({ name: tpl.name, grid: tpl.grid, fps: tpl.fps, templateId: tpl.id });
      toast(`Flipbook Roblox « ${tpl.name} » créé (grille ${g.label}).`, 'success');
      return;
    }
    const tpl = VFX_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    createVfxProject({ name: tpl.name, width: 960, height: 540, fps: 24, frameCount: 48, background: null, templateId: tpl.id });
    toast(`Projet « ${tpl.name} » créé depuis le modèle.`, 'success');
  });
}


function renderTabs() {
  if (!els.tabs) return;
  let html = '';
  for (const project of vfxStore.projects) {
    const active = project.id === vfxStore.activeId;
    html += `<div class="doc-tab${active ? ' active' : ''}${project.dirty ? ' dirty' : ''}" role="tab" aria-selected="${active}" tabindex="0" data-vfx-tab-id="${escapeHtml(project.id)}" title="${escapeHtml(project.name)}">
      ${icon('film', 14)}
      <span class="doc-tab-name">${escapeHtml(project.name)}</span>
      ${project.dirty ? '<span class="dirty-dot" title="Modifications non enregistrées"></span>' : ''}
      <button type="button" class="doc-tab-close" data-vfx-tab-close="${escapeHtml(project.id)}" aria-label="Fermer ${escapeHtml(project.name)}" title="Fermer le projet">${icon('close', 12)}</button>
    </div>`;
  }
  html += `<button type="button" class="doc-tab-new" id="vfx-new-tab" title="Nouveau projet ou changer de mode" aria-label="Nouveau">${icon('plus', 15)}</button>`;
  els.tabs.innerHTML = html;
}

// ---------------------------------------------------------------------------
// Rafraîchissement global
// ---------------------------------------------------------------------------
function updateAll() {
  const p = currentProject();
  renderTabs();
  if (!p) {
    els.empty.hidden = false;
    els.frame.hidden = true;
    els.timeline.hidden = true;
    els.tracksHead.innerHTML = '';
    els.tracks.innerHTML = '';
    els.ruler.innerHTML = '';
    els.playhead.hidden = true;
  } else {
    els.empty.hidden = true;
    els.frame.hidden = false;
    els.timeline.hidden = false;
    if (p.view.fitted) fitVfxView();
    renderCanvasOnly();
    updateFrameLayout();
    updatePlayhead();
    updateFrameReadout();
  }
  renderTopTabs();
  renderTopPanel();
  renderLayersPanel();
  if (p) {
    renderTimeline();
    updateTransport();
    updateInspectorValues();
  }
  updateUndoButtons();
  drawOverlayCanvas();
}

function commit(label) {
  const p = currentProject();
  if (!p) return;
  p.commit(label);
  vfxStore.refresh(label);
}

function updateUndoButtons() {
  const p = currentProject();
  const undoBtn = document.getElementById('btn-undo');
  const redoBtn = document.getElementById('btn-redo');
  const canUndo = Boolean(p && p.historyIndex > 0);
  const canRedo = Boolean(p && p.historyIndex < p.history.length - 1);
  if (undoBtn) {
    undoBtn.disabled = !canUndo;
    undoBtn.title = canUndo ? `Annuler : ${p.history[p.historyIndex].label} (Ctrl+Z)` : 'Annuler (Ctrl+Z)';
  }
  if (redoBtn) {
    redoBtn.disabled = !canRedo;
    redoBtn.title = canRedo ? `Rétablir : ${p.history[p.historyIndex + 1].label} (Ctrl+Maj+Z)` : 'Rétablir (Ctrl+Maj+Z)';
  }
}

// ---------------------------------------------------------------------------
// Transport, lecture et chronologie
// ---------------------------------------------------------------------------
function buildTransport() {
  els.transport.innerHTML = `
    <div class="vfx-transport-group">
      <button type="button" class="vfx-tbtn" data-vfx-cmd="first" title="Première image (Début)">${icon('first', 15)}</button>
      <button type="button" class="vfx-tbtn" data-vfx-cmd="prev" title="Image précédente (,)">${icon('prev', 15)}</button>
      <button type="button" class="vfx-tbtn vfx-play-btn" data-vfx-cmd="play" id="vfx-play" title="Lecture / Pause (Espace)" aria-label="Lecture ou pause">${icon('play', 17)}</button>
      <button type="button" class="vfx-tbtn" data-vfx-cmd="next" title="Image suivante (.)">${icon('next', 15)}</button>
      <button type="button" class="vfx-tbtn" data-vfx-cmd="last" title="Dernière image (Fin)">${icon('last', 15)}</button>
    </div>
    <span class="vfx-frame-readout" title="Image courante"><strong id="vfx-frame-num">1</strong><span class="vfx-muted">/</span><span id="vfx-frame-total">48</span></span>
    <span class="opt-divider"></span>
    <label class="vfx-mini-field" title="Images par seconde">IPS <input type="number" id="vfx-fps" min="1" max="60" step="1" value="24"></label>
    <label class="vfx-mini-field" title="Nombre total d’images">Images <input type="number" id="vfx-frames" min="1" max="300" step="1" value="48"></label>
    <select id="vfx-loop-mode" class="select-sm vfx-loop-select" title="Mode de lecture">${LOOP_MODES.map((m) => `<option value="${m.value}">${m.label}</option>`).join('')}</select>
    <button type="button" class="vfx-chip-btn" id="vfx-onion" aria-pressed="false" title="Pelure d’oignon : afficher les images voisines du calque dessin (O)">${icon('layers', 13)}<span>Pelure</span></button>
    <button type="button" class="vfx-chip-btn" id="vfx-key-add" title="Ajouter une image clé au calque actif (K)">${icon('diamond', 11)}<span>Clé</span></button>
    <label class="vfx-mini-field vfx-easing-field" title="Courbe de l’image clé sélectionnée">Courbe <select id="vfx-kf-easing" class="select-sm">${EASING_OPTIONS.map((e) => `<option value="${e.value}">${e.label}</option>`).join('')}</select></label>
    <button type="button" class="vfx-tbtn vfx-kf-del" id="vfx-kf-delete" title="Supprimer l’image clé sélectionnée (Suppr)">${icon('trash', 14)}</button>
    <span class="vfx-transport-spacer"></span>
    <div class="status-zoom vfx-zoom">
      <button type="button" class="status-btn" data-vfx-cmd="zoom-out" title="Zoom arrière" aria-label="Zoom arrière">${icon('minus', 13)}</button>
      <button type="button" class="zoom-label" id="vfx-zoom-label" title="Cliquer pour revenir à 100 %">100 %</button>
      <button type="button" class="status-btn" data-vfx-cmd="zoom-in" title="Zoom avant" aria-label="Zoom avant">${icon('plus', 13)}</button>
      <button type="button" class="zoom-fit" data-vfx-cmd="zoom-fit" title="Ajuster à l’écran (Ctrl+0)">Ajuster</button>
    </div>`;
  els.transport.querySelector('#vfx-zoom-label')?.addEventListener('click', () => zoomTo100());
}

function updateTransport() {
  const p = currentProject();
  if (!p) return;
  const set = (id, value) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = String(value); };
  set('vfx-fps', p.fps);
  set('vfx-frames', p.frameCount);
  set('vfx-loop-mode', p.loopMode);
  const total = document.getElementById('vfx-frame-total');
  if (total) total.textContent = String(p.frameCount);
  updateFrameReadout();
  updatePlayButton();
  const onion = document.getElementById('vfx-onion');
  if (onion) { onion.classList.toggle('active', p.onionSkin); onion.setAttribute('aria-pressed', String(p.onionSkin)); }
  const easing = document.getElementById('vfx-kf-easing');
  const sel = p.selectedKeyframe;
  const layer = sel ? p.layers.find((l) => l.id === sel.layerId) : null;
  const kf = layer && sel ? keyframeAt(layer, sel.channel, sel.frame) : null;
  if (easing) {
    easing.disabled = !kf;
    if (kf) easing.value = kf.easing;
  }
  const del = document.getElementById('vfx-kf-delete');
  if (del) del.disabled = !kf;
  const zoomLabel = document.getElementById('vfx-zoom-label');
  if (zoomLabel) zoomLabel.textContent = `${Math.round(p.view.zoom * 100)} %`;
}

function updateFrameReadout() {
  const p = currentProject();
  const num = document.getElementById('vfx-frame-num');
  if (num && p) num.textContent = String(p.currentFrame + 1);
}

function updatePlayButton() {
  const btn = document.getElementById('vfx-play');
  if (!btn) return;
  btn.innerHTML = icon(ui.playing ? 'pause' : 'play', 17);
  btn.classList.toggle('playing', ui.playing);
  btn.setAttribute('aria-pressed', String(ui.playing));
}

function updatePlayhead() {
  const p = currentProject();
  if (!p) return;
  els.playhead.hidden = false;
  els.playhead.style.left = `calc((${p.currentFrame} + 0.5) * var(--frame-w))`;
}

function restartPlaybackClock() {
  ui.playFrom = currentProject()?.currentFrame || 0;
  ui.playStart = performance.now();
}

export function isPlaying() {
  return ui.playing;
}

function play() {
  const p = currentProject();
  if (!p || ui.playing) return;
  if (p.loopMode === 'once' && p.currentFrame >= p.frameCount - 1) setFrame(0, { fromPlayback: true });
  ui.playing = true;
  ui.playFrom = p.currentFrame;
  ui.playStart = performance.now();
  updatePlayButton();
  renderCanvasOnly();
  ui.raf = requestAnimationFrame(playTick);
}

function pause() {
  if (!ui.playing) return;
  if (ui.raf) cancelAnimationFrame(ui.raf);
  ui.raf = 0;
  ui.playing = false;
  updatePlayButton();
  renderCanvasOnly();
}

function stopPlayback() {
  if (ui.raf) cancelAnimationFrame(ui.raf);
  ui.raf = 0;
  if (!ui.playing) return;
  ui.playing = false;
  updatePlayButton();
  if (!ui.hidden && currentProject()) renderCanvasOnly();
}

function playTick(now) {
  if (!ui.playing) return;
  const p = currentProject();
  if (!p) { stopPlayback(); return; }
  const elapsed = (now - ui.playStart) / 1000;
  const advanced = Math.floor(elapsed * p.fps);
  let f = ui.playFrom + advanced;
  if (p.loopMode === 'pingpong') {
    const span = Math.max(1, p.frameCount - 1);
    const period = span * 2;
    const m = ((f % period) + period) % period;
    f = m <= span ? m : period - m;
  } else if (p.loopMode === 'loop') {
    f = ((f % p.frameCount) + p.frameCount) % p.frameCount;
  } else if (f >= p.frameCount) {
    setFrame(p.frameCount - 1, { fromPlayback: true });
    pause();
    return;
  }
  if (f !== p.currentFrame) setFrame(f, { fromPlayback: true });
  ui.raf = requestAnimationFrame(playTick);
}

export function togglePlay() {
  if (ui.playing) pause(); else play();
}

function setFrame(frame, { fromPlayback = false } = {}) {
  const p = currentProject();
  if (!p) return;
  const f = clamp(Math.round(frame), 0, p.frameCount - 1);
  if (f === p.currentFrame && fromPlayback) return;
  p.currentFrame = f;
  renderCanvasOnly();
  updatePlayhead();
  updateFrameReadout();
  updateInspectorValues();
}

export function stepFrame(delta) {
  const p = currentProject();
  if (!p) return;
  setFrame(p.currentFrame + delta);
}

export function gotoFrame(frame) {
  const p = currentProject();
  if (!p) return;
  setFrame(frame < 0 ? p.frameCount - 1 : frame);
}

export function toggleOnion() {
  const p = currentProject();
  if (!p) return;
  p.onionSkin = !p.onionSkin;
  updateTransport();
  renderCanvasOnly();
}

// ---------------------------------------------------------------------------
// Index de la chronologie (règle, pistes, images clés)
// ---------------------------------------------------------------------------
function renderTimeline() {
  const p = currentProject();
  if (!p) return;
  const available = Math.max(200, els.tracksScroll.clientWidth - 8);
  ui.frameW = clamp(Math.floor(available / Math.max(1, p.frameCount)), 8, 30);
  els.tracksScroll.style.setProperty('--frame-w', ui.frameW + 'px');
  const totalW = p.frameCount * ui.frameW;
  // Règle
  const labelStep = ui.frameW >= 26 ? 1 : ui.frameW >= 16 ? 2 : ui.frameW >= 11 ? 4 : 5;
  let rulerHtml = '';
  for (let i = 0; i < p.frameCount; i += labelStep) {
    rulerHtml += `<span class="vfx-tick" style="left:${i * ui.frameW}px"><em>${i + 1}</em></span>`;
  }
  if ((p.frameCount - 1) % labelStep !== 0) {
    const i = p.frameCount - 1;
    rulerHtml += `<span class="vfx-tick vfx-tick-end" style="left:${i * ui.frameW}px"><em>${i + 1}</em></span>`;
  }
  els.ruler.innerHTML = rulerHtml;
  els.ruler.style.width = totalW + 'px';
  // Pistes (calque du haut en premier)
  const sel = p.selectedKeyframe;
  let headHtml = '';
  let tracksHtml = '';
  for (let i = p.layers.length - 1; i >= 0; i--) {
    const layer = p.layers[i];
    const isActive = layer.id === p.activeLayerId;
    const kfFrames = layerKeyframeFrames(layer);
    headHtml += `<div class="vfx-track-name${isActive ? ' active' : ''}${layer.visible ? '' : ' hidden-layer'}" data-track-layer="${escapeHtml(layer.id)}" title="${escapeHtml(layer.name)}">
      <span class="vfx-track-type">${icon(layer.type === 'vfx' ? 'sparkles' : layer.static ? 'image' : 'brush', 12)}</span>
      <span class="vfx-track-label">${escapeHtml(layer.name)}</span>
    </div>`;
    let rowHtml = `<div class="vfx-track-row vfx-track-summary${isActive ? ' active' : ''}" data-track-layer="${escapeHtml(layer.id)}" data-channel="all" style="width:${totalW}px">`;
    for (const f of kfFrames) {
      const isSel = Boolean(sel && sel.layerId === layer.id && sel.frame === f);
      rowHtml += `<button type="button" class="vfx-kf${f === p.currentFrame ? ' at-current' : ''}${isSel ? ' selected' : ''}" data-kf-layer="${escapeHtml(layer.id)}" data-kf-channel="__all" data-kf-frame="${f}" style="left:calc((${f} + 0.5) * var(--frame-w))" title="Image ${f + 1} — glissez pour déplacer, double-cliquez pour ajouter"></button>`;
    }
    rowHtml += '</div>';
    tracksHtml += rowHtml;
    if (isActive) {
      for (const ch of TRANSFORM_CHANNELS) {
        const track = layer.tracks?.[ch] || [];
        const hasTrack = track.length > 0;
        headHtml += `<div class="vfx-track-name vfx-track-channel" data-track-channel="${ch}">
          <span class="vfx-channel-label">${CHANNEL_LABELS[ch]}</span>
          <button type="button" class="kf-btn ${keyframeAt(layer, ch, p.currentFrame) ? 'on-key' : hasTrack ? 'on-track' : ''}" data-kf-toggle="${ch}" data-layer-id="${escapeHtml(layer.id)}" title="Image clé : ${CHANNEL_LABELS[ch]}">${icon('diamond', 10)}</button>
        </div>`;
        let chRow = `<div class="vfx-track-row vfx-track-ch${hasTrack ? ' animated' : ''}" data-track-layer="${escapeHtml(layer.id)}" data-channel="${ch}" style="width:${totalW}px">`;
        for (const kf of track) {
          const isSel = Boolean(sel && sel.layerId === layer.id && sel.channel === ch && sel.frame === kf.frame);
          chRow += `<button type="button" class="vfx-kf${kf.frame === p.currentFrame ? ' at-current' : ''}${isSel ? ' selected' : ''}" data-kf-layer="${escapeHtml(layer.id)}" data-kf-channel="${ch}" data-kf-frame="${kf.frame}" style="left:calc((${kf.frame} + 0.5) * var(--frame-w))" title="${CHANNEL_LABELS[ch]} · image ${kf.frame + 1} (${EASING_OPTIONS.find((e) => e.value === kf.easing)?.label || kf.easing})"></button>`;
        }
        chRow += '</div>';
        tracksHtml += chRow;
      }
    }
  }
  if (!p.layers.length) {
    headHtml = '<div class="vfx-track-empty">Aucun calque</div>';
  }
  els.tracksHead.innerHTML = headHtml;
  els.tracks.innerHTML = tracksHtml;
  els.tracks.style.minHeight = '100%';
  updatePlayhead();
}

function onTimelinePointerDown(evt) {
  if (evt.button !== 0) return;
  const p = currentProject();
  if (!p) return;
  const kfBtn = evt.target.closest('.vfx-kf');
  if (kfBtn) return;
  const toggle = evt.target.closest('[data-kf-toggle]');
  if (toggle) return;
  const frameFromEvent = (e) => {
    const rect = els.ruler.getBoundingClientRect();
    return clamp(Math.floor((e.clientX - rect.left) / ui.frameW), 0, p.frameCount - 1);
  };
  setFrame(frameFromEvent(evt));
  const onMove = (e) => setFrame(frameFromEvent(e));
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function selectKeyframe(layerId, channel, frame) {
  const p = currentProject();
  if (!p) return;
  p.activeLayerId = layerId;
  p.selectedKeyframe = channel && channel !== '__all' && channel !== 'all' ? { layerId, channel, frame } : null;
  p.currentFrame = clamp(frame, 0, p.frameCount - 1);
  vfxStore.refresh('select-keyframe');
}

function onKeyframePointerDown(evt) {
  const btn = evt.target.closest('.vfx-kf');
  if (!btn || evt.button !== 0) return;
  evt.stopPropagation();
  evt.preventDefault();
  const p = currentProject();
  if (!p) return;
  const layerId = btn.dataset.kfLayer;
  const channel = btn.dataset.kfChannel || '__all';
  const frame = Number(btn.dataset.kfFrame);
  const layer = p.layers.find((l) => l.id === layerId);
  if (!layer) return;
  const startX = evt.clientX;
  let moved = false;
  let targetFrame = frame;
  const onMove = (e) => {
    const dx = e.clientX - startX;
    if (!moved && Math.abs(dx) < 3) return;
    moved = true;
    targetFrame = clamp(frame + Math.round(dx / ui.frameW), 0, p.frameCount - 1);
    btn.style.left = `calc((${targetFrame} + 0.5) * var(--frame-w))`;
    btn.classList.add('dragging');
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    if (!moved) { selectKeyframe(layerId, channel, frame); return; }
    btn.classList.remove('dragging');
    if (targetFrame === frame) { btn.style.left = `calc((${frame} + 0.5) * var(--frame-w))`; return; }
    let changed = false;
    if (channel === '__all' || channel === 'all') {
      for (const ch of TRANSFORM_CHANNELS) {
        if (keyframeAt(layer, ch, frame) && moveKeyframe(layer, ch, frame, targetFrame)) changed = true;
      }
      p.selectedKeyframe = null;
    } else if (moveKeyframe(layer, channel, frame, targetFrame)) {
      changed = true;
      p.selectedKeyframe = { layerId, channel, frame: targetFrame };
    }
    if (changed) {
      p.currentFrame = clamp(targetFrame, 0, p.frameCount - 1);
      commit('Déplacer l’image clé');
    }
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function onTracksDblClick(evt) {
  if (evt.target.closest('.vfx-kf')) return;
  const row = evt.target.closest('.vfx-track-row');
  const p = currentProject();
  if (!row || !p) return;
  const layer = p.layers.find((l) => l.id === row.dataset.trackLayer);
  if (!layer) return;
  const rect = row.getBoundingClientRect();
  const frame = clamp(Math.floor((evt.clientX - rect.left) / ui.frameW), 0, p.frameCount - 1);
  const channel = row.dataset.channel;
  const values = evaluateTransform(layer, frame);
  if (channel && channel !== 'all') {
    setKeyframe(layer, channel, frame, values[channel]);
    p.selectedKeyframe = { layerId: layer.id, channel, frame };
  } else {
    for (const ch of TRANSFORM_CHANNELS) setKeyframe(layer, ch, frame, values[ch]);
    p.selectedKeyframe = null;
  }
  p.activeLayerId = layer.id;
  p.currentFrame = frame;
  commit('Image clé');
}

function onTracksHeadClick(evt) {
  const p = currentProject();
  if (!p) return;
  const toggle = evt.target.closest('[data-kf-toggle]');
  if (toggle) {
    const layer = p.layers.find((l) => l.id === toggle.dataset.layerId);
    if (!layer) return;
    toggleKeyframeAt(layer, toggle.dataset.kfToggle, p.currentFrame);
    commit('Image clé');
    return;
  }
  const name = evt.target.closest('[data-track-layer]');
  if (name) {
    p.activeLayerId = name.dataset.trackLayer;
    p.selectedKeyframe = null;
    vfxStore.refresh('select-layer');
  }
}

function onKeyframePointerDownNoop() {}

// ---------------------------------------------------------------------------
// Scène : rendu, zoom, cadre de sélection
// ---------------------------------------------------------------------------
function renderCanvasOnly() {
  const p = currentProject();
  if (!p) return;
  if (els.canvas.width !== p.width || els.canvas.height !== p.height) {
    els.canvas.width = p.width;
    els.canvas.height = p.height;
  }
  if (els.overlay.width !== p.width || els.overlay.height !== p.height) {
    els.overlay.width = p.width;
    els.overlay.height = p.height;
  }
  renderVfxFrame(p, p.currentFrame, els.canvas, { onionSkin: p.onionSkin && !ui.playing });
  drawOverlayCanvas();
}

function drawOverlayCanvas() {
  if (!els.overlay) return;
  const ctx = els.overlay.getContext('2d');
  const w = els.overlay.width, h = els.overlay.height;
  ctx.clearRect(0, 0, w, h);
  const p = currentProject();
  if (!p || ui.tool !== 'move' || ui.playing) return;
  const layer = p.activeLayer;
  if (!layer || !layer.visible) return;
  const z = p.view.zoom || 1;
  const pts = layerCorners(p, layer, p.currentFrame);
  ctx.save();
  ctx.strokeStyle = 'rgba(177, 140, 255, 0.92)';
  ctx.fillStyle = 'rgba(177, 140, 255, 0.96)';
  ctx.lineWidth = 1.6 / z;
  ctx.setLineDash([7 / z, 5 / z]);
  ctx.beginPath();
  pts.forEach((pt, i) => (i ? ctx.lineTo(pt.x, pt.y) : ctx.moveTo(pt.x, pt.y)));
  ctx.closePath();
  ctx.stroke();
  ctx.setLineDash([]);
  const hs = 3.5 / z;
  for (const pt of pts) ctx.fillRect(pt.x - hs, pt.y - hs, hs * 2, hs * 2);
  ctx.restore();
}

function updateFrameLayout() {
  const p = currentProject();
  if (!p || !els.frame) return;
  const z = p.view.zoom;
  els.frame.style.left = p.view.panX + 'px';
  els.frame.style.top = p.view.panY + 'px';
  els.frame.style.width = p.width * z + 'px';
  els.frame.style.height = p.height * z + 'px';
  els.frame.classList.toggle('pixelated', z >= 2);
  const label = document.getElementById('vfx-zoom-label');
  if (label) label.textContent = Math.round(z * 100) + ' %';
}

function fitVfxView() {
  const p = currentProject();
  if (!p) return;
  const rect = els.stage.getBoundingClientRect();
  if (rect.width < 20 || rect.height < 20) return;
  const pad = rect.width < 600 ? 20 : 40;
  const z = clamp(Math.min((rect.width - pad * 2) / p.width, (rect.height - pad * 2) / p.height), 0.05, 8);
  p.view.zoom = z;
  p.view.panX = Math.round((rect.width - p.width * z) / 2);
  p.view.panY = Math.round((rect.height - p.height * z) / 2);
  p.view.fitted = true;
  updateFrameLayout();
}

function zoomToPoint(newZoom, clientX = null, clientY = null) {
  const p = currentProject();
  if (!p) return;
  const rect = els.stage.getBoundingClientRect();
  const ax = clientX == null ? rect.width / 2 : clientX - rect.left;
  const ay = clientY == null ? rect.height / 2 : clientY - rect.top;
  const z = clamp(newZoom, 0.05, 16);
  const docX = (ax - p.view.panX) / p.view.zoom;
  const docY = (ay - p.view.panY) / p.view.zoom;
  p.view.zoom = z;
  p.view.panX = ax - docX * z;
  p.view.panY = ay - docY * z;
  p.view.fitted = false;
  updateFrameLayout();
}

export function zoomIn() {
  const p = currentProject();
  if (p) zoomToPoint(p.view.zoom * 1.25, null, null);
}
export function zoomOut() {
  const p = currentProject();
  if (p) zoomToPoint(p.view.zoom / 1.25, null, null);
}
export function zoomTo100() {
  const p = currentProject();
  if (p) zoomToPoint(1, null, null);
}
export function zoomFit() {
  const p = currentProject();
  if (!p) return;
  p.view.fitted = true;
  fitVfxView();
}

function onStageWheel(evt) {
  const p = currentProject();
  if (!p) return;
  evt.preventDefault();
  const factor = Math.exp(-evt.deltaY * 0.0015);
  zoomToPoint(p.view.zoom * factor, evt.clientX, evt.clientY);
}

// ---------------------------------------------------------------------------
// Outils sur la toile (déplacer, pinceau, gomme, pipette, main)
// ---------------------------------------------------------------------------
function eventToDoc(evt) {
  const p = currentProject();
  const rect = els.overlay.getBoundingClientRect();
  return {
    x: (evt.clientX - rect.left) * (p.width / Math.max(1, rect.width)),
    y: (evt.clientY - rect.top) * (p.height / Math.max(1, rect.height))
  };
}

function onCanvasPointerDown(evt) {
  const p = currentProject();
  if (!p) return;
  if (evt.button === 1 || ui.spaceHeld || ui.tool === 'hand') {
    evt.preventDefault();
    startPanDrag(evt);
    return;
  }
  if (evt.button !== 0) return;
  if (ui.tool === 'eyedropper') {
    const pt = eventToDoc(evt);
    pickColorAt(pt);
    return;
  }
  const pt = eventToDoc(evt);
  if (ui.tool === 'move') startMoveDrag(evt, pt);
  else if (ui.tool === 'brush' || ui.tool === 'eraser') startPaintDrag(evt, pt);
}

function startPanDrag(evt) {
  const p = currentProject();
  if (!p) return;
  if (ui.spaceHeld) ui.spaceTap = false;
  const drag = { kind: 'pan', startX: evt.clientX, startY: evt.clientY, panX: p.view.panX, panY: p.view.panY };
  ui.drag = drag;
  updateCursor();
  const onMove = (e) => {
    p.view.panX = drag.panX + (e.clientX - drag.startX);
    p.view.panY = drag.panY + (e.clientY - drag.startY);
    p.view.fitted = false;
    updateFrameLayout();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    ui.drag = null;
    updateCursor();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function startMoveDrag(evt, pt) {
  const p = currentProject();
  const layer = p.activeLayer;
  if (!layer) { toast('Ajoutez un calque pour pouvoir le déplacer.', 'info'); return; }
  if (!layer.visible) { toast('Le calque actif est masqué.', 'info'); return; }
  evt.preventDefault();
  const tr = evaluateTransform(layer, p.currentFrame);
  const drag = { kind: 'move', layerId: layer.id, offX: pt.x - tr.x, offY: pt.y - tr.y, lastX: Math.round(tr.x), lastY: Math.round(tr.y), moved: false };
  ui.drag = drag;
  const onMove = (e) => {
    const np = eventToDoc(e);
    const nx = Math.round(np.x - drag.offX);
    const ny = Math.round(np.y - drag.offY);
    if (nx === drag.lastX && ny === drag.lastY) return;
    drag.moved = true;
    drag.lastX = nx;
    drag.lastY = ny;
    setChannelValueAtFrame(layer, 'x', p.currentFrame, nx);
    setChannelValueAtFrame(layer, 'y', p.currentFrame, ny);
    renderCanvasOnly();
    updateInspectorValues();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    ui.drag = null;
    if (drag.moved) commit('Déplacer le calque');
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function stampVfx(sctx, x, y, size, hardness, rgb) {
  if (size <= 2.4) {
    const s = Math.max(1, size);
    sctx.fillStyle = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    sctx.fillRect(x - s / 2, y - s / 2, s, s);
    return;
  }
  const r = size / 2;
  if (hardness >= 0.995) {
    sctx.fillStyle = `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`;
    sctx.beginPath();
    sctx.arc(x, y, r, 0, TAU);
    sctx.fill();
    return;
  }
  const inner = Math.min(r * hardness, r - 0.01);
  const g = sctx.createRadialGradient(x, y, Math.max(0, inner), x, y, r);
  g.addColorStop(0, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 1)`);
  g.addColorStop(1, `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0)`);
  sctx.fillStyle = g;
  sctx.beginPath();
  sctx.arc(x, y, r, 0, TAU);
  sctx.fill();
}

function startPaintDrag(evt, pt) {
  const p = currentProject();
  const layer = p.activeLayer;
  if (!layer || layer.type !== 'raster') {
    toast('Sélectionnez un calque image ou dessin pour peindre.', 'info');
    return;
  }
  if (!layer.visible) { toast('Le calque actif est masqué.', 'info'); return; }
  evt.preventDefault();
  const erase = ui.tool === 'eraser';
  const opts = erase ? ui.eraser : ui.brush;
  const frame = p.currentFrame;
  const base = layer.static ? layer.canvas : (layer.cels?.[frame] || null);
  const stroke = createCanvas(p.width, p.height);
  const sctx = stroke.getContext('2d');
  const target = base ? cloneCanvas(base) : createCanvas(p.width, p.height);
  const rgb = erase ? { r: 255, g: 255, b: 255 } : hexToRgb(getForeground());
  const size = opts.size;
  const hardness = opts.hardness / 100;
  const opacity = opts.opacity / 100;
  const spacing = Math.max(0.7, size * 0.12);
  const stamp = (x, y) => stampVfx(sctx, x, y, size, hardness, rgb);
  let last = { x: pt.x, y: pt.y };
  const composite = () => {
    const tctx = target.getContext('2d');
    tctx.save();
    tctx.setTransform(1, 0, 0, 1, 0, 0);
    tctx.globalAlpha = 1;
    tctx.globalCompositeOperation = 'source-over';
    tctx.clearRect(0, 0, p.width, p.height);
    if (base) tctx.drawImage(base, 0, 0);
    tctx.globalAlpha = opacity;
    tctx.globalCompositeOperation = erase ? 'destination-out' : 'source-over';
    tctx.drawImage(stroke, 0, 0);
    tctx.restore();
  };
  const assign = () => {
    if (layer.static) layer.canvas = target;
    else layer.cels = { ...layer.cels, [frame]: target };
    renderCanvasOnly();
  };
  stamp(pt.x, pt.y);
  composite();
  assign();
  ui.drag = { kind: 'paint' };
  const onMove = (e) => {
    const np = eventToDoc(e);
    const dist = Math.hypot(np.x - last.x, np.y - last.y);
    if (dist < 0.5) return;
    const steps = Math.max(1, Math.ceil(dist / spacing));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      stamp(last.x + (np.x - last.x) * t, last.y + (np.y - last.y) * t);
    }
    last = np;
    composite();
    assign();
  };
  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    ui.drag = null;
    commit(erase ? 'Gomme' : 'Coup de pinceau');
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function pickColorAt(pt) {
  const p = currentProject();
  if (!p) return;
  const x = clamp(Math.floor(pt.x), 0, p.width - 1);
  const y = clamp(Math.floor(pt.y), 0, p.height - 1);
  const d = els.canvas.getContext('2d').getImageData(x, y, 1, 1).data;
  if (d[3] < 8) { toast('Pixel transparent : aucune couleur à prélever.', 'info'); return; }
  const hex = rgbToHex(d[0], d[1], d[2]);
  setColor('fg', hex);
  updateColorWell();
  renderToolOptions();
}

function bindStageDrop() {
  let depth = 0;
  els.stage.addEventListener('dragenter', (evt) => { evt.preventDefault(); depth++; els.stage.classList.add('drag-over'); });
  els.stage.addEventListener('dragover', (evt) => { evt.preventDefault(); evt.dataTransfer.dropEffect = 'copy'; });
  els.stage.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) els.stage.classList.remove('drag-over'); });
  els.stage.addEventListener('drop', async (evt) => {
    evt.preventDefault();
    depth = 0;
    els.stage.classList.remove('drag-over');
    const files = [...(evt.dataTransfer?.files || [])];
    for (const file of files) {
      try {
        const lower = file.name.toLowerCase();
        if (lower.endsWith('.vfx') || lower.endsWith('.json')) {
          const project = await parseVfxProject(await readFileAsText(file), file.name);
          vfxStore.addProject(project);
          toast(`Projet VFX « ${project.name} » ouvert.`, 'success');
        } else {
          await importImageFile(file);
        }
      } catch (err) {
        console.error('[VFX] dépôt impossible', err);
        toast('Fichier non pris en charge : ' + (err.message || file.name), 'error');
      }
    }
  });
}

async function importImageFile(file) {
  const url = URL.createObjectURL(file);
  let img;
  try {
    img = await loadImageFromUrl(url);
  } finally {
    URL.revokeObjectURL(url);
  }
  const iw = img.naturalWidth || img.width;
  const ih = img.naturalHeight || img.height;
  let p = currentProject();
  if (!p) {
    const name = baseName(file.name) || 'Image';
    const c = createCanvas(iw, ih);
    c.getContext('2d').drawImage(img, 0, 0);
    const project = projectFromCanvas(c, { name, layerName: name });
    vfxStore.addProject(project);
    toast(`Projet VFX créé depuis « ${name} ».`, 'success');
    return project;
  }
  const scale = Math.min(1, p.width / iw, p.height / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  const c = createCanvas(p.width, p.height);
  c.getContext('2d').drawImage(img, (p.width - dw) / 2, (p.height - dh) / 2, dw, dh);
  const layer = createRasterLayer({ name: baseName(file.name) || 'Image', canvas: c, staticLayer: true, outPoint: p.frameCount - 1 });
  actions.insertAboveActive(p, layer);
  p.activeLayerId = layer.id;
  commit(`Importer « ${layer.name} »`);
  toast(`« ${layer.name} » importée comme calque.`, 'success');
  return layer;
}

export function setSpaceHeld(held) {
  ui.spaceHeld = Boolean(held);
  if (ui.initialized && !ui.hidden) updateCursor();
}

// ---------------------------------------------------------------------------
// Panneau supérieur : galerie d’effets VFX et inspecteur du calque
// ---------------------------------------------------------------------------
function renderTopTabs() {
  if (!els.topTabs) return;
  let html = `<button type="button" class="panel-tab${ui.tab === 'presets' ? ' active' : ''}" data-vfx-tab="presets">${icon('sparkles', 12)}Effets VFX</button>`;
  if (getVfxFlavor() === 'roblox') {
    html += `<button type="button" class="panel-tab${ui.tab === 'roblox' ? ' active' : ''}" data-vfx-tab="roblox">${icon('grid', 12)}Roblox</button>`;
  }
  html += `<button type="button" class="panel-tab${ui.tab === 'inspect' ? ' active' : ''}" data-vfx-tab="inspect">Inspecteur</button>`;
  els.topTabs.innerHTML = html;
}

function presetPreviewUrl(preset, paletteId) {
  const key = preset.id + '|' + paletteId;
  if (ui.previewCache.has(key)) return ui.previewCache.get(key);
  const c = createCanvas(168, 94);
  const ctx = c.getContext('2d');
  const pal = getPalette(paletteId || preset.palette);
  const params = normalizeVfxParams({ ...preset.defaults, colorA: pal.colors[0], colorB: pal.colors[1], colorC: pal.colors[2], seed: 7 });
  try {
    preset.render(ctx, c.width, c.height, preset.ambient ? 0.3 : 0.45, params, { frame: 6, loop: preset.ambient });
  } catch (err) {
    console.error('[VFX] aperçu impossible', preset.id, err);
  }
  const url = c.toDataURL('image/png');
  ui.previewCache.set(key, url);
  return url;
}

function presetsHtml() {
  const pal = getPalette(ui.palette);
  let html = '<div class="vfx-presets-panel">';
  html += `<div class="vfx-palette-block">
    <div class="vfx-palette-head"><span class="field-label">Palette</span><strong id="vfx-palette-name">${escapeHtml(pal.name)}</strong></div>
    <div class="vfx-palette-row">${VFX_PALETTES.map((pl) => `<button type="button" class="vfx-palette-chip${pl.id === ui.palette ? ' active' : ''}" data-vfx-palette="${pl.id}" title="${escapeHtml(pl.name)}">${pl.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</button>`).join('')}</div>
  </div>`;
  html += '<div class="vfx-preset-grid">';
  for (const preset of VFX_PRESETS) {
    html += `<button type="button" class="vfx-preset-card" data-vfx-preset="${preset.id}" title="Ajouter : ${escapeHtml(preset.name)} — ${escapeHtml(preset.description)}">
      <img class="vfx-preset-thumb" alt="" src="${presetPreviewUrl(preset, ui.palette)}">
      <span class="vfx-preset-info"><strong>${escapeHtml(preset.name)}</strong><small>${escapeHtml(preset.family)}${preset.ambient ? ' · boucle' : ''}</small></span>
      <span class="vfx-preset-add">+</span>
    </button>`;
  }
  html += '</div>';
  html += '<p class="panel-help">Cliquez sur un effet pour l’ajouter au projet. La palette choisie colore le nouvel effet et le calque VFX actif.</p></div>';
  return html;
}

function displayChannelValue(ch, value) {
  if (ch === 'scale' || ch === 'opacity') return Math.round(value * 100);
  return Math.round(value * 10) / 10;
}

function channelInputAttrs(ch) {
  const range = CHANNEL_RANGES[ch];
  if (ch === 'scale') return { min: Math.round(range[0] * 100), max: Math.round(range[1] * 100), step: 1, unit: '%' };
  if (ch === 'opacity') return { min: 0, max: 100, step: 1, unit: '%' };
  if (ch === 'rotation') return { min: Math.round(range[0]), max: Math.round(range[1]), step: 1, unit: '°' };
  return { min: Math.round(range[0]), max: Math.round(range[1]), step: 1, unit: 'px' };
}

function kfButtonState(layer, ch, frame) {
  const kf = keyframeAt(layer, ch, frame);
  const hasTrack = channelHasTrack(layer, ch);
  return {
    cls: kf ? 'on-key' : hasTrack ? 'on-track' : '',
    title: kf ? 'Image clé présente : cliquer pour la supprimer' : hasTrack ? 'Ajouter une image clé à cette image' : 'Créer une image clé à cette image (le canal devient animé)',
    pressed: Boolean(kf)
  };
}

function inspectorHtml(p, layer) {
  const tr = evaluateTransform(layer, p.currentFrame);
  const isVfx = layer.type === 'vfx';
  const preset = isVfx ? getPreset(layer.preset) : null;
  const kfCount = layerKeyframeFrames(layer).length;
  let html = `<div class="vfx-inspector">
    <div class="vfx-insp-head">
      <span class="vfx-type-pill vfx-type-${layer.type}">${icon(isVfx ? 'sparkles' : layer.static ? 'image' : 'brush', 12)}<span>${layerTypeLabel(layer)}</span></span>
      <input type="text" class="vfx-name-input" data-vfx-field="name" value="${escapeHtml(layer.name)}" maxlength="80" aria-label="Nom du calque">
    </div>`;
  // --- Calque
  html += `<div class="vfx-insp-section">
    <div class="vfx-insp-title">Calque</div>
    <label class="vfx-row"><span>Mode de fusion</span><select class="select-sm" data-vfx-field="blend">${VFX_BLEND_MODES.map((b) => `<option value="${b.value}"${b.value === layer.blendMode ? ' selected' : ''}>${escapeHtml(b.label)}</option>`).join('')}</select></label>
    <div class="vfx-row vfx-row-2">
      <label class="vfx-mini-field">Début <input type="number" data-vfx-timing="in" min="1" max="${p.frameCount}" value="${(layer.inPoint ?? 0) + 1}"></label>
      <label class="vfx-mini-field">Fin <input type="number" data-vfx-timing="out" min="1" max="${p.frameCount}" value="${(layer.outPoint ?? p.frameCount - 1) + 1}"></label>
    </div>`;
  if (isVfx) {
    html += `<label class="opt-check vfx-loop-check"><input type="checkbox" data-vfx-loop="1"${layer.loop ? ' checked' : ''}><span>Boucler sur la plage (effet en boucle)</span></label>`;
  }
  html += '</div>';
  // --- Effet VFX
  if (isVfx) {
    const params = layer.params;
    html += `<div class="vfx-insp-section">
      <div class="vfx-insp-title">Effet VFX</div>
      <label class="vfx-row"><span>Effet</span><select class="select-sm" data-vfx-field="preset">${VFX_PRESETS.map((ps) => `<option value="${ps.id}"${ps.id === layer.preset ? ' selected' : ''}>${escapeHtml(ps.name)}</option>`).join('')}</select></label>
      <div class="vfx-color-row">
        <label class="vfx-color-item" title="Couleur principale"><input type="color" data-vfx-color="colorA" value="${params.colorA}"><span class="color-value">${params.colorA.toUpperCase()}</span></label>
        <label class="vfx-color-item" title="Couleur secondaire"><input type="color" data-vfx-color="colorB" value="${params.colorB}"><span class="color-value">${params.colorB.toUpperCase()}</span></label>
        <label class="vfx-color-item" title="Couleur claire"><input type="color" data-vfx-color="colorC" value="${params.colorC}"><span class="color-value">${params.colorC.toUpperCase()}</span></label>
      </div>
      ${paramSliderHtml('intensity', 'Intensité', 0, 300, params.intensity)}
      ${paramSliderHtml('size', 'Taille', 25, 300, params.size)}
      ${paramSliderHtml('speed', 'Vitesse', 25, 300, params.speed)}
      <div class="vfx-row vfx-seed-row"><label class="vfx-mini-field">Graine <input type="number" data-vfx-param-num="seed" min="1" max="9999" value="${params.seed}"></label><button type="button" class="btn btn-ghost btn-small" data-vfx-action="reseed" title="Nouvelle graine aléatoire">${icon('refresh', 12)}<span>Mélanger</span></button></div>
      <p class="vfx-effect-desc">${escapeHtml(preset?.description || '')}</p>
    </div>`;
  } else {
    const mode = layer.static ? 'static' : 'cels';
    html += `<div class="vfx-insp-section">
      <div class="vfx-insp-title">Type de calque image</div>
      <div class="segmented vfx-seg" role="group" aria-label="Type de calque image">
        <button type="button" class="seg-btn${mode === 'static' ? ' active' : ''}" data-vfx-action="raster-mode" data-mode="static" title="Le même dessin reste affiché à toutes les images">Image fixe</button>
        <button type="button" class="seg-btn${mode === 'cels' ? ' active' : ''}" data-vfx-action="raster-mode" data-mode="cels" title="Chaque image possède son propre dessin (animation image par image)">Image par image</button>
      </div>
      <p class="vfx-effect-desc">${layer.static ? 'Calque fixe : il reste visible sur toute sa plage.' : 'Calque dessin : peignez avec le pinceau sur chaque image. Activez la pelure d’onion pour voir les images voisines.'}</p>
    </div>`;
  }
  // --- Transformation
  html += `<div class="vfx-insp-section">
    <div class="vfx-insp-title">Transformation <span class="vfx-kf-count">${kfCount ? `${kfCount} image${kfCount > 1 ? 's' : ''} clé${kfCount > 1 ? 's' : ''}` : 'non animé'}</span></div>`;
  for (const ch of TRANSFORM_CHANNELS) {
    const attrs = channelInputAttrs(ch);
    const val = displayChannelValue(ch, tr[ch]);
    const kf = kfButtonState(layer, ch, p.currentFrame);
    html += `<div class="vfx-channel-row">
      <span class="vfx-channel-name">${CHANNEL_LABELS[ch]}</span>
      <input type="number" class="vfx-num-input" data-vfx-channel="${ch}" min="${attrs.min}" max="${attrs.max}" step="${attrs.step}" value="${val}" aria-label="${CHANNEL_LABELS[ch]}">
      <span class="vfx-channel-unit">${attrs.unit}</span>
      <button type="button" class="kf-btn ${kf.cls}" data-vfx-kf-toggle="${ch}" title="${kf.title}" aria-pressed="${kf.pressed}" aria-label="Image clé ${CHANNEL_LABELS[ch]}">${icon('diamond', 11)}</button>
    </div>`;
  }
  html += '<p class="panel-help">Le losange ◆ pose ou retire une image clé à l’image courante. Un canal animé s’interpole entre ses images clés (courbe réglable dans la chronologie).</p>';
  html += '</div></div>';
  return html;
}

function paramSliderHtml(key, label, min, max, value) {
  return `<label class="vfx-slider-row"><span class="vfx-slider-label">${label}</span><input type="range" data-vfx-param="${key}" min="${min}" max="${max}" step="1" value="${Math.round(value)}"><output>${Math.round(value)}</output></label>`;
}

function renderTopPanel() {
  if (!els.topBody) return;
  stopRobloxPreview();
  const p = currentProject();
  if (ui.tab === 'roblox' && getVfxFlavor() === 'roblox') {
    const projectId = p ? p.id : null;
    if (ui.roblox.lastRenderedProject !== projectId) {
      ui.roblox.lastRenderedProject = projectId;
      els.topBody.scrollTop = 0;
    }
    els.topBody.innerHTML = robloxPanelHtml(p);
    if (p) startRobloxPreview(p);
    return;
  }
  if (ui.tab === 'roblox') ui.tab = 'presets';
  if (ui.tab === 'presets') {
    els.topBody.innerHTML = presetsHtml();
    return;
  }
  if (!p) {
    els.topBody.innerHTML = '<p class="panel-empty">Aucun projet ouvert. Créez un projet VFX pour commencer.</p>';
    return;
  }
  const layer = p.activeLayer;
  if (!layer) {
    els.topBody.innerHTML = '<p class="panel-empty">Aucun calque : ajoutez un effet VFX ou un calque image.</p>';
    return;
  }
  els.topBody.innerHTML = inspectorHtml(p, layer);
}

function updateInspectorValues() {
  const p = currentProject();
  if (!p || ui.tab !== 'inspect' || !els.topBody) return;
  const layer = p.activeLayer;
  if (!layer) return;
  const tr = evaluateTransform(layer, p.currentFrame);
  els.topBody.querySelectorAll('[data-vfx-channel]').forEach((input) => {
    if (document.activeElement === input) return;
    const ch = input.dataset.vfxChannel;
    input.value = String(displayChannelValue(ch, tr[ch]));
  });
  els.topBody.querySelectorAll('[data-vfx-kf-toggle]').forEach((btn) => {
    const ch = btn.dataset.vfxKfToggle;
    const kf = kfButtonState(layer, ch, p.currentFrame);
    btn.classList.remove('on-key', 'on-track');
    if (kf.cls) btn.classList.add(kf.cls);
    btn.title = kf.title;
    btn.setAttribute('aria-pressed', String(kf.pressed));
  });
}

function onTopBodyClick(evt) {
  const p = currentProject();
  const rbxControl = evt.target.closest('[data-rbx-action], [data-rbx-grid]');
  if (rbxControl) { handleRobloxPanelClick(rbxControl); return; }
  const presetCard = evt.target.closest('[data-vfx-preset]');
  if (presetCard) {
    addVfxLayerFromPreset(presetCard.dataset.vfxPreset, { paletteId: ui.palette });
    return;
  }
  const paletteChip = evt.target.closest('[data-vfx-palette]');
  if (paletteChip) {
    const pal = getPalette(paletteChip.dataset.vfxPalette);
    ui.palette = pal.id;
    const layer = p?.activeLayer;
    if (layer && layer.type === 'vfx' && !layer.locked) {
      layer.params = { ...layer.params, colorA: pal.colors[0], colorB: pal.colors[1], colorC: pal.colors[2] };
      bumpLayerRev(layer);
      commit('Palette « ' + pal.name + ' »');
    } else {
      renderTopPanel();
    }
    return;
  }
  const actionEl = evt.target.closest('[data-vfx-action]');
  if (actionEl && p) {
    const layer = p.activeLayer;
    if (!layer) return;
    const action = actionEl.dataset.vfxAction;
    if (action === 'reseed') {
      layer.params = { ...layer.params, seed: 1 + Math.floor(Math.random() * 9998) };
      bumpLayerRev(layer);
      commit('Nouvelle graine');
    } else if (action === 'raster-mode') {
      switchRasterMode(layer, actionEl.dataset.mode);
    }
    return;
  }
  const toggle = evt.target.closest('[data-vfx-kf-toggle]');
  if (toggle && p) {
    const layer = p.activeLayer;
    if (!layer) return;
    toggleKeyframeAt(layer, toggle.dataset.vfxKfToggle, p.currentFrame);
    commit('Image clé');
  }
}

function onTopBodyInput(evt) {
  const t = evt.target;
  const p = currentProject();
  const layer = p?.activeLayer;
  if (!p || !layer || layer.type !== 'vfx') return;
  if (t.matches('[data-vfx-param]')) {
    const key = t.dataset.vfxParam;
    const value = Number(t.value);
    if (!Number.isFinite(value)) return;
    layer.params = { ...layer.params, [key]: value };
    bumpLayerRev(layer);
    ui.liveParam = true;
    const out = t.parentElement?.querySelector('output');
    if (out) out.textContent = String(Math.round(value));
    renderCanvasOnly();
  } else if (t.matches('[data-vfx-color]')) {
    const key = t.dataset.vfxColor;
    layer.params = { ...layer.params, [key]: t.value };
    bumpLayerRev(layer);
    ui.liveParam = true;
    const val = t.parentElement?.querySelector('.color-value');
    if (val) val.textContent = t.value.toUpperCase();
    renderCanvasOnly();
  }
}

function onTopBodyChange(evt) {
  const t = evt.target;
  const p = currentProject();
  if (!p) return;
  if (t.matches('[data-rbx-mode], [data-rbx-sheet]')) {
    const prefs = ensureRobloxPrefs(p);
    if (t.matches('[data-rbx-mode]')) prefs.mode = t.value;
    else prefs.sheetSize = Number(t.value) || 1024;
    renderTopPanel();
    return;
  }
  const layer = p.activeLayer;
  if (!layer) return;
  if (t.matches('[data-vfx-param], [data-vfx-color]')) {
    if (ui.liveParam) {
      ui.liveParam = false;
      commit(t.matches('[data-vfx-color]') ? 'Couleur de l’effet' : 'Paramètres de l’effet');
    }
    return;
  }
  if (t.matches('[data-vfx-param-num]')) {
    const key = t.dataset.vfxParamNum;
    const value = Number(t.value);
    if (!Number.isFinite(value)) return;
    layer.params = { ...layer.params, [key]: value };
    bumpLayerRev(layer);
    commit('Paramètres de l’effet');
    return;
  }
  if (t.matches('[data-vfx-channel]')) {
    const ch = t.dataset.vfxChannel;
    let value = Number(t.value);
    if (!Number.isFinite(value)) { updateInspectorValues(); return; }
    if (ch === 'scale' || ch === 'opacity') value = value / 100;
    const before = evaluateTransform(layer, p.currentFrame)[ch];
    if (Math.abs(before - value) < 1e-6) { updateInspectorValues(); return; }
    setChannelValueAtFrame(layer, ch, p.currentFrame, value);
    commit('Transformer le calque');
    return;
  }
  if (t.matches('[data-vfx-timing]')) {
    const v = Math.round(Number(t.value));
    if (!Number.isFinite(v)) return;
    if (t.dataset.vfxTiming === 'in') layer.inPoint = clamp(v - 1, 0, layer.outPoint ?? p.frameCount - 1);
    else layer.outPoint = clamp(v - 1, layer.inPoint ?? 0, p.frameCount - 1);
    commit('Plage du calque');
    return;
  }
  if (t.matches('[data-vfx-loop]')) {
    layer.loop = t.checked;
    commit('Boucle du calque');
    return;
  }
  if (t.matches('[data-vfx-field]')) {
    const field = t.dataset.vfxField;
    if (field === 'name') {
      const clean = t.value.trim();
      if (clean && clean !== layer.name) { layer.name = clean.slice(0, 80); commit('Renommer le calque'); }
      else t.value = layer.name;
    } else if (field === 'blend') {
      layer.blendMode = VFX_BLEND_MODES.some((b) => b.value === t.value) ? t.value : 'source-over';
      commit('Mode de fusion');
    } else if (field === 'preset') {
      const next = getPreset(t.value);
      if (!next) return;
      layer.preset = next.id;
      const baseParams = defaultVfxParams(next.id, null);
      layer.params = normalizeVfxParams({
        ...baseParams,
        colorA: layer.params.colorA, colorB: layer.params.colorB, colorC: layer.params.colorC,
        seed: layer.params.seed
      });
      layer.loop = next.ambient;
      bumpLayerRev(layer);
      commit('Changer d’effet');
    }
  }
}

// ---------------------------------------------------------------------------
// Panneau des calques VFX
// ---------------------------------------------------------------------------
function renderLayersPanel() {
  const p = currentProject();
  if (!els.layerList) return;
  if (els.layerCount) els.layerCount.textContent = p ? String(p.layers.length) : '0';
  if (!p) {
    els.layerList.innerHTML = '<p class="panel-empty">Aucun projet VFX.</p>';
    els.layerActions.innerHTML = '';
    return;
  }
  const prevScroll = els.layerList.scrollTop;
  let html = '';
  for (let i = p.layers.length - 1; i >= 0; i--) {
    const layer = p.layers[i];
    const isActive = layer.id === p.activeLayerId;
    const tr = evaluateTransform(layer, p.currentFrame);
    let thumbUrl = '';
    try { thumbUrl = renderLayerThumbnail(layer, p, p.currentFrame).toDataURL('image/png'); } catch { thumbUrl = ''; }
    const kfCount = layerKeyframeFrames(layer).length;
    const meta = `${layerTypeLabel(layer)} · ${blendLabel(layer.blendMode)} · ${Math.round((tr.opacity ?? 1) * 100)} %${kfCount ? ` · ${icon('diamond', 9)} ${kfCount}` : ''}`;
    html += `<div class="vfx-layer-row${isActive ? ' active' : ''}${layer.visible ? '' : ' hidden-layer'}" data-vfx-layer="${escapeHtml(layer.id)}" role="option" aria-selected="${isActive}">
      <button type="button" class="vfx-icon-btn vfx-layer-eye" data-vfx-layer-op="toggle-visible" title="${layer.visible ? 'Masquer le calque' : 'Afficher le calque'}" aria-label="${layer.visible ? 'Masquer' : 'Afficher'} le calque" aria-pressed="${layer.visible}">${icon(layer.visible ? 'eye' : 'eyeOff', 15)}</button>
      <button type="button" class="vfx-layer-thumb" data-vfx-layer-op="select" title="Sélectionner ${escapeHtml(layer.name)}"><img alt="" src="${thumbUrl}"></button>
      <div class="vfx-layer-info">
        <div class="vfx-layer-name" data-vfx-layer-name title="Double-cliquez pour renommer">${escapeHtml(layer.name)}</div>
        <div class="vfx-layer-meta">${meta}</div>
      </div>
    </div>`;
  }
  els.layerList.innerHTML = html || '<p class="panel-empty">Aucun calque. Ajoutez un effet VFX ou un calque image.</p>';
  els.layerList.scrollTop = prevScroll;
  const idx = p.layers.findIndex((l) => l.id === p.activeLayerId);
  const hasLayer = idx >= 0;
  const btns = [
    { action: 'add-vfx', icon: 'sparkles', title: 'Ajouter un calque VFX (effets)' },
    { action: 'add-image', icon: 'image', title: 'Ajouter une image (fichier)' },
    { action: 'add-drawing', icon: 'brush', title: 'Nouveau calque dessin (image par image)' },
    { action: 'duplicate', icon: 'copy', title: 'Dupliquer le calque', disabled: !hasLayer },
    { action: 'up', icon: 'up', title: 'Monter le calque', disabled: !hasLayer || idx >= p.layers.length - 1 },
    { action: 'down', icon: 'down', title: 'Descendre le calque', disabled: !hasLayer || idx <= 0 },
    { action: 'delete', icon: 'trash', title: 'Supprimer le calque', disabled: !hasLayer || p.layers.length <= 1, danger: true }
  ];
  els.layerActions.innerHTML = btns.map((b) => `<button type="button" class="icon-btn${b.danger ? ' icon-btn-danger' : ''}" data-vfx-layer-action="${b.action}" title="${b.title}" aria-label="${b.title}"${b.disabled ? ' disabled' : ''}>${icon(b.icon, 16)}</button>`).join('');
}

function onLayerListClick(evt) {
  const row = evt.target.closest('[data-vfx-layer]');
  if (!row) return;
  const p = currentProject();
  if (!p) return;
  const id = row.dataset.vfxLayer;
  const op = evt.target.closest('[data-vfx-layer-op]');
  if (op?.dataset.vfxLayerOp === 'toggle-visible') { toggleLayerVisible(id); return; }
  if (evt.target.closest('.vfx-layer-name')) return;
  selectLayer(id);
}

function onLayerListDblClick(evt) {
  const p = currentProject();
  if (!p) return;
  const thumb = evt.target.closest('.vfx-layer-thumb');
  if (thumb) {
    const row = thumb.closest('[data-vfx-layer]');
    if (row) { selectLayer(row.dataset.vfxLayer); ui.tab = 'inspect'; renderTopTabs(); renderTopPanel(); }
    return;
  }
  const nameEl = evt.target.closest('.vfx-layer-name');
  if (!nameEl) return;
  const row = nameEl.closest('[data-vfx-layer]');
  const layer = p.layers.find((l) => l.id === row?.dataset.vfxLayer);
  if (!row || !layer) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'vfx-layer-name-input';
  input.value = layer.name;
  input.maxLength = 80;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    const value = input.value.trim();
    if (save && value && value !== layer.name) { layer.name = value.slice(0, 80); commit('Renommer le calque'); }
    else renderLayersPanel();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
  input.addEventListener('dblclick', (e) => e.stopPropagation());
}

function selectLayer(id) {
  const p = currentProject();
  if (!p || !p.layers.some((l) => l.id === id)) return;
  p.activeLayerId = id;
  p.selectedKeyframe = null;
  vfxStore.refresh('select-layer');
}

function toggleLayerVisible(id) {
  const p = currentProject();
  const layer = p?.layers.find((l) => l.id === id);
  if (!layer) return;
  layer.visible = !layer.visible;
  commit(layer.visible ? 'Afficher le calque' : 'Masquer le calque');
}

function nextVfxLayerName(p, prefix) {
  let max = 0;
  for (const l of p.layers) {
    const m = new RegExp('^' + prefix + ' (\\d+)$').exec(l.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `${prefix} ${max + 1}`;
}

// ---------------------------------------------------------------------------
// Actions sur les calques
// ---------------------------------------------------------------------------
export function addVfxLayerFromPreset(presetId, { paletteId = null } = {}) {
  const preset = getPreset(presetId);
  if (!preset) return null;
  let p = currentProject();
  if (!p) {
    p = createVfxProject({ name: 'Sans titre', width: 960, height: 540, fps: 24, frameCount: 48, templateId: 'empty' });
  }
  const layer = createVfxLayer({
    name: preset.name,
    preset: preset.id,
    params: defaultVfxParams(preset.id, paletteId || ui.palette || preset.palette),
    inPoint: 0,
    outPoint: p.frameCount - 1,
    loop: preset.ambient
  });
  actions.insertAboveActive(p, layer);
  p.activeLayerId = layer.id;
  p.selectedKeyframe = null;
  commit(`Ajouter « ${preset.name} »`);
  toast(`Effet « ${preset.name} » ajouté.`, 'success');
  return layer;
}

export function addDrawingLayer() {
  const p = currentProject();
  if (!p) { openNewVfxProjectDialog(); return null; }
  const layer = createRasterLayer({ name: nextVfxLayerName(p, 'Dessin'), staticLayer: false, cels: {}, outPoint: p.frameCount - 1 });
  actions.insertAboveActive(p, layer);
  p.activeLayerId = layer.id;
  p.selectedKeyframe = null;
  setTool('brush');
  commit('Nouveau calque dessin');
  toast('Calque dessin ajouté : peignez sur la toile, chaque image a son propre dessin. Activez « Pelure » pour voir les images voisines.', 'info', 4200);
  return layer;
}

export function duplicateActiveLayer() {
  const p = currentProject();
  const layer = p?.activeLayer;
  if (!p || !layer) return null;
  const copy = cloneLayerDeep(layer);
  copy.id = 'layer_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  copy.name = layer.name + ' copie';
  copy.rev = 1;
  actions.insertAboveActive(p, copy);
  p.activeLayerId = copy.id;
  p.selectedKeyframe = null;
  commit('Dupliquer le calque');
  return copy;
}

function cloneLayerDeep(layer) {
  // Copie indépendante pour les pixels (cloneVfxLayer partage volontairement les canevas pour l’historique).
  const copy = cloneVfxLayer(layer);
  if (layer.type === 'raster') {
    if (layer.static) copy.canvas = cloneCanvas(layer.canvas);
    else {
      copy.cels = {};
      for (const [f, c] of Object.entries(layer.cels || {})) copy.cels[f] = c ? cloneCanvas(c) : c;
    }
  }
  return copy;
}

export function deleteActiveLayer() {
  const p = currentProject();
  if (!p) return false;
  const idx = p.layers.findIndex((l) => l.id === p.activeLayerId);
  if (idx < 0) return false;
  if (p.layers.length === 1) { toast('Un projet conserve toujours au moins un calque.', 'info'); return false; }
  p.layers.splice(idx, 1);
  p.activeLayerId = p.layers[Math.min(idx, p.layers.length - 1)].id;
  p.selectedKeyframe = null;
  commit('Supprimer le calque');
  return true;
}

export function moveActiveLayer(direction) {
  const p = currentProject();
  if (!p) return false;
  const idx = p.layers.findIndex((l) => l.id === p.activeLayerId);
  const target = idx + (direction > 0 ? 1 : -1);
  if (idx < 0 || target < 0 || target >= p.layers.length) return false;
  [p.layers[idx], p.layers[target]] = [p.layers[target], p.layers[idx]];
  commit(direction > 0 ? 'Monter le calque' : 'Descendre le calque');
  return true;
}

export function renameActiveLayer() {
  const nameEl = els.layerList?.querySelector('.vfx-layer-row.active .vfx-layer-name');
  nameEl?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
}

function switchRasterMode(layer, mode) {
  const p = currentProject();
  if (!p || layer.type !== 'raster') return;
  if (mode === 'cels' && layer.static) {
    layer.cels = { [p.currentFrame]: layer.canvas ? cloneCanvas(layer.canvas) : createCanvas(p.width, p.height) };
    layer.canvas = null;
    layer.static = false;
  } else if (mode === 'static' && !layer.static) {
    const current = layer.cels?.[p.currentFrame] || Object.values(layer.cels || {})[0];
    layer.canvas = current ? cloneCanvas(current) : createCanvas(p.width, p.height);
    layer.static = true;
    layer.cels = null;
  } else return;
  commit('Mode du calque');
  toast(layer.static ? 'Calque fixe : le dessin s’affiche à toutes les images.' : 'Image par image : chaque image possède son propre dessin.', 'info');
}

export function showPresetsTab() {
  ui.tab = 'presets';
  renderTopTabs();
  renderTopPanel();
}

function handleLayerAction(action) {
  if (action === 'add-vfx') { showPresetsTab(); return; }
  if (action === 'add-image') { els['vfx-file-image'].click(); return; }
  if (action === 'add-drawing') { addDrawingLayer(); return; }
  if (action === 'duplicate') { duplicateActiveLayer(); return; }
  if (action === 'up') { moveActiveLayer(1); return; }
  if (action === 'down') { moveActiveLayer(-1); return; }
  if (action === 'delete') { deleteActiveLayer(); }
}

// ---------------------------------------------------------------------------
// Historique, fichiers et commandes
// ---------------------------------------------------------------------------
export function undo() {
  const p = currentProject();
  if (!p) return false;
  const label = p.undo();
  if (label === null) { toast('Rien à annuler.', 'info'); return false; }
  invalidateVfxCache();
  vfxStore.refresh('history');
  return true;
}

export function redo() {
  const p = currentProject();
  if (!p) return false;
  const label = p.redo();
  if (label === null) { toast('Rien à rétablir.', 'info'); return false; }
  invalidateVfxCache();
  vfxStore.refresh('history');
  return true;
}

export function addKeyframeAll() {
  const p = currentProject();
  const layer = p?.activeLayer;
  if (!p || !layer) return false;
  const frame = p.currentFrame;
  const tr = evaluateTransform(layer, frame);
  for (const ch of TRANSFORM_CHANNELS) setKeyframe(layer, ch, frame, tr[ch]);
  p.selectedKeyframe = null;
  commit('Image clé');
  toast(`Image clé posée à l’image ${frame + 1}.`, 'success', 1500);
  return true;
}

export function deleteSelectedKeyframe() {
  const p = currentProject();
  const sel = p?.selectedKeyframe;
  if (!p || !sel) return false;
  const layer = p.layers.find((l) => l.id === sel.layerId);
  if (!layer || !removeKeyframe(layer, sel.channel, sel.frame)) return false;
  p.selectedKeyframe = null;
  commit('Supprimer l’image clé');
  return true;
}

export function saveProject() {
  const p = currentProject();
  if (!p) return;
  const blob = new Blob([serializeVfxProject(p)], { type: 'application/json' });
  downloadBlob(blob, sanitizeFilename(p.projectName || baseName(p.name), 'projet') + '.vfx');
  p.dirty = false;
  vfxStore.refresh('save');
  toast('Projet VFX enregistré au format .vfx', 'success');
}

export function closeProject(id = vfxStore.activeId) {
  stopPlayback();
  vfxStore.closeProject(id);
}

export function openExportDialog() {
  const p = currentProject();
  if (!p) { toast('Aucun projet VFX à exporter.', 'info'); return; }
  if (getVfxFlavor() === 'roblox') {
    const prefs = ensureRobloxPrefs(p);
    openVfxExportDialog(p, { grid: prefs.grid, sheetSize: prefs.sheetSize, mode: prefs.mode, startRandom: prefs.startRandom });
    return;
  }
  openVfxExportDialog(p);
}

export function openNewProjectDialog() {
  openNewVfxProjectDialog();
}

export function getProject() {
  return currentProject();
}

// Renvoie l’image composée du projet vers l’éditeur d’images (nouveau document).
export function sendFrameToImageEditor() {
  const p = currentProject();
  if (!p) { toast('Aucun projet VFX ouvert.', 'info'); return null; }
  const canvas = renderProjectToCanvas(p, p.currentFrame);
  const label = `${p.projectName || 'VFX'} — image ${p.currentFrame + 1}`;
  const layer = actions.makeLayer({ name: `VFX · image ${p.currentFrame + 1}`, canvas });
  const doc = new DocumentSession({ name: label + '.atelier', width: p.width, height: p.height, layers: [layer], projectName: label });
  store.addDoc(doc);
  bus.emit('app:switch-mode', 'image');
  toast('Image envoyée dans l’éditeur d’images.', 'success');
  return doc;
}

export function getPresetMenuItems() {
  const items = [];
  let lastFamily = null;
  for (const preset of VFX_PRESETS) {
    if (lastFamily && preset.family !== lastFamily) items.push({ separator: true });
    lastFamily = preset.family;
    items.push({ label: `Ajouter : ${preset.name}`, action: () => addVfxLayerFromPreset(preset.id) });
  }
  return items;
}

// ---------------------------------------------------------------------------
// Clavier
// ---------------------------------------------------------------------------
export function handleKeyDown(evt) {
  const p = currentProject();
  if (evt.code === 'Space') {
    // Appui bref sans glisser = lecture / pause ; maintenir + glisser = déplacer la vue.
    if (!evt.repeat) { setSpaceHeld(true); ui.spaceTap = true; }
    return true;
  }
  const mod = evt.ctrlKey || evt.metaKey;
  if (mod) {
    const k = evt.key.toLowerCase();
    if (k === 'z' && !evt.shiftKey) { undo(); return true; }
    if ((k === 'z' && evt.shiftKey) || k === 'y') { redo(); return true; }
    if (k === 'n') { openNewVfxProjectDialog(); return true; }
    if (k === 'o') { els['vfx-file-open']?.click(); return true; }
    if (k === 's') { saveProject(); return true; }
    if (k === 'e' && evt.shiftKey) { openExportDialog(); return true; }
    if (k === 'd') { duplicateActiveLayer(); return true; }
    if (k === '0') { zoomFit(); return true; }
    if (k === '1') { zoomTo100(); return true; }
    if (k === '+' || k === '=') { zoomIn(); return true; }
    if (k === '-') { zoomOut(); return true; }
    if (k === 'w') { if (p) closeProject(); return true; }
    return false;
  }
  if (evt.key === 'Escape') {
    if (ui.playing) { pause(); return true; }
    return false;
  }
  if (evt.key === 'Home') { gotoFrame(0); return true; }
  if (evt.key === 'End') { gotoFrame(-1); return true; }
  if (evt.key === 'Delete' || evt.key === 'Backspace') {
    if (deleteSelectedKeyframe()) return true;
    return false;
  }
  if (evt.key === 'F2') { renameActiveLayer(); return true; }
  if (evt.key === ',') { stepFrame(-1); return true; }
  if (evt.key === '.') { stepFrame(1); return true; }
  if (evt.key === 'ArrowLeft') { stepFrame(-1); return true; }
  if (evt.key === 'ArrowRight') { stepFrame(1); return true; }
  if (evt.key === 'k' || evt.key === 'K') { addKeyframeAll(); return true; }
  if (evt.key === 'o' || evt.key === 'O') { toggleOnion(); return true; }
  if (evt.key === 'p' || evt.key === 'P') { togglePlay(); return true; }
  if (evt.key.length === 1) {
    const tool = VFX_TOOLS.find((t) => t.shortcut.toUpperCase() === evt.key.toUpperCase());
    if (tool) { setTool(tool.id); return true; }
  }
  return false;
}

export function handleKeyUp(evt) {
  if (evt.code === 'Space') {
    setSpaceHeld(false);
    if (ui.spaceTap) {
      ui.spaceTap = false;
      if (!ui.hidden) togglePlay();
    }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// VFX Roblox : panneau latéral, aperçu animé, ponts IA et textures
// ---------------------------------------------------------------------------
function ensureRobloxPrefs(p) {
  const bag = ui.roblox;
  const projectId = p ? p.id : null;
  if (bag.projectId !== projectId) {
    bag.projectId = projectId;
    bag.grid = p ? gridForFrameCount(p.frameCount) : '4x4';
    bag.sheetSize = 1024;
    bag.mode = 'oneshot';
    bag.startRandom = false;
  }
  if (!bag.grid) bag.grid = p ? gridForFrameCount(p.frameCount) : '4x4';
  if (!ROBLOX_SHEET_SIZES.includes(bag.sheetSize)) bag.sheetSize = 1024;
  if (!ROBLOX_FLIPBOOK_MODES.some((m) => m.id === bag.mode)) bag.mode = 'oneshot';
  return bag;
}

function stopRobloxPreview() {
  if (ui.roblox.previewTimer) {
    clearInterval(ui.roblox.previewTimer);
    ui.roblox.previewTimer = 0;
  }
}

function robloxPanelHtml(p) {
  if (!p) {
    return `<div class="rbx-panel"><p class="panel-empty">Aucun flipbook Roblox ouvert. Créez un projet avec une grille 2×2, 4×4 ou 8×8 pour préparer un flipbook.</p>
      <div class="rbx-actions">
        <button type="button" class="btn btn-primary btn-small" data-rbx-action="new">${icon('plus', 14)}<span>Nouveau flipbook Roblox</span></button>
        <button type="button" class="btn btn-ghost btn-small" data-rbx-action="textures">${icon('grid', 14)}<span>Textures Roblox…</span></button>
        <button type="button" class="btn btn-ghost btn-small" data-rbx-action="ai">${icon('sparkles', 14)}<span>Générer une texture IA…</span></button>
      </div>
    </div>`;
  }
  const prefs = ensureRobloxPrefs(p);
  const plan = planRobloxFlipbook({ grid: prefs.grid, sheetSize: prefs.sheetSize, frameCount: p.frameCount });
  return `<div class="rbx-panel">
    <div class="rbx-preview-wrap"><canvas class="rbx-preview" id="rbx-preview" width="128" height="128" aria-label="Aperçu animé du flipbook"></canvas><span class="vfx-pill">Roblox</span></div>
    <div class="rbx-meta" id="rbx-meta">${plan.cells} images · grille ${plan.cols} × ${plan.rows} · case ${plan.cellWidth} px</div>
    <div class="field"><span>Grille du flipbook</span>
      <div class="segmented rbx-grid-pick" role="group" aria-label="Grille Roblox">${ROBLOX_GRIDS.map((g) => `<button type="button" class="seg-btn${g.id === prefs.grid ? ' active' : ''}" data-rbx-grid="${g.id}" aria-pressed="${g.id === prefs.grid}" title="${g.imagesLabel} — ${g.description}">${g.label}</button>`).join('')}</div>
    </div>
    <div class="rbx-field-row">
      <label class="field"><span>Mode Roblox</span><select data-rbx-mode title="${escapeHtml(getRobloxFlipbookMode(prefs.mode).detail)}">${ROBLOX_FLIPBOOK_MODES.map((m) => `<option value="${m.id}"${m.id === prefs.mode ? ' selected' : ''}>${m.label}</option>`).join('')}</select></label>
      <label class="field"><span>Feuille</span><select data-rbx-sheet>${ROBLOX_SHEET_SIZES.map((s) => `<option value="${s}"${s === prefs.sheetSize ? ' selected' : ''}>${s} px</option>`).join('')}</select></label>
    </div>
    <p class="panel-help" id="rbx-mode-help">${escapeHtml(getRobloxFlipbookMode(prefs.mode).detail)}</p>
    <div class="rbx-actions rbx-actions-main">
      <button type="button" class="btn btn-primary btn-small" data-rbx-action="export">${icon('download', 14)}<span>Exporter le flipbook…</span></button>
      <button type="button" class="btn btn-ghost btn-small" data-rbx-action="textures">${icon('grid', 14)}<span>Textures Roblox…</span></button>
      <button type="button" class="btn btn-ghost btn-small" data-rbx-action="ai">${icon('sparkles', 14)}<span>Générer une texture IA…</span></button>
    </div>
    <p class="panel-help">PNG ${plan.sheetSize} × ${plan.sheetSize} px + script Luau (<code>ParticleEmitter</code>, 30 i/s max).</p>
  </div>`;
}

function startRobloxPreview(p) {
  stopRobloxPreview();
  const canvas = document.getElementById('rbx-preview');
  if (!canvas || !p) return;
  const prefs = ensureRobloxPrefs(p);
  const plan = planRobloxFlipbook({ grid: prefs.grid, sheetSize: prefs.sheetSize, frameCount: p.frameCount });
  const size = 128;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  let cell = 0;
  let dir = 1;
  const draw = () => {
    let index;
    if (prefs.mode === 'random') index = Math.floor(Math.random() * plan.cells);
    else if (prefs.mode === 'oneshot' && cell >= plan.cells) index = plan.cells - 1;
    else index = clamp(cell, 0, plan.cells - 1);
    const frame = mapCellToFrame(index, plan.cells, p.frameCount);
    const rendered = renderProjectToCanvas(p, frame, { scale: size / Math.max(p.width, p.height) });
    ctx.clearRect(0, 0, size, size);
    const dw = Math.min(size, rendered.width);
    const dh = Math.min(size, rendered.height);
    ctx.drawImage(rendered, (size - dw) / 2, (size - dh) / 2, dw, dh);
    if (prefs.mode === 'pingpong') {
      if (cell >= plan.cells - 1) dir = -1;
      else if (cell <= 0) dir = 1;
      cell += dir;
    } else if (prefs.mode === 'oneshot') {
      cell = (cell + 1) % (plan.cells + 4);
    } else if (prefs.mode === 'loop') {
      cell = (cell + 1) % plan.cells;
    }
  };
  draw();
  ui.roblox.previewTimer = setInterval(() => {
    if (ui.tab !== 'roblox' || !document.getElementById('rbx-preview')) { stopRobloxPreview(); return; }
    draw();
  }, Math.max(33, 1000 / Math.min(30, p.fps)));
}

function handleRobloxPanelClick(btn) {
  const p = currentProject();
  const prefs = ensureRobloxPrefs(p);
  if (btn.dataset.rbxGrid) {
    prefs.grid = btn.dataset.rbxGrid;
    renderTopPanel();
    return;
  }
  const action = btn.dataset.rbxAction;
  if (action === 'new') { openNewVfxProjectDialog({ flavor: 'roblox' }); return; }
  if (action === 'export') { openExportDialog(); return; }
  if (action === 'textures') { openRobloxTexturesDialog(); return; }
  if (action === 'ai') { openRobloxAiDialog(); }
}

// Ajoute une image (texture IA, texture Roblox, PNG) comme calque image centré dans le projet actif.
// Sans projet ouvert, un projet VFX est créé à partir de l'image.
export function addImageCanvasToProject(canvas, name = 'Image IA') {
  if (!canvas) return null;
  const label = String(name || 'Image IA').slice(0, 80);
  const p = currentProject();
  if (!p) {
    const project = projectFromCanvas(canvas, { name: label, layerName: label });
    vfxStore.addProject(project);
    toast(`Projet VFX créé depuis « ${label} ». `, 'success');
    return project;
  }
  const scale = Math.min(1, p.width / canvas.width, p.height / canvas.height);
  const dw = canvas.width * scale;
  const dh = canvas.height * scale;
  const c = createCanvas(p.width, p.height);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, (p.width - dw) / 2, (p.height - dh) / 2, dw, dh);
  const layer = createRasterLayer({ name: label, canvas: c, staticLayer: true, outPoint: p.frameCount - 1 });
  actions.insertAboveActive(p, layer);
  p.activeLayerId = layer.id;
  commit(`Ajouter « ${layer.name} »`);
  toast(`« ${layer.name} » ajoutée comme calque image.`, 'success');
  return layer;
}

export function openRobloxTexturesDialog() {
  openRobloxTexturesModal({ onAddToProject: addImageCanvasToProject });
}

export function openRobloxAiDialog() {
  openAiGenerateDialog({
    context: getVfxFlavor() === 'roblox' ? 'roblox' : 'vfx',
    onUse: (canvas, meta) => addImageCanvasToProject(canvas, meta.name)
  });
}

export function openAiSettings() {
  openAiSettingsDialog();
}
