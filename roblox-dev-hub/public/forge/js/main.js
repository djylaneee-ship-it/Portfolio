import { store, DocumentSession } from './store.js';
import { bus } from './bus.js';
import * as actions from './actions.js';
import { initRender, renderMain, fitView } from './render.js';
import {
  initTools, refreshTools, setActiveTool, activateToolByShortcut, setSpaceHeld, cancelInteraction,
  swapColors, getForeground, adjustActiveBrushSize, applyCrop, nudgeActiveLayer, getActiveToolId
} from './tools.js';
import { initPanels, updateUndoRedo as refreshUndoRedoUI } from './panels.js';
import { getMode, setModeState, isVfxMode, normalizeMode } from './mode.js';
import { openModeHub } from './vfx/dialogs.js';
import { openAiGenerateDialog, openAiSettingsDialog, updateAiIndicator } from './ai/dialogs.js';
import {
  openNewDocumentDialog, openImageSizeDialog, openFilterDialog, openExportDialog, openTextDialog,
  openShortcutsDialog, openAboutDialog, openExtensionsManager, openExtensionDocsDialog
} from './dialogs.js';
import { openLayerStyleDialog } from './layerstyle.js';
import { pluginRegistry, initPlugins, getPluginApi, installExtensionSource, downloadTemplate, reloadPlugins } from './plugins.js';
import { createSampleLayers } from './sample.js';
import { isModalOpen, toast, $, $$, escapeHtml } from './ui.js';
import { icon, logoSvg } from './icons.js';
import { readFileAsText, baseName } from './core.js';
import { APP_NAME, APP_VERSION } from './constants.js';

let openMenuId = null;

const MENU_DEFS = [
  {
    id: 'fichier', label: 'Fichier',
    items: () => {
      const doc = store.doc;
      return [
        { label: 'Nouveau document…', shortcut: 'Ctrl+N', action: openNewDocumentDialog },
        { label: 'Ouvrir une image…', shortcut: 'Ctrl+O', action: () => $('#file-open').click() },
        { label: 'Ouvrir un projet .atelier…', action: () => $('#file-project').click() },
        { label: 'Importer comme calque…', action: () => $('#file-import').click(), enabled: Boolean(doc) },
        { label: 'Générer une image avec l’IA…', action: () => openAiGenerateDialog({ context: 'image' }) },
        { label: 'Connecter Claude / ChatGPT…', action: () => openAiSettingsDialog() },
        { separator: true },
        { label: 'Envoyer le calque actif vers VFX Studio', action: () => actions.sendToVfxStudio('layer'), enabled: Boolean(doc) },
        { label: 'Envoyer l’image vers VFX Studio', action: () => actions.sendToVfxStudio('document'), enabled: Boolean(doc) },
        { label: 'Changer de mode (accueil)…', action: () => openModeHub() },
        { separator: true },
        { label: 'Enregistrer le projet (.atelier)', shortcut: 'Ctrl+S', action: () => actions.saveProject(), enabled: Boolean(doc) },
        { label: 'Exporter…', shortcut: 'Ctrl+Maj+E', action: openExportDialog, enabled: Boolean(doc) },
        { separator: true },
        { label: 'Fermer l’onglet', shortcut: 'Ctrl+W', action: () => store.closeDoc(), enabled: Boolean(doc) }
      ];
    }
  },
  {
    id: 'edition', label: 'Édition',
    items: () => {
      const doc = store.doc;
      const canUndo = Boolean(doc && doc.historyIndex > 0);
      const canRedo = Boolean(doc && doc.historyIndex < doc.history.length - 1);
      return [
        { label: canUndo ? `Annuler : ${doc.history[doc.historyIndex].label}` : 'Annuler', shortcut: 'Ctrl+Z', action: () => actions.undo(), enabled: canUndo },
        { label: canRedo ? `Rétablir : ${doc.history[doc.historyIndex + 1].label}` : 'Rétablir', shortcut: 'Ctrl+Maj+Z', action: () => actions.redo(), enabled: canRedo },
        { separator: true },
        { label: 'Tout sélectionner', shortcut: 'Ctrl+A', action: () => actions.selectAll(), enabled: Boolean(doc) },
        { label: 'Désélectionner', shortcut: 'Ctrl+D', action: () => actions.deselect(), enabled: Boolean(doc?.selection) },
        { label: 'Inverser la sélection', shortcut: 'Ctrl+Maj+I', action: () => actions.invertSelection(), enabled: Boolean(doc) },
        { separator: true },
        { label: 'Remplir avec la couleur d’avant-plan', shortcut: 'Alt+Retour arr.', action: () => actions.fillWithColor(getForeground()), enabled: Boolean(doc) },
        { label: 'Effacer', shortcut: 'Suppr', action: () => actions.clearSelectedPixels(), enabled: Boolean(doc) },
        { separator: true },
        { label: 'Copier (sélection ou calque actif)', shortcut: 'Ctrl+C', action: () => actions.copyPixels(), enabled: Boolean(doc) },
        { label: 'Coller en nouveau calque', shortcut: 'Ctrl+V', action: () => actions.pastePixels(), enabled: Boolean(doc && actions.hasPixelsClipboard()) }
      ];
    }
  },
  {
    id: 'image', label: 'Image',
    items: () => {
      const doc = store.doc;
      const b = doc?.selectionBounds;
      return [
        { label: 'Redimensionner l’image…', action: openImageSizeDialog, enabled: Boolean(doc) },
        { label: 'Recadrer sur la sélection', action: () => { if (doc && b) actions.cropDocument(doc, b, 'Recadrer sur la sélection'); }, enabled: Boolean(doc && b) },
        { separator: true },
        { label: 'Rotation 90° horaire', action: () => actions.rotateDocument(store.doc, 90), enabled: Boolean(doc) },
        { label: 'Rotation 90° anti-horaire', action: () => actions.rotateDocument(store.doc, -90), enabled: Boolean(doc) },
        { label: 'Rotation 180°', action: () => actions.rotateDocument(store.doc, 180), enabled: Boolean(doc) },
        { separator: true },
        { label: 'Miroir horizontal', action: () => actions.flipDocument(store.doc, true), enabled: Boolean(doc) },
        { label: 'Miroir vertical', action: () => actions.flipDocument(store.doc, false), enabled: Boolean(doc) },
        { separator: true },
        { label: 'Aplatir l’image', action: () => actions.flattenImage(), enabled: Boolean(doc) }
      ];
    }
  },
  {
    id: 'calque', label: 'Calque',
    items: () => {
      const doc = store.doc;
      const idx = doc ? doc.layers.findIndex((l) => l.id === doc.activeLayerId) : -1;
      return [
        { label: 'Nouveau calque', shortcut: 'Ctrl+Maj+N', action: () => actions.addEmptyLayer(), enabled: Boolean(doc) },
        { label: 'Dupliquer le calque', action: () => actions.duplicateLayer(), enabled: Boolean(doc) },
        { label: 'Supprimer le calque', action: () => actions.deleteLayer(), enabled: Boolean(doc && doc.layers.length > 1) },
        { separator: true },
        { label: 'Fusionner vers le bas', shortcut: 'Ctrl+E', action: () => actions.mergeDown(), enabled: Boolean(doc && idx > 0) },
        { label: 'Aplatir l’image', action: () => actions.flattenImage(), enabled: Boolean(doc) },
        { separator: true },
        { label: 'Monter le calque', action: () => actions.moveLayer(1), enabled: Boolean(doc && idx < doc.layers.length - 1) },
        { label: 'Descendre le calque', action: () => actions.moveLayer(-1), enabled: Boolean(doc && idx > 0) },
        { separator: true },
        { label: 'Renommer le calque', shortcut: 'F2', action: startRenameActiveLayer, enabled: Boolean(doc) },
        { separator: true },
        { label: 'Style de calque…', shortcut: 'F7', action: () => openLayerStyleDialog(), enabled: Boolean(doc) },
        { label: 'Copier le style', action: () => actions.copyLayerStyle(), enabled: Boolean(doc?.activeLayer?.style) },
        { label: 'Coller le style', action: () => actions.pasteLayerStyle(), enabled: Boolean(doc && actions.hasStyleClipboard()) },
        { label: 'Effacer le style', action: () => actions.clearLayerStyle(), enabled: Boolean(doc?.activeLayer?.style) },
        { label: 'Pixelliser le style', action: () => actions.rasterizeLayerStyle(), enabled: Boolean(doc?.activeLayer?.style) }
      ];
    }
  },
  {
    id: 'selection', label: 'Sélection',
    items: () => {
      const doc = store.doc;
      return [
        { label: 'Tout sélectionner', shortcut: 'Ctrl+A', action: () => actions.selectAll(), enabled: Boolean(doc) },
        { label: 'Désélectionner', shortcut: 'Ctrl+D', action: () => actions.deselect(), enabled: Boolean(doc?.selection) },
        { label: 'Inverser la sélection', shortcut: 'Ctrl+Maj+I', action: () => actions.invertSelection(), enabled: Boolean(doc) }
      ];
    }
  },
  {
    id: 'filtre', label: 'Filtre',
    items: () => {
      const doc = store.doc;
      const disabled = !doc;
      return [
        { label: 'Niveaux…', action: () => openFilterDialog('levels'), enabled: !disabled },
        { separator: true },
        { label: 'Luminosité / Contraste…', action: () => openFilterDialog('brightness'), enabled: !disabled },
        { label: 'Teinte / Saturation…', action: () => openFilterDialog('huesat'), enabled: !disabled },
        { separator: true },
        { label: 'Flou gaussien…', action: () => openFilterDialog('blur'), enabled: !disabled },
        { label: 'Netteté', action: () => actions.filterSharpen(), enabled: !disabled },
        { label: 'Pixellisation…', action: () => openFilterDialog('pixelate'), enabled: !disabled },
        { label: 'Bruit…', action: () => openFilterDialog('noise'), enabled: !disabled },
        { label: 'Vignette…', action: () => openFilterDialog('vignette'), enabled: !disabled },
        { separator: true },
        { label: 'Inverser les couleurs', shortcut: 'Ctrl+I', action: () => actions.filterInvert(), enabled: !disabled },
        { label: 'Niveaux de gris', action: () => actions.filterGrayscale(), enabled: !disabled },
        { label: 'Sépia', action: () => actions.filterSepia(), enabled: !disabled },
        { label: 'Noir et blanc', action: () => actions.filterThreshold(), enabled: !disabled }
      ];
    }
  },
  {
    id: 'vfx', label: 'VFX',
    items: () => {
      const doc = store.doc;
      const disabled = !doc;
      return [
        { label: 'Halo lumineux (bloom)…', action: () => openFilterDialog('vfxBloom'), enabled: !disabled },
        { label: 'Contour néon…', action: () => openFilterDialog('vfxNeon'), enabled: !disabled },
        { label: 'Aura énergétique…', action: () => openFilterDialog('vfxAura'), enabled: !disabled },
        { label: 'Glitch chromatique…', action: () => openFilterDialog('vfxGlitch'), enabled: !disabled },
        { label: 'Flou radial (vitesse)…', action: () => openFilterDialog('vfxRadial'), enabled: !disabled },
        { label: 'Étincelles…', action: () => openFilterDialog('vfxSparkles'), enabled: !disabled },
        { separator: true },
        { label: 'Envoyer le calque actif vers VFX Studio', action: () => actions.sendToVfxStudio('layer'), enabled: Boolean(doc) },
        { label: 'Envoyer l’image vers VFX Studio', action: () => actions.sendToVfxStudio('document'), enabled: Boolean(doc) }
      ];
    }
  },
  {
    id: 'affichage', label: 'Affichage',
    items: () => {
      const doc = store.doc;
      return [
        { label: 'Zoom avant', shortcut: 'Ctrl++', action: () => actions.zoomIn(), enabled: Boolean(doc) },
        { label: 'Zoom arrière', shortcut: 'Ctrl+−', action: () => actions.zoomOut(), enabled: Boolean(doc) },
        { label: 'Taille réelle (100 %)', shortcut: 'Ctrl+1', action: () => actions.zoomTo100(), enabled: Boolean(doc) },
        { label: 'Ajuster à l’écran', shortcut: 'Ctrl+0', action: () => { const d = store.doc; if (d) { d.view.fitted = true; fitView(d); } }, enabled: Boolean(doc) },
        { separator: true },
        { label: 'Afficher la grille', checked: Boolean(doc?.showGrid), action: () => actions.toggleGrid(), enabled: Boolean(doc) }
      ];
    }
  },
  {
    id: 'extensions', label: 'Extensions',
    items: () => [
      { label: 'Gestionnaire d’extensions…', action: openExtensionsManager },
      { label: 'Nouvelle extension…', action: () => { openExtensionsManager(); setTimeout(() => document.getElementById('ext-new')?.click(), 60); } },
      { label: 'Installer un fichier .js…', action: () => $('#ext-quick-file').click() },
      { separator: true },
      { label: 'API des extensions', action: openExtensionDocsDialog },
      { label: 'Télécharger le modèle d’extension', action: () => { downloadTemplate(); toast('Modèle téléchargé.', 'success'); } },
      { label: 'Recharger les extensions', action: async () => { await reloadPlugins(); toast('Extensions rechargées.', 'info'); } }
    ]
  },
  {
    id: 'aide', label: 'Aide',
    items: () => [
      { label: 'Raccourcis clavier', action: openShortcutsDialog },
      { label: 'À propos de The Forge', action: openAboutDialog }
    ]
  }
];

// ---------------------------------------------------------------------------
// VFX Studio : chargement paresseux et menus dédiés
// ---------------------------------------------------------------------------
let vfxApi = null;
let vfxLoadPromise = null;

async function ensureVfx() {
  if (vfxApi) return vfxApi;
  if (!vfxLoadPromise) {
    vfxLoadPromise = import('./vfx/studio.js').then((mod) => {
      mod.initVfxStudio();
      vfxApi = mod;
      if (window.__atelier) window.__atelier.vfx = mod;
      return mod;
    });
  }
  return vfxLoadPromise;
}

const VFX_MENU_DEFS = [
  {
    id: 'fichier', label: 'Fichier',
    items: () => {
      const p = vfxApi?.getProject();
      return [
        { label: 'Nouveau projet VFX…', shortcut: 'Ctrl+N', action: () => vfxApi.openNewProjectDialog() },
        { label: 'Ouvrir un projet .vfx…', shortcut: 'Ctrl+O', action: () => $('#vfx-file-open').click() },
        { label: 'Importer une image comme calque…', action: () => $('#vfx-file-image').click() },
        { label: 'Générer une texture VFX avec l’IA…', action: () => vfxApi?.openRobloxAiDialog() },
        { label: 'Connecter Claude / ChatGPT…', action: () => openAiSettingsDialog() },
        { separator: true },
        { label: 'Enregistrer le projet (.vfx)', shortcut: 'Ctrl+S', action: () => vfxApi.saveProject(), enabled: Boolean(p) },
        { label: 'Exporter…', shortcut: 'Ctrl+Maj+E', action: () => vfxApi.openExportDialog(), enabled: Boolean(p) },
        { separator: true },
        { label: 'Envoyer la frame courante vers l’éditeur d’images', action: () => vfxApi.sendFrameToImageEditor(), enabled: Boolean(p) },
        { label: 'Changer de mode (accueil)…', action: () => openModeHub() },
        { separator: true },
        { label: 'Fermer le projet', shortcut: 'Ctrl+W', action: () => vfxApi.closeProject(), enabled: Boolean(p) }
      ];
    }
  },
  {
    id: 'edition', label: 'Édition',
    items: () => {
      const p = vfxApi?.getProject();
      const canUndo = Boolean(p && p.historyIndex > 0);
      const canRedo = Boolean(p && p.historyIndex < p.history.length - 1);
      return [
        { label: canUndo ? `Annuler : ${p.history[p.historyIndex].label}` : 'Annuler', shortcut: 'Ctrl+Z', action: () => vfxApi.undo(), enabled: canUndo },
        { label: canRedo ? `Rétablir : ${p.history[p.historyIndex + 1].label}` : 'Rétablir', shortcut: 'Ctrl+Maj+Z', action: () => vfxApi.redo(), enabled: canRedo },
        { separator: true },
        { label: 'Dupliquer le calque', shortcut: 'Ctrl+D', action: () => vfxApi.duplicateActiveLayer(), enabled: Boolean(p?.activeLayer) },
        { label: 'Supprimer le calque', action: () => vfxApi.deleteActiveLayer(), enabled: Boolean(p && p.layers.length > 1) },
        { label: 'Renommer le calque', shortcut: 'F2', action: () => vfxApi.renameActiveLayer(), enabled: Boolean(p?.activeLayer) }
      ];
    }
  },
  {
    id: 'calque', label: 'Calque',
    items: () => {
      const p = vfxApi?.getProject();
      const idx = p ? p.layers.findIndex((l) => l.id === p.activeLayerId) : -1;
      return [
        { label: 'Nouveau calque VFX (effets)…', action: () => vfxApi.showPresetsTab(), enabled: Boolean(p) },
        { label: 'Nouveau calque image (fichier)…', action: () => $('#vfx-file-image').click(), enabled: Boolean(p) },
        { label: 'Nouveau calque dessin (image par image)', action: () => vfxApi.addDrawingLayer(), enabled: Boolean(p) },
        { separator: true },
        { label: 'Dupliquer le calque', action: () => vfxApi.duplicateActiveLayer(), enabled: Boolean(p?.activeLayer) },
        { label: 'Supprimer le calque', action: () => vfxApi.deleteActiveLayer(), enabled: Boolean(p?.activeLayer) },
        { separator: true },
        { label: 'Monter le calque', action: () => vfxApi.moveActiveLayer(1), enabled: Boolean(p && idx < p.layers.length - 1) },
        { label: 'Descendre le calque', action: () => vfxApi.moveActiveLayer(-1), enabled: Boolean(p && idx > 0) }
      ];
    }
  },
  {
    id: 'vfxeffets', label: 'Effets VFX',
    items: () => {
      const p = vfxApi?.getProject();
      return (vfxApi?.getPresetMenuItems() || []).map((it) => (it.separator ? it : { ...it, enabled: Boolean(p) }));
    }
  },
  {
    id: 'animation', label: 'Animation',
    items: () => {
      const p = vfxApi?.getProject();
      return [
        { label: vfxApi?.isPlaying() ? 'Pause' : 'Lecture', shortcut: 'Espace', action: () => vfxApi.togglePlay(), enabled: Boolean(p) },
        { separator: true },
        { label: 'Image précédente', shortcut: ',', action: () => vfxApi.stepFrame(-1), enabled: Boolean(p) },
        { label: 'Image suivante', shortcut: '.', action: () => vfxApi.stepFrame(1), enabled: Boolean(p) },
        { label: 'Première image', shortcut: 'Début', action: () => vfxApi.gotoFrame(0), enabled: Boolean(p) },
        { label: 'Dernière image', shortcut: 'Fin', action: () => vfxApi.gotoFrame(-1), enabled: Boolean(p) },
        { separator: true },
        { label: 'Ajouter une image clé', shortcut: 'K', action: () => vfxApi.addKeyframeAll(), enabled: Boolean(p?.activeLayer) },
        { label: 'Supprimer l’image clé sélectionnée', shortcut: 'Suppr', action: () => vfxApi.deleteSelectedKeyframe(), enabled: Boolean(p?.selectedKeyframe) },
        { separator: true },
        { label: 'Pelure d’oignon', checked: Boolean(p?.onionSkin), action: () => vfxApi.toggleOnion(), enabled: Boolean(p) }
      ];
    }
  },
  {
    id: 'affichage', label: 'Affichage',
    items: () => {
      const p = vfxApi?.getProject();
      return [
        { label: 'Zoom avant', shortcut: 'Ctrl++', action: () => vfxApi.zoomIn(), enabled: Boolean(p) },
        { label: 'Zoom arrière', shortcut: 'Ctrl+−', action: () => vfxApi.zoomOut(), enabled: Boolean(p) },
        { label: 'Taille réelle (100 %)', shortcut: 'Ctrl+1', action: () => vfxApi.zoomTo100(), enabled: Boolean(p) },
        { label: 'Ajuster à l’écran', shortcut: 'Ctrl+0', action: () => vfxApi.zoomFit(), enabled: Boolean(p) }
      ];
    }
  },
  {
    id: 'aide', label: 'Aide',
    items: () => [
      { label: 'Raccourcis clavier', action: openShortcutsDialog },
      { label: 'Changer de mode (accueil)…', action: () => openModeHub() },
      { label: 'À propos de The Forge', action: openAboutDialog }
    ]
  }
];

const ROBLOX_MENU_DEF = {
  id: 'roblox', label: 'Roblox',
  items: () => {
    const p = vfxApi?.getProject();
    return [
      { label: 'Nouveau flipbook Roblox…', action: () => vfxApi?.openNewProjectDialog() },
      { label: 'Exporter le flipbook Roblox…', shortcut: 'Ctrl+Maj+E', action: () => vfxApi?.openExportDialog(), enabled: Boolean(p) },
      { separator: true },
      { label: 'Textures Roblox…', action: () => vfxApi?.openRobloxTexturesDialog() },
      { label: 'Générer une texture avec l’IA…', action: () => vfxApi?.openRobloxAiDialog() },
      { label: 'Connecter Claude / ChatGPT…', action: () => openAiSettingsDialog() },
      { separator: true },
      { label: 'Changer de mode (accueil)…', action: () => openModeHub() }
    ];
  }
};

function getMenuDefs() {
  const mode = getMode();
  if (mode === 'vfx-roblox') {
    const out = [];
    for (const m of VFX_MENU_DEFS) {
      out.push(m);
      if (m.id === 'calque') out.push(ROBLOX_MENU_DEF);
    }
    return out;
  }
  return isVfxMode(mode) ? VFX_MENU_DEFS : MENU_DEFS;
}

function getMenuItems(menuId) {
  const def = getMenuDefs().find((m) => m.id === menuId);
  if (!def) return [];
  const items = def.items();
  if (isVfxMode()) return items;
  const extras = pluginRegistry.menus.filter((m) => m.menu === menuId);
  if (menuId === 'filtre' && pluginRegistry.filters.length) {
    if (items.length && !items[items.length - 1].separator) items.push({ separator: true });
    for (const filter of pluginRegistry.filters) {
      items.push({
        label: filter.label,
        plugin: true,
        enabled: Boolean(store.doc),
        action: () => {
          const owner = getPluginApi(filter.extId);
          if (!owner) { toast('Extension désactivée.', 'error'); return; }
          actions.applyPixelFilter(filter.label, (img) => filter.apply(img, owner));
        }
      });
    }
  }
  if (extras.length) {
    if (items.length && !items[items.length - 1].separator) items.push({ separator: true });
    for (const extra of extras) {
      const api = getPluginApi(extra.extId);
      items.push({
        label: extra.label,
        shortcut: extra.shortcut,
        enabled: extra.enabled ? extra.enabled(api) : true,
        checked: extra.checked ? extra.checked(api) : false,
        action: () => extra.action?.(api),
        plugin: true
      });
    }
  }
  return items;
}

function buildMenus() {
  const bar = document.getElementById('menu-bar');
  if (!bar) return;
  bar.innerHTML = getMenuDefs().map((m) => `<button type="button" class="menu-btn" data-menu="${m.id}" role="menuitem" aria-haspopup="true">${escapeHtml(m.label)}</button>`).join('');
}

let currentMenuItems = [];

function openMenu(menuId) {
  const dropdown = document.getElementById('menu-dropdown');
  const btn = document.querySelector(`.menu-btn[data-menu="${menuId}"]`);
  if (!dropdown || !btn) return;
  openMenuId = menuId;
  document.querySelectorAll('.menu-btn').forEach((b) => b.classList.toggle('open', b.dataset.menu === menuId));
  currentMenuItems = getMenuItems(menuId);
  let html = '';
  currentMenuItems.forEach((item, index) => {
    if (item.separator) { html += '<div class="menu-sep" role="separator"></div>'; return; }
    html += `<button type="button" class="menu-item${item.plugin ? ' menu-item-plugin' : ''}" data-menu-index="${index}" role="menuitem"${item.enabled === false ? ' disabled' : ''}>
      <span class="menu-check">${item.checked ? icon('check', 13) : ''}</span>
      <span class="menu-label">${escapeHtml(item.label)}</span>
      ${item.shortcut ? `<span class="menu-shortcut">${escapeHtml(item.shortcut)}</span>` : ''}
    </button>`;
  });
  dropdown.innerHTML = html;
  dropdown.hidden = false;
  const rect = btn.getBoundingClientRect();
  dropdown.style.left = rect.left + 'px';
  dropdown.style.top = (rect.bottom + 4) + 'px';
  const drect = dropdown.getBoundingClientRect();
  if (drect.right > window.innerWidth - 8) {
    dropdown.style.left = Math.max(8, window.innerWidth - drect.width - 8) + 'px';
  }
  if (drect.bottom > window.innerHeight - 8) {
    dropdown.style.top = Math.max(8, rect.top - drect.height - 4) + 'px';
  }
}

function closeMenu() {
  openMenuId = null;
  const dropdown = document.getElementById('menu-dropdown');
  if (dropdown) dropdown.hidden = true;
  document.querySelectorAll('.menu-btn').forEach((b) => b.classList.remove('open'));
}

function initMenus() {
  buildMenus();
  const bar = document.getElementById('menu-bar');
  const dropdown = document.getElementById('menu-dropdown');
  bar.addEventListener('click', (evt) => {
    const btn = evt.target.closest('.menu-btn');
    if (!btn) return;
    if (openMenuId === btn.dataset.menu) closeMenu();
    else openMenu(btn.dataset.menu);
  });
  bar.addEventListener('mouseover', (evt) => {
    if (!openMenuId) return;
    const btn = evt.target.closest('.menu-btn');
    if (btn && btn.dataset.menu !== openMenuId) openMenu(btn.dataset.menu);
  });
  dropdown.addEventListener('click', (evt) => {
    const itemBtn = evt.target.closest('[data-menu-index]');
    if (!itemBtn || itemBtn.disabled) return;
    const item = currentMenuItems[Number(itemBtn.dataset.menuIndex)];
    closeMenu();
    try {
      item?.action?.();
    } catch (err) {
      console.error('[The Forge] action de menu en erreur', err);
      toast('Action impossible : ' + (err.message || 'erreur inconnue'), 'error');
    }
  });
  document.addEventListener('pointerdown', (evt) => {
    if (!openMenuId) return;
    if (evt.target.closest('#menu-dropdown') || evt.target.closest('#menu-bar')) return;
    closeMenu();
  });
}

function startRenameActiveLayer() {
  if (isVfxMode()) { vfxApi?.renameActiveLayer(); return; }
  const nameEl = document.querySelector('.layer-row.active .layer-name');
  nameEl?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
}

// ---------------------------------------------------------------------------
// Mode de travail : éditeur d’images ou VFX Studio
// ---------------------------------------------------------------------------
function updateTitle() {
  const mode = getMode();
  if (isVfxMode(mode)) {
    const p = vfxApi?.getProject();
    const studio = mode === 'vfx-roblox' ? 'VFX Roblox' : 'VFX Studio';
    document.title = p ? `${p.name}${p.dirty ? ' •' : ''} — ${studio} — The Forge` : `${studio} — The Forge`;
    return;
  }
  const doc = store.doc;
  document.title = doc ? `${doc.name}${doc.dirty ? ' •' : ''} — The Forge` : 'The Forge — éditeur d’images';
}

let modeSwitching = false;
async function setMode(mode) {
  const target = normalizeMode(mode);
  const targetShell = isVfxMode(target) ? 'vfx' : 'image';
  const targetFlavor = target === 'vfx-roblox' ? 'roblox' : target === 'vfx' ? 'generic' : '';
  if (modeSwitching) return;
  if (getMode() === target && document.body.dataset.mode === targetShell && (document.body.dataset.vfxFlavor || '') === targetFlavor) return;
  modeSwitching = true;
  try {
    if (isVfxMode(target)) {
      await ensureVfx();
      setModeState(target);
      document.body.dataset.mode = 'vfx';
      document.body.dataset.vfxFlavor = targetFlavor;
      closeMenu();
      buildMenus();
      renderMain();
      vfxApi.show();
    } else {
      setModeState('image');
      document.body.dataset.mode = 'image';
      document.body.dataset.vfxFlavor = '';
      closeMenu();
      buildMenus();
      vfxApi?.hide();
      refreshUndoRedoUI();
      const doc = store.doc;
      renderMain();
      if (doc && doc.view.fitted) fitView(doc);
    }
    document.querySelectorAll('.mode-btn').forEach((b) => {
      const on = b.dataset.mode === target;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    updateTitle();
  } catch (err) {
    console.error('[The Forge] changement de mode impossible', err);
    toast('Impossible de charger le VFX Studio : ' + (err.message || 'erreur inconnue'), 'error');
  } finally {
    modeSwitching = false;
  }
}

// ---------------------------------------------------------------------------
// Fichiers
// ---------------------------------------------------------------------------
async function openFilesFromInput(input) {
  const files = [...(input.files || [])];
  input.value = '';
  for (const file of files) {
    try {
      await actions.openAnyFile(file);
    } catch (err) {
      console.error('[The Forge] ouverture impossible', err);
      toast('Ouverture impossible : ' + (err.message || 'fichier illisible'), 'error');
    }
  }
}

function initFiles() {
  const fileOpen = $('#file-open');
  const fileImport = $('#file-import');
  const fileProject = $('#file-project');
  const extQuick = $('#ext-quick-file');
  fileOpen.addEventListener('change', () => openFilesFromInput(fileOpen));
  fileProject.addEventListener('change', () => openFilesFromInput(fileProject));
  fileImport.addEventListener('change', async () => {
    const file = fileImport.files?.[0];
    fileImport.value = '';
    if (!file) return;
    try {
      const layer = await actions.importImageAsLayer(file);
      if (layer) toast(`« ${layer.name} » importée comme calque.`, 'success');
    } catch (err) {
      toast('Import impossible : ' + (err.message || 'image illisible'), 'error');
    }
  });
  extQuick.addEventListener('change', async () => {
    const file = extQuick.files?.[0];
    extQuick.value = '';
    if (!file) return;
    try {
      const source = await readFileAsText(file);
      const result = await installExtensionSource(source);
      if (!result.ok) { toast('Installation impossible : ' + result.error, 'error'); return; }
      toast(`Extension « ${result.meta.name} » installée et activée.`, 'success');
    } catch (err) {
      toast('Lecture du fichier impossible.', 'error');
    }
  });
  const stage = $('#stage');
  let dragDepth = 0;
  stage.addEventListener('dragenter', (evt) => { evt.preventDefault(); dragDepth++; stage.classList.add('drag-over'); });
  stage.addEventListener('dragover', (evt) => { evt.preventDefault(); evt.dataTransfer.dropEffect = 'copy'; });
  stage.addEventListener('dragleave', (evt) => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) stage.classList.remove('drag-over'); });
  stage.addEventListener('drop', async (evt) => {
    evt.preventDefault();
    dragDepth = 0;
    stage.classList.remove('drag-over');
    const files = [...(evt.dataTransfer?.files || [])];
    for (const file of files) {
      try {
        await actions.openAnyFile(file);
        toast(`« ${baseName(file.name)} » ouvert dans un nouvel onglet.`, 'success');
      } catch (err) {
        toast('Fichier non pris en charge : ' + (err.message || file.name), 'error');
      }
    }
  });
}

// ---------------------------------------------------------------------------
// Clavier
// ---------------------------------------------------------------------------
function isTypingTarget(target) {
  if (!target || !target.tagName) return false;
  return ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable;
}

function onKeyDown(evt) {
  if (isModalOpen()) return;
  if (openMenuId && evt.key === 'Escape') { closeMenu(); evt.preventDefault(); return; }
  if (evt.key === 'Escape' && openMenuId) return;
  if (isTypingTarget(evt.target)) return;
  if (isVfxMode()) {
    if (vfxApi && vfxApi.handleKeyDown(evt)) evt.preventDefault();
    return;
  }
  const mod = evt.ctrlKey || evt.metaKey;
  if (evt.code === 'Space') {
    evt.preventDefault();
    if (openMenuId) closeMenu();
    if (!evt.repeat) setSpaceHeld(true);
    return;
  }
  if (mod) {
    const k = evt.key.toLowerCase();
    const handled = () => { evt.preventDefault(); closeMenu(); };
    if (k === 'z' && !evt.shiftKey) { handled(); actions.undo(); return; }
    if ((k === 'z' && evt.shiftKey) || k === 'y') { handled(); actions.redo(); return; }
    if (k === 'a') { handled(); actions.selectAll(); return; }
    if (k === 'd') { handled(); actions.deselect(); return; }
    if (k === 'c') { handled(); actions.copyPixels(); return; }
    if (k === 'v') { handled(); actions.pastePixels(); return; }
    if (k === 'i' && evt.shiftKey) { handled(); actions.invertSelection(); return; }
    if (k === 'i') { handled(); actions.filterInvert(); return; }
    if (k === 'n' && evt.shiftKey) { handled(); actions.addEmptyLayer(); return; }
    if (k === 'n') { handled(); openNewDocumentDialog(); return; }
    if (k === 'o') { handled(); $('#file-open').click(); return; }
    if (k === 's') { handled(); actions.saveProject(); return; }
    if (k === 'e' && evt.shiftKey) { handled(); openExportDialog(); return; }
    if (k === 'e') { handled(); actions.mergeDown(); return; }
    if (k === '0') { handled(); const d = store.doc; if (d) { d.view.fitted = true; fitView(d); } return; }
    if (k === '1') { handled(); actions.zoomTo100(); return; }
    if (k === '+' || k === '=') { handled(); actions.zoomIn(); return; }
    if (k === '-') { handled(); actions.zoomOut(); return; }
    if (k === 'w') { handled(); store.closeDoc(); return; }
    return;
  }
  if (evt.altKey) {
    if (evt.key === 'Backspace' || evt.key === 'Delete') {
      evt.preventDefault();
      actions.fillWithColor(getForeground());
    }
    return;
  }
  if (evt.key === 'Escape') {
    if (openMenuId) closeMenu();
    else if (cancelInteraction()) evt.preventDefault();
    return;
  }
  if (evt.key === 'Delete' || evt.key === 'Backspace') {
    if (store.doc) { evt.preventDefault(); actions.clearSelectedPixels(); }
    return;
  }
  if (evt.key === 'F2') { evt.preventDefault(); startRenameActiveLayer(); return; }
  if (evt.key === 'F7') { evt.preventDefault(); if (store.doc) openLayerStyleDialog(); return; }
  if (evt.key === 'Enter' && store.doc) {
    if (getActiveToolId() === 'crop') { evt.preventDefault(); applyCrop(); }
    return;
  }
  if (evt.key === '[' || evt.key === ']') {
    if (adjustActiveBrushSize(evt.key === ']' ? 1 : -1)) evt.preventDefault();
    return;
  }
  if (evt.key === 'x' || evt.key === 'X') { evt.preventDefault(); swapColors(); return; }
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(evt.key) && store.doc) {
    evt.preventDefault();
    const step = evt.shiftKey ? 10 : 1;
    const dx = evt.key === 'ArrowLeft' ? -step : evt.key === 'ArrowRight' ? step : 0;
    const dy = evt.key === 'ArrowUp' ? -step : evt.key === 'ArrowDown' ? step : 0;
    nudgeActiveLayer(dx, dy);
    return;
  }
  if (evt.key.length === 1) {
    if (activateToolByShortcut(evt.key)) evt.preventDefault();
  }
}

function onKeyUp(evt) {
  if (isVfxMode()) { vfxApi?.handleKeyUp(evt); return; }
  if (evt.code === 'Space') setSpaceHeld(false);
}

// ---------------------------------------------------------------------------
// Démarrage
// ---------------------------------------------------------------------------
async function boot() {
  if (location.protocol.startsWith('http') && !document.querySelector('link[rel="manifest"]')) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = 'manifest.webmanifest';
    document.head.appendChild(link);
  }
  initRender();
  initTools();
  initPanels();
  buildMenus();
  initMenus();
  initFiles();

  await initPlugins();
  refreshTools();

  bus.on('plugins:changed', () => {
    refreshTools();
    buildMenus();
    closeMenu();
  });

  document.body.dataset.mode = getMode() === 'image' ? 'image' : 'vfx';
  document.body.dataset.vfxFlavor = getMode() === 'vfx-roblox' ? 'roblox' : getMode() === 'vfx' ? 'generic' : '';
  $('#btn-extensions')?.addEventListener('click', openExtensionsManager);
  $('#btn-ai')?.addEventListener('click', () => openAiSettingsDialog());
  updateAiIndicator();
  $('#btn-export')?.addEventListener('click', () => {
    if (isVfxMode()) vfxApi?.openExportDialog();
    else openExportDialog();
  });
  $('#empty-new')?.addEventListener('click', openNewDocumentDialog);
  $('#empty-open')?.addEventListener('click', () => $('#file-open').click());
  $('#empty-vfx')?.addEventListener('click', () => setMode('vfx'));
  $('#empty-roblox')?.addEventListener('click', () => setMode('vfx-roblox'));
  $('#brand-home')?.addEventListener('click', () => openModeHub());
  $('#mode-switch')?.addEventListener('click', (evt) => {
    const btn = evt.target.closest('[data-mode]');
    if (btn) setMode(btn.dataset.mode);
  });
  bus.on('app:switch-mode', (mode) => { setMode(mode); });
  bus.on('app:open-hub', () => openModeHub());
  bus.on('vfx:change', updateTitle);
  bus.on('vfx:projects', updateTitle);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);

  bus.on('doc:change', (detail) => {
    const doc = store.doc;
    updateTitle();
    renderMain();
    if (!isVfxMode() && doc && doc.view.fitted) fitView(doc);
  });
  bus.on('docs:change', () => {
    updateTitle();
  });

  if (!new URLSearchParams(location.search).has('empty')) {
    const layers = createSampleLayers(1080, 720);
    const doc = new DocumentSession({ name: 'Affiche The Forge.atelier', width: 1080, height: 720, layers, projectName: 'Affiche The Forge' });
    doc.activeLayerId = layers[layers.length - 1].id;
    store.addDoc(doc);
  } else {
    renderMain();
  }
  document.body.classList.add('ready');

  // Pas de service worker dans Rovex : il prendrait toute l'app.
}

boot().catch((err) => {
  console.error('[The Forge] démarrage impossible', err);
  document.body.innerHTML = `<div style="padding:32px;color:#fff;font-family:system-ui"><h1>The Forge n’a pas pu démarrer</h1><pre>${escapeHtml(String(err?.stack || err))}</pre></div>`;
});

// Exposer quelques fonctions pour les tests et le débogage manuel.
window.__atelier = {
  store, actions, bus,
  openExtensionsManager, openExportDialog, openNewDocumentDialog, openLayerStyleDialog,
  openModeHub, setMode, vfx: null,
  ai: { openSettings: openAiSettingsDialog, openGenerate: openAiGenerateDialog }
};
