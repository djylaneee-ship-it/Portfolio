import { store } from './store.js';
import { bus } from './bus.js';
import * as actions from './actions.js';
import { BLEND_MODES, SWATCHES } from './constants.js';
import { pluginRegistry, getPluginApi, getExtensions, getEnabledExtensionCount } from './plugins.js';
import { icon } from './icons.js';
import { $, $$, toast, escapeHtml } from './ui.js';
import { maskBounds, createCanvas } from './core.js';
import { getForeground, getBackground, getRecentColors, setColor, getActiveToolId } from './tools.js';
import { openNewDocumentDialog } from './dialogs.js';
import { getMode } from './mode.js';
import { openLayerStyleDialog, presetChipsHtml, applyStylePreset, deleteStylePreset } from './layerstyle.js';
import { listEffects, hasVisibleStyle } from './layerfx.js';

let activeTopTab = 'history';
let pluginTabs = [];
let layerDragId = null;

export function initPanels() {
  renderDocTabs();
  renderTopTabs();
  renderLayersPanel();
  renderStatus();
  updateUndoRedo();

  // Onglets de documents
  $('#doc-tabs')?.addEventListener('click', (evt) => {
    const closeBtn = evt.target.closest('[data-doc-close]');
    if (closeBtn) {
      evt.stopPropagation();
      store.closeDoc(closeBtn.dataset.docClose);
      return;
    }
    const tab = evt.target.closest('[data-doc-tab]');
    if (tab) { store.setActive(tab.dataset.docTab); return; }
    if (evt.target.closest('#new-doc-tab')) bus.emit('app:open-hub');
  });
  $('#doc-tabs')?.addEventListener('dblclick', (evt) => {
    const tab = evt.target.closest('[data-doc-tab]');
    if (!tab) return;
    // Rien de spécial : double-clic = activation simple (déjà géré par le clic).
  });

  // Panneau supérieur (onglets Historique / Couleurs / extensions)
  $('#top-tabs')?.addEventListener('click', (evt) => {
    const tab = evt.target.closest('[data-top-tab]');
    if (!tab) return;
    activeTopTab = tab.dataset.topTab;
    renderTopTabs();
    renderTopPanel(true);
  });
  $('#top-panel-body')?.addEventListener('click', onTopPanelClick);

  // Panneau des calques
  $('#layer-blend')?.addEventListener('change', (evt) => {
    const doc = store.doc;
    const layer = doc?.activeLayer;
    if (!doc || !layer) return;
    layer.blendMode = evt.target.value;
    doc.commit('Mode de fusion');
    store.refresh('layers');
  });
  const opRange = $('#layer-opacity-range');
  const opNum = $('#layer-opacity-num');
  const applyOpacity = (value, commit) => {
    const doc = store.doc;
    const layer = doc?.activeLayer;
    if (!doc || !layer) return;
    const v = Math.max(0, Math.min(100, Math.round(Number(value))));
    layer.opacity = v / 100;
    if (opRange) opRange.value = String(v);
    if (opNum) opNum.value = String(v);
    if (commit) {
      doc.commit('Opacité du calque');
      store.refresh('layers');
    } else {
      const meta = document.querySelector('.layer-row.active .layer-meta');
      if (meta) meta.textContent = layerMetaText(layer);
      store.renderOnly();
    }
  };
  opRange?.addEventListener('input', (evt) => applyOpacity(evt.target.value, false));
  opRange?.addEventListener('change', (evt) => applyOpacity(evt.target.value, true));
  opNum?.addEventListener('input', (evt) => { if (evt.target.value !== '') applyOpacity(evt.target.value, false); });
  opNum?.addEventListener('change', (evt) => { if (evt.target.value !== '') applyOpacity(evt.target.value, true); });

  $('#layer-list')?.addEventListener('click', onLayerListClick);
  $('#layer-list')?.addEventListener('dblclick', onLayerListDblClick);
  $('#layer-actions')?.addEventListener('click', (evt) => {
    const btn = evt.target.closest('[data-layer-action]');
    if (!btn) return;
    const a = btn.dataset.layerAction;
    if (a === 'new') actions.addEmptyLayer();
    else if (a === 'duplicate') actions.duplicateLayer();
    else if (a === 'style') openLayerStyleDialog();
    else if (a === 'merge') actions.mergeDown();
    else if (a === 'up') actions.moveLayer(1);
    else if (a === 'down') actions.moveLayer(-1);
    else if (a === 'delete') actions.deleteLayer();
  });

  // Barre d'état : zoom
  $('#zoom-out')?.addEventListener('click', () => actions.zoomOut());
  $('#zoom-in')?.addEventListener('click', () => actions.zoomIn());
  $('#zoom-label')?.addEventListener('click', () => actions.zoomTo100());
  $('#zoom-fit')?.addEventListener('click', () => { const doc = store.doc; if (doc) { doc.view.fitted = true; import('./render.js').then((m) => m.fitView(doc)); } });

  // Haut : annuler / rétablir (selon le mode actif)
  $('#btn-undo')?.addEventListener('click', () => {
    if (getMode() === 'vfx') bus.emit('vfx:command', { name: 'undo' });
    else actions.undo();
  });
  $('#btn-redo')?.addEventListener('click', () => {
    if (getMode() === 'vfx') bus.emit('vfx:command', { name: 'redo' });
    else actions.redo();
  });

  // Réorganisation des calques par glisser-déposer
  const layerList = $('#layer-list');
  layerList?.addEventListener('dragstart', (evt) => {
    const row = evt.target.closest?.('.layer-row');
    if (!row) return;
    layerDragId = row.dataset.layerId;
    evt.dataTransfer.effectAllowed = 'move';
    try { evt.dataTransfer.setData('text/plain', layerDragId); } catch {}
    row.classList.add('dragging');
    requestAnimationFrame(() => row.classList.add('dragging'));
  });
  layerList?.addEventListener('dragover', (evt) => {
    const row = evt.target.closest?.('.layer-row');
    if (!row || !layerDragId) return;
    evt.preventDefault();
    evt.dataTransfer.dropEffect = 'move';
    const rect = row.getBoundingClientRect();
    const pos = evt.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
    layerList.querySelectorAll('.layer-row.drag-over-above, .layer-row.drag-over-below').forEach((el) => {
      if (el !== row) el.classList.remove('drag-over-above', 'drag-over-below');
    });
    row.classList.toggle('drag-over-above', pos === 'above');
    row.classList.toggle('drag-over-below', pos === 'below');
  });
  layerList?.addEventListener('dragleave', (evt) => {
    const row = evt.target.closest?.('.layer-row');
    if (row && !row.contains(evt.relatedTarget)) row.classList.remove('drag-over-above', 'drag-over-below');
  });
  layerList?.addEventListener('drop', (evt) => {
    const row = evt.target.closest?.('.layer-row');
    if (!row || !layerDragId) return;
    evt.preventDefault();
    const rect = row.getBoundingClientRect();
    const pos = evt.clientY < rect.top + rect.height / 2 ? 'above' : 'below';
    const dragId = layerDragId;
    layerDragId = null;
    actions.reorderLayer(dragId, row.dataset.layerId, pos);
  });
  layerList?.addEventListener('dragend', () => {
    layerDragId = null;
    layerList.querySelectorAll('.layer-row.dragging, .layer-row.drag-over-above, .layer-row.drag-over-below').forEach((el) => el.classList.remove('dragging', 'drag-over-above', 'drag-over-below'));
  });

  bus.on('docs:change', () => {
    renderDocTabs();
    updateUndoRedo();
  });
  bus.on('doc:change', (detail) => {
    renderDocTabs();
    updateUndoRedo();
    renderStatus();
    renderLayersPanel();
    if (!activeTopTab.startsWith('plugin|') || ['add', 'activate', 'close', 'plugin'].includes(detail?.reason)) {
      renderTopPanel(false);
    }
  });
  bus.on('view:change', () => renderStatusZoom());
  bus.on('plugins:changed', () => {
    renderTopTabs();
    if (activeTopTab.startsWith('plugin|')) {
      const still = findPluginPanel(activeTopTab);
      if (!still) activeTopTab = 'history';
    }
    renderTopPanel(true);
    updateExtBadge();
  });
  bus.on('tool:change', (detail) => {
    if (detail?.type === 'color' && activeTopTab === 'colors') renderTopPanel(true);
  });
  bus.on('styles:changed', () => {
    if (activeTopTab === 'styles') renderTopPanel(true);
  });
  window.addEventListener('resize', () => renderStatusZoom());

  updateExtBadge();
  renderTopPanel(true);
}

function updateExtBadge() {
  const badge = document.getElementById('ext-count');
  if (badge) {
    const n = getEnabledExtensionCount();
    badge.textContent = String(n);
    badge.title = `${n} extension${n > 1 ? 's' : ''} active${n > 1 ? 's' : ''}`;
  }
}

// ---------------------------------------------------------------------------
// Onglets de documents
// ---------------------------------------------------------------------------
function renderDocTabs() {
  const el = document.getElementById('doc-tabs');
  if (!el) return;
  let html = '';
  for (const doc of store.docs) {
    const active = doc.id === store.activeId;
    html += `<div class="doc-tab${active ? ' active' : ''}${doc.dirty ? ' dirty' : ''}" role="tab" aria-selected="${active}" tabindex="0" data-doc-tab="${escapeHtml(doc.id)}" title="${escapeHtml(doc.name)}">
      ${icon('image', 14)}
      <span class="doc-tab-name">${escapeHtml(doc.name)}</span>
      ${doc.dirty ? '<span class="dirty-dot" title="Modifications non enregistrées"></span>' : ''}
      <button type="button" class="doc-tab-close" data-doc-close="${escapeHtml(doc.id)}" aria-label="Fermer ${escapeHtml(doc.name)}" title="Fermer l’onglet">${icon('close', 12)}</button>
    </div>`;
  }
  html += `<button type="button" class="doc-tab-new" id="new-doc-tab" title="Nouveau document (Ctrl+N)" aria-label="Nouveau document">${icon('plus', 15)}</button>`;
  el.innerHTML = html;
}

// ---------------------------------------------------------------------------
// Panneau supérieur : historique, couleurs, panneaux d'extension
// ---------------------------------------------------------------------------
function rebuildPluginTabs() {
  pluginTabs = pluginRegistry.panels.map((panel) => ({ key: `plugin|${panel.extId}|${panel.id}`, label: panel.title, panel }));
}

function findPluginPanel(key) {
  const parts = String(key).split('|');
  return pluginRegistry.panels.find((p) => p.extId === parts[1] && p.id === parts[2]) || null;
}

function renderTopTabs() {
  rebuildPluginTabs();
  const el = document.getElementById('top-tabs');
  if (!el) return;
  if (activeTopTab.startsWith('plugin|') && !findPluginPanel(activeTopTab)) activeTopTab = 'history';
  let html = `<button type="button" class="panel-tab${activeTopTab === 'history' ? ' active' : ''}" data-top-tab="history">Historique</button>
    <button type="button" class="panel-tab${activeTopTab === 'colors' ? ' active' : ''}" data-top-tab="colors">Couleurs</button>
    <button type="button" class="panel-tab${activeTopTab === 'styles' ? ' active' : ''}" data-top-tab="styles">Styles</button>`;
  for (const tab of pluginTabs) {
    const isActive = tab.key === activeTopTab;
    html += `<button type="button" class="panel-tab panel-tab-ext${isActive ? ' active' : ''}" data-top-tab="${escapeHtml(tab.key)}" title="Panneau d’extension">${icon('puzzle', 12)}${escapeHtml(tab.label)}</button>`;
  }
  el.innerHTML = html;
}

function renderTopPanel(force) {
  const body = document.getElementById('top-panel-body');
  if (!body) return;
  if (activeTopTab === 'history') {
    renderHistoryPanel(body);
  } else if (activeTopTab === 'colors') {
    renderColorsPanel(body);
  } else if (activeTopTab === 'styles') {
    renderStylesPanel(body);
  } else if (activeTopTab.startsWith('plugin|')) {
    const panel = findPluginPanel(activeTopTab);
    if (!panel) { activeTopTab = 'history'; renderTopTabs(); renderHistoryPanel(body); return; }
    if (!body.dataset.pluginKey || body.dataset.pluginKey !== activeTopTab || force) {
      body.dataset.pluginKey = activeTopTab;
      body.innerHTML = '';
      const wrap = document.createElement('div');
      wrap.className = 'plugin-panel';
      body.append(wrap);
      try {
        const api = getPluginApi(panel.extId);
        if (api) panel.render(wrap, api);
        else wrap.innerHTML = '<p class="panel-empty">Extension désactivée.</p>';
      } catch (err) {
        console.error('[The Forge] panneau d’extension en erreur', err);
        wrap.innerHTML = '<p class="panel-empty">Le panneau de cette extension a rencontré une erreur.</p>';
      }
    }
  }
}

function renderHistoryPanel(body) {
  body.dataset.pluginKey = '';
  const doc = store.doc;
  if (!doc) { body.innerHTML = '<p class="panel-empty">Aucun document ouvert.</p>'; return; }
  let html = '<div class="history-list" role="list">';
  for (let i = 0; i < doc.history.length; i++) {
    const entry = doc.history[i];
    const current = i === doc.historyIndex;
    html += `<button type="button" class="history-row${current ? ' active' : ''}${i > doc.historyIndex ? ' future' : ''}" data-history-index="${i}" role="listitem">
      <span class="history-dot"></span>
      <span class="history-index">${String(i).padStart(2, '0')}</span>
      <span class="history-label">${escapeHtml(entry.label)}</span>
    </button>`;
  }
  html += '</div>';
  body.innerHTML = html;
  requestAnimationFrame(() => {
    const active = body.querySelector('.history-row.active');
    active?.scrollIntoView({ block: 'nearest' });
  });
}

function renderColorsPanel(body) {
  body.dataset.pluginKey = '';
  const fg = getForeground();
  const bg = getBackground();
  const recent = getRecentColors();
  let html = `
    <div class="colors-panel">
      <div class="active-colors">
        <div class="active-color-card"><span class="active-color-chip" style="background:${fg}"></span><div><small>Avant-plan</small><strong>${fg.toUpperCase()}</strong></div></div>
        <div class="active-color-card"><span class="active-color-chip" style="background:${bg}"></span><div><small>Arrière-plan</small><strong>${bg.toUpperCase()}</strong></div></div>
      </div>
      <p class="panel-help">Clic : avant-plan · Clic droit : arrière-plan</p>`;
  if (recent.length) {
    html += '<div class="swatch-title">Récentes</div><div class="swatch-row">';
    for (const c of recent) html += `<button type="button" class="swatch swatch-recent" style="background:${c}" data-swatch="${c}" title="${c}"></button>`;
    html += '</div>';
  }
  html += '<div class="swatch-groups">';
  for (const group of SWATCHES) {
    html += `<div class="swatch-group"><div class="swatch-title">${escapeHtml(group.name)}</div><div class="swatch-row">`;
    for (const c of group.colors) html += `<button type="button" class="swatch" style="background:${c}" data-swatch="${c}" title="${c}"></button>`;
    html += '</div></div>';
  }
  html += '</div></div>';
  body.innerHTML = html;
}

function renderStylesPanel(body) {
  body.dataset.pluginKey = '';
  const doc = store.doc;
  const hasStyle = Boolean(doc?.activeLayer?.style);
  body.innerHTML = `
    <div class="styles-panel">
      <div class="styles-actions">
        <button type="button" class="btn btn-ghost btn-small" data-style-action="edit"${doc ? '' : ' disabled'}>${icon('fx', 14)}<span>Modifier le style…</span></button>
        <button type="button" class="btn btn-ghost btn-small" data-style-action="clear"${hasStyle ? '' : ' disabled'}>Effacer</button>
      </div>
      <div class="style-grid">${presetChipsHtml()}</div>
      <p class="panel-help">Un clic applique le style au calque actif. Enregistrez les vôtres depuis « Style de calque ».</p>
    </div>`;
}

function onTopPanelClick(evt) {
  const styleDelete = evt.target.closest('[data-style-delete]');
  if (styleDelete) { deleteStylePreset(styleDelete.dataset.styleDelete); return; }
  const stylePreset = evt.target.closest('[data-style-preset]');
  if (stylePreset) {
    if (!store.doc) { toast('Ouvrez un document pour appliquer un style.', 'info'); return; }
    applyStylePreset(stylePreset.dataset.stylePreset);
    return;
  }
  const styleAction = evt.target.closest('[data-style-action]');
  if (styleAction) {
    if (styleAction.dataset.styleAction === 'edit') openLayerStyleDialog();
    else actions.clearLayerStyle();
    return;
  }
  const historyRow = evt.target.closest('[data-history-index]');
  if (historyRow) {
    const doc = store.doc;
    if (!doc) return;
    const idx = Number(historyRow.dataset.historyIndex);
    if (doc.jumpTo(idx)) store.refresh('history');
    return;
  }
  const swatch = evt.target.closest('[data-swatch]');
  if (swatch) {
    setColor('fg', swatch.dataset.swatch);
  }
}
document.addEventListener('contextmenu', (evt) => {
  const swatch = evt.target.closest?.('[data-swatch]');
  if (!swatch) return;
  evt.preventDefault();
  setColor('bg', swatch.dataset.swatch);
});

// ---------------------------------------------------------------------------
// Panneau des calques
// ---------------------------------------------------------------------------
function layerMetaText(layer) {
  const blend = BLEND_MODES.find((b) => b.value === layer.blendMode)?.label || 'Normal';
  const fill = layer.style && layer.style.fill < 1 ? ` · fond ${Math.round(layer.style.fill * 100)} %` : '';
  return `${blend} · ${Math.round(layer.opacity * 100)} %${fill}`;
}

function layerEffectsHtml(layer, isActive) {
  const effects = listEffects(layer.style);
  if (!effects.length) return '';
  return `<div class="layer-fx-list${isActive ? ' active' : ''}" data-fx-layer="${escapeHtml(layer.id)}">${effects.map((fx) => `<div class="layer-fx-row${fx.enabled ? '' : ' off'}">
      <button type="button" class="layer-icon-btn" data-fx-toggle="${fx.kind}" title="${fx.enabled ? 'Masquer' : 'Afficher'} l’effet" aria-label="${fx.enabled ? 'Masquer' : 'Afficher'} l’effet ${escapeHtml(fx.label)}" aria-pressed="${fx.enabled}">${icon(fx.enabled ? 'eye' : 'eyeOff', 12)}</button>
      <button type="button" class="layer-fx-name" data-fx-open="${fx.kind}" title="Modifier cet effet">${escapeHtml(fx.label)}</button>
    </div>`).join('')}</div>`;
}

function makeThumbnail(layer, doc) {
  const tw = 84, th = 60;
  const c = createCanvas(tw, th);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const scale = Math.min(tw / doc.width, th / doc.height);
  const dw = doc.width * scale, dh = doc.height * scale;
  ctx.drawImage(layer.canvas, (tw - dw) / 2, (th - dh) / 2, dw, dh);
  return c.toDataURL('image/png');
}

function renderLayersPanel() {
  const doc = store.doc;
  const listEl = document.getElementById('layer-list');
  const propsEl = document.getElementById('layer-props');
  const actionsEl = document.getElementById('layer-actions');
  const countEl = document.getElementById('layer-count');
  if (!listEl || !propsEl) return;
  if (countEl) countEl.textContent = doc ? String(doc.layers.length) : '0';
  if (!doc) {
    listEl.innerHTML = '<p class="panel-empty">Aucun document ouvert.</p>';
    propsEl.innerHTML = '';
    actionsEl.innerHTML = '';
    return;
  }
  const active = doc.activeLayer;
  const blend = active?.blendMode || 'source-over';
  const opacity = Math.round((active?.opacity ?? 1) * 100);
  propsEl.innerHTML = `
    <select id="layer-blend" class="select-sm" aria-label="Mode de fusion">${BLEND_MODES.map((b) => `<option value="${b.value}"${b.value === blend ? ' selected' : ''}>${b.label}</option>`).join('')}</select>
    <label class="opacity-control" title="Opacité du calque">
      <span>Opacité</span>
      <input type="range" id="layer-opacity-range" min="0" max="100" step="1" value="${opacity}" aria-label="Opacité">
      <input type="number" id="layer-opacity-num" min="0" max="100" step="1" value="${opacity}" aria-label="Opacité en pourcentage">
      <span class="opt-unit">%</span>
    </label>`;
  // Les écouteurs sur les contrôles recréés sont réattribués ici.
  bindLayerProps();

  const prevScroll = listEl.scrollTop;
  let html = '';
  for (let i = doc.layers.length - 1; i >= 0; i--) {
    const layer = doc.layers[i];
    const isActive = layer.id === doc.activeLayerId;
    html += `<div class="layer-row${isActive ? ' active' : ''}${layer.visible ? '' : ' hidden-layer'}" data-layer-id="${escapeHtml(layer.id)}" role="option" aria-selected="${isActive}" draggable="true" title="Glissez pour réordonner les calques">
      <button type="button" class="layer-icon-btn layer-eye" data-layer-action="toggle-visible" title="${layer.visible ? 'Masquer le calque' : 'Afficher le calque'}" aria-label="${layer.visible ? 'Masquer' : 'Afficher'} le calque" aria-pressed="${layer.visible}">${icon(layer.visible ? 'eye' : 'eyeOff', 15)}</button>
      <button type="button" class="layer-thumb" data-layer-action="select" title="Sélectionner ${escapeHtml(layer.name)}"><img alt="" src="${makeThumbnail(layer, doc)}"></button>
      <div class="layer-info">
        <div class="layer-name" data-layer-name title="Double-cliquez pour renommer">${escapeHtml(layer.name)}</div>
        <div class="layer-meta">${escapeHtml(layerMetaText(layer))}${layer.meta?.type === 'text' ? ' · texte' : ''}</div>
      </div>
      ${layer.style ? `<button type="button" class="layer-icon-btn layer-fx${hasVisibleStyle(layer.style) ? ' active' : ''}" data-layer-action="style" title="Modifier le style de calque" aria-label="Modifier le style de calque">${icon('fx', 14)}</button>` : ''}
      <button type="button" class="layer-icon-btn layer-lock${layer.locked ? ' active' : ''}" data-layer-action="toggle-lock" title="${layer.locked ? 'Déverrouiller le calque' : 'Verrouiller le calque'}" aria-label="${layer.locked ? 'Déverrouiller' : 'Verrouiller'} le calque" aria-pressed="${layer.locked}">${icon(layer.locked ? 'lock' : 'unlock', 14)}</button>
    </div>${layerEffectsHtml(layer, isActive)}`;
  }
  listEl.innerHTML = html || '<p class="panel-empty">Aucun calque.</p>';
  listEl.scrollTop = prevScroll;

  const idx = doc.layers.findIndex((l) => l.id === doc.activeLayerId);
  const btns = [
    { action: 'new', icon: 'plus', title: 'Nouveau calque (Ctrl+Maj+N)' },
    { action: 'duplicate', icon: 'copy', title: 'Dupliquer le calque' },
    { action: 'style', icon: 'fx', title: 'Style de calque (effets)' },
    { action: 'merge', icon: 'merge', title: 'Fusionner vers le bas (Ctrl+E)', disabled: idx <= 0 },
    { action: 'up', icon: 'up', title: 'Monter le calque', disabled: idx >= doc.layers.length - 1 },
    { action: 'down', icon: 'down', title: 'Descendre le calque', disabled: idx <= 0 },
    { action: 'delete', icon: 'trash', title: 'Supprimer le calque', disabled: doc.layers.length <= 1, danger: true }
  ];
  actionsEl.innerHTML = btns.map((b) => `<button type="button" class="icon-btn${b.danger ? ' icon-btn-danger' : ''}" data-layer-action="${b.action}" title="${b.title}" aria-label="${b.title}"${b.disabled ? ' disabled' : ''}>${icon(b.icon, 16)}</button>`).join('');
}

function bindLayerProps() {
  const blendEl = document.getElementById('layer-blend');
  const range = document.getElementById('layer-opacity-range');
  const num = document.getElementById('layer-opacity-num');
  if (blendEl) {
    blendEl.onchange = (evt) => {
      const doc = store.doc;
      const layer = doc?.activeLayer;
      if (!doc || !layer) return;
      layer.blendMode = evt.target.value;
      doc.commit('Mode de fusion');
      store.refresh('layers');
    };
  }
  const apply = (value, commit) => {
    const doc = store.doc;
    const layer = doc?.activeLayer;
    if (!doc || !layer) return;
    const v = Math.max(0, Math.min(100, Math.round(Number(value))));
    if (!Number.isFinite(v)) return;
    layer.opacity = v / 100;
    if (range) range.value = String(v);
    if (num) num.value = String(v);
    const meta = document.querySelector('.layer-row.active .layer-meta');
    if (meta) meta.textContent = layerMetaText(layer);
    if (commit) {
      doc.commit('Opacité du calque');
      store.refresh('layers');
    } else store.renderOnly();
  };
  if (range) {
    range.oninput = (evt) => apply(evt.target.value, false);
    range.onchange = (evt) => apply(evt.target.value, true);
  }
  if (num) {
    num.oninput = (evt) => { if (evt.target.value !== '') apply(evt.target.value, false); };
    num.onchange = (evt) => { if (evt.target.value !== '') apply(evt.target.value, true); };
  }
}

function onLayerListClick(evt) {
  const fxList = evt.target.closest('.layer-fx-list');
  if (fxList) {
    const layerId = fxList.dataset.fxLayer;
    const toggle = evt.target.closest('[data-fx-toggle]');
    const open = evt.target.closest('[data-fx-open]');
    if (toggle) actions.toggleLayerEffect(layerId, toggle.dataset.fxToggle);
    else if (open) {
      actions.selectLayer(layerId);
      openLayerStyleDialog({ kind: open.dataset.fxOpen });
    }
    return;
  }
  const row = evt.target.closest('.layer-row');
  if (!row) return;
  const doc = store.doc;
  if (!doc) return;
  const id = row.dataset.layerId;
  const btn = evt.target.closest('[data-layer-action]');
  const action = btn?.dataset.layerAction;
  if (action === 'style') { actions.selectLayer(id); openLayerStyleDialog(); return; }
  if (action === 'toggle-visible') { actions.toggleLayerVisibility(id); return; }
  if (action === 'toggle-lock') { actions.toggleLayerLock(id); return; }
  if (evt.target.closest('.layer-name')) return;
  actions.selectLayer(id);
}

function onLayerListDblClick(evt) {
  // Double-clic sur la vignette : ouvre le style du calque.
  const thumb = evt.target.closest('.layer-thumb');
  if (thumb) {
    const thumbRow = thumb.closest('.layer-row');
    if (thumbRow) { actions.selectLayer(thumbRow.dataset.layerId); openLayerStyleDialog(); }
    return;
  }
  const nameEl = evt.target.closest('.layer-name');
  if (!nameEl) return;
  const row = nameEl.closest('.layer-row');
  const doc = store.doc;
  const layer = doc?.layers.find((l) => l.id === row?.dataset.layerId);
  if (!row || !doc || !layer) return;
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'layer-name-input';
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
    if (save && value && value !== layer.name) actions.renameLayer(layer.id, value);
    else renderLayersPanel();
  };
  input.addEventListener('keydown', (evt) => {
    evt.stopPropagation();
    if (evt.key === 'Enter') { evt.preventDefault(); finish(true); }
    else if (evt.key === 'Escape') { evt.preventDefault(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (evt) => evt.stopPropagation());
  input.addEventListener('dblclick', (evt) => evt.stopPropagation());
}

// ---------------------------------------------------------------------------
// Barre d'état
// ---------------------------------------------------------------------------
function renderStatus() {
  renderStatusZoom();
  const info = document.getElementById('status-info');
  if (!info) return;
  const doc = store.doc;
  if (!doc) {
    info.innerHTML = '<span class="status-chip">Aucun document</span>';
    return;
  }
  const parts = [`<span class="status-strong">${doc.width} × ${doc.height} px</span>`];
  parts.push(`<span class="status-sep">·</span><span>Calque : ${escapeHtml(doc.activeLayer?.name || '—')}${doc.activeLayer?.locked ? ' (verrouillé)' : ''}</span>`);
  if (doc.selection) {
    const b = maskBounds(doc.selection, doc.width, doc.height);
    if (b) parts.push(`<span class="status-sep">·</span><span class="status-selection">Sélection ${b.width} × ${b.height} px</span>`);
  }
  if (doc.showGrid) parts.push('<span class="status-sep">·</span><span>Grille</span>');
  info.innerHTML = parts.join(' ');
}

function renderStatusZoom() {
  const doc = store.doc;
  const label = document.getElementById('zoom-label');
  if (label) label.textContent = doc ? `${Math.round(doc.view.zoom * 100)} %` : '—';
}

export function updateUndoRedo() {
  if (getMode() === 'vfx') return;
  const doc = store.doc;
  const undoBtn = document.getElementById('btn-undo');
  const redoBtn = document.getElementById('btn-redo');
  const canUndo = Boolean(doc && doc.historyIndex > 0);
  const canRedo = Boolean(doc && doc.historyIndex < doc.history.length - 1);
  if (undoBtn) {
    undoBtn.disabled = !canUndo;
    undoBtn.title = canUndo ? `Annuler : ${doc.history[doc.historyIndex].label} (Ctrl+Z)` : 'Annuler (Ctrl+Z)';
  }
  if (redoBtn) {
    redoBtn.disabled = !canRedo;
    redoBtn.title = canRedo ? `Rétablir : ${doc.history[doc.historyIndex + 1].label} (Ctrl+Maj+Z)` : 'Rétablir (Ctrl+Maj+Z)';
  }
}

export function getActiveTopTab() { return activeTopTab; }
