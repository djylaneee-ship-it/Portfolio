// Dialogues du VFX Studio : accueil (choix du mode), nouveau projet et export.
import { openModal, toast, escapeHtml } from '../ui.js';
import { icon } from '../icons.js';
import { clamp, formatBytes, downloadBlob, sanitizeFilename, createCanvas } from '../core.js';
import { bus } from '../bus.js';
import { openNewDocumentDialog } from '../dialogs.js';
import { getVfxFlavor } from '../mode.js';
import { VfxProject, vfxStore } from './store.js';
import { VFX_TEMPLATES, buildTemplateLayers, getPalette } from './presets.js';
import { renderProjectToCanvas } from './render.js';
import { exportVfxGif, exportVfxSpriteSheet, exportVfxPngSequence, exportVfxWebm, exportVfxFramePng } from './export.js';
import {
  ROBLOX_GRIDS, ROBLOX_TEMPLATES, buildRobloxProjectPlan, buildRobloxTemplateLayers, getRobloxGrid, getRobloxTemplate
} from './roblox.js';
import { openVfxRobloxExportDialog } from './roblox-export-dialog.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function requestMode(mode) {
  bus.emit('app:switch-mode', mode);
}

export function createVfxProject({ name = 'Projet VFX', width = 960, height = 540, fps = 24, frameCount = 48, background = null, templateId = 'empty' } = {}) {
  const layers = buildTemplateLayers(templateId, frameCount, { fps });
  const project = new VfxProject({
    name: name + '.vfx', projectName: name, width, height, fps, frameCount, background, layers
  });
  vfxStore.addProject(project);
  return project;
}

// Projet VFX Roblox : cases carrées (512, 256 ou 128 px), nombre d'images = cases de la grille.
export function createRobloxProject({ name = 'Flipbook Roblox', grid = null, fps = null, templateId = 'rb-burst', background = null } = {}) {
  const plan = buildRobloxProjectPlan({ grid, templateId, fps });
  const layers = buildRobloxTemplateLayers(templateId, plan.frameCount, { fps: plan.fps });
  const project = new VfxProject({
    name: name + '.vfx', projectName: name, width: plan.width, height: plan.height, fps: plan.fps, frameCount: plan.frameCount, background, layers
  });
  vfxStore.addProject(project);
  return project;
}

// ---------------------------------------------------------------------------
// Accueil : choisir entre l’édition d’images et le VFX Studio
// ---------------------------------------------------------------------------
export function openModeHub() {
  const content = `
    <div class="mode-hub">
      <div class="mode-card" data-hub-mode="image" role="button" tabindex="0" aria-label="Édition photo">
        <div class="mode-card-head">
          <span class="mode-card-icon">${icon('image', 24)}</span>
          <div><h3>Édition photo</h3><p>Retouche photo, calques, styles de calque, filtres VFX et export PSD.</p></div>
        </div>
        <div class="mode-card-tags"><span>Calques</span><span>Styles</span><span>Filtres VFX</span><span>PSD</span></div>
        <div class="mode-card-actions">
          <button type="button" class="btn btn-ghost btn-small" data-hub-action="new-image">Nouveau document</button>
          <button type="button" class="btn btn-ghost btn-small" data-hub-action="open-image">Ouvrir une image</button>
        </div>
      </div>
      <div class="mode-card mode-card-vfx" data-hub-mode="vfx" role="button" tabindex="0" aria-label="VFX Studio">
        <div class="mode-card-head">
          <span class="mode-card-icon">${icon('film', 24)}</span>
          <div><h3>VFX Studio</h3><p>Animation image par image : calques VFX procéduraux, images clés, chronologie, export GIF et feuille de sprites.</p></div>
        </div>
        <div class="mode-card-tags"><span>12 effets VFX</span><span>Images clés</span><span>Chronologie</span><span>GIF · Sprites</span></div>
        <div class="mode-card-actions">
          <button type="button" class="btn btn-ghost btn-small" data-hub-action="new-vfx">Nouveau projet VFX</button>
          <button type="button" class="btn btn-ghost btn-small" data-hub-action="open-vfx">Ouvrir un projet .vfx</button>
        </div>
      </div>
      <div class="mode-card mode-card-vfx mode-card-roblox" data-hub-mode="vfx-roblox" role="button" tabindex="0" aria-label="VFX Roblox">
        <div class="mode-card-head">
          <span class="mode-card-icon">${icon('grid', 24)}</span>
          <div><h3>VFX Roblox</h3><p>Flipbooks et textures de particules pour Roblox : grilles 2×2, 4×4 et 8×8, export PNG + script Luau, textures prêtes à l’emploi et IA.</p></div>
        </div>
        <div class="mode-card-tags"><span>Flipbooks Roblox</span><span>PNG + Luau</span><span>Textures VFX</span><span>IA Claude · ChatGPT</span></div>
        <div class="mode-card-actions">
          <button type="button" class="btn btn-primary btn-small" data-hub-action="new-roblox">Nouveau flipbook Roblox</button>
          <button type="button" class="btn btn-ghost btn-small" data-hub-action="open-vfx-roblox">Ouvrir un projet .vfx</button>
        </div>
      </div>
    </div>
    <p class="form-help">Les trois espaces vivent dans la même application : un calque ou une image peut passer de l’éditeur d’images au VFX Studio ou au VFX Roblox (menu <code>Fichier → Envoyer vers VFX Studio</code>), une image du VFX Studio peut revenir dans l’éditeur, et les clés Claude / ChatGPT se connectent en haut à droite (<strong>IA</strong>).</p>`;
  openModal({
    title: 'Que voulez-vous créer ?',
    subtitle: 'Choisissez un mode de travail — vous pourrez en changer à tout moment avec le sélecteur en haut de la fenêtre.',
    size: 'lg',
    className: 'modal-hub',
    content,
    footer: false,
    onMount: (dialog, close) => {
      const runAction = (action) => {
        close();
        if (action === 'new-image') { requestMode('image'); setTimeout(() => openNewDocumentDialog(), 40); return; }
        if (action === 'open-image') { requestMode('image'); setTimeout(() => document.getElementById('file-open')?.click(), 60); return; }
        if (action === 'new-vfx') { requestMode('vfx'); setTimeout(() => openNewVfxProjectDialog({ flavor: 'generic' }), 80); return; }
        if (action === 'new-roblox') { requestMode('vfx-roblox'); setTimeout(() => openNewVfxProjectDialog({ flavor: 'roblox' }), 80); return; }
        if (action === 'open-vfx') { requestMode('vfx'); setTimeout(() => document.getElementById('vfx-file-open')?.click(), 140); return; }
        if (action === 'open-vfx-roblox') { requestMode('vfx-roblox'); setTimeout(() => document.getElementById('vfx-file-open')?.click(), 140); return; }
        if (action === 'explore-vfx') requestMode('vfx');
        if (action === 'explore-roblox') requestMode('vfx-roblox');
        if (action === 'explore-image') requestMode('image');
      };
      const modeAction = (mode) => (mode === 'vfx' ? 'explore-vfx' : mode === 'vfx-roblox' ? 'explore-roblox' : 'explore-image');
      dialog.addEventListener('click', (evt) => {
        const actionEl = evt.target.closest('[data-hub-action]');
        if (actionEl) { evt.stopPropagation(); runAction(actionEl.dataset.hubAction); return; }
        const card = evt.target.closest('[data-hub-mode]');
        if (card) runAction(modeAction(card.dataset.hubMode));
      });
      dialog.addEventListener('keydown', (evt) => {
        if (evt.key !== 'Enter' && evt.key !== ' ') return;
        const card = evt.target.closest?.('[data-hub-mode]');
        if (card && evt.target === card) { evt.preventDefault(); runAction(modeAction(card.dataset.hubMode)); }
      });
    }
  });
}


// ---------------------------------------------------------------------------
// Nouveau projet VFX
// ---------------------------------------------------------------------------
const VFX_FORMATS = [
  { id: 'video', label: 'Vidéo 16:9', detail: '960 × 540', w: 960, h: 540 },
  { id: 'hd', label: 'HD 720p', detail: '1280 × 720', w: 1280, h: 720 },
  { id: 'square', label: 'Carré', detail: '720 × 720', w: 720, h: 720 },
  { id: 'sprite', label: 'Sprite', detail: '256 × 256', w: 256, h: 256 },
  { id: 'vertical', label: 'Vertical', detail: '540 × 960', w: 540, h: 960 }
];
const VFX_FPS = [12, 24, 30, 60];

export function openNewVfxProjectDialog({ flavor = getVfxFlavor() } = {}) {
  if (flavor === 'roblox') return openNewRobloxProjectDialog();
  let formatId = 'video';
  let templateId = 'burst';
  const content = `
    <div class="vfx-new-grid">
      <div class="form-grid">
        <label class="field field-full"><span>Nom du projet</span><input type="text" id="vfx-new-name" value="Projet VFX" maxlength="60" data-autofocus></label>
        <div class="field field-full"><span>Format</span><div class="preset-grid" id="vfx-new-formats">${VFX_FORMATS.map((f) => `<button type="button" class="preset-card${f.id === formatId ? ' active' : ''}" data-vfx-format="${f.id}"><strong>${f.label}</strong><small>${f.detail}</small></button>`).join('')}</div></div>
        <label class="field"><span>Images par seconde</span><select id="vfx-new-fps">${VFX_FPS.map((f) => `<option value="${f}"${f === 24 ? ' selected' : ''}>${f} IPS</option>`).join('')}</select></label>
        <label class="field"><span>Nombre d’images</span><div class="input-unit"><input type="number" id="vfx-new-frames" min="4" max="300" step="1" value="48"><span>img</span></div></label>
        <label class="field field-full"><span>Fond</span><select id="vfx-new-bg"><option value="">Transparent (damier)</option><option value="#101318">Encre (noir bleuté)</option><option value="#000000">Noir</option><option value="#ffffff">Blanc</option></select></label>
      </div>
      <div class="vfx-template-picker">
        <span class="field-label">Modèle de départ</span>
        <div class="vfx-template-list" id="vfx-new-templates">
          ${VFX_TEMPLATES.map((t) => {
            const pal = getPalette(t.palette);
            return `<button type="button" class="vfx-template-card${t.id === templateId ? ' active' : ''}" data-vfx-template="${t.id}">
              <span class="vfx-template-swatches">${pal.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
              <span class="vfx-template-text"><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(t.description)}</small></span>
            </button>`;
          }).join('')}
        </div>
      </div>
    </div>`;
  openModal({
    title: 'Nouveau projet VFX',
    subtitle: 'Choisissez un format, une cadence et un modèle pour démarrer.',
    size: 'lg',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Créer le projet VFX', kind: 'primary', primary: true, id: 'vfx-new-confirm', onClick: (close) => {
          const base = document.getElementById('vfx-new-name').value.trim() || 'Projet VFX';
          const frames = Math.round(Number(document.getElementById('vfx-new-frames').value));
          const fps = Math.round(Number(document.getElementById('vfx-new-fps').value));
          const bg = document.getElementById('vfx-new-bg').value || null;
          if (!Number.isFinite(frames) || frames < 4 || frames > 300) {
            toast('Nombre d’images invalide : utilisez une valeur entre 4 et 300.', 'error');
            return;
          }
          const fmt = VFX_FORMATS.find((f) => f.id === formatId) || VFX_FORMATS[0];
          const project = createVfxProject({ name: base, width: fmt.w, height: fmt.h, fps, frameCount: frames, background: bg, templateId });
          requestMode('vfx');
          close();
          toast(`Projet VFX « ${base} » créé.`, 'success');
          return project;
        }
      }
    ],
    onMount: (dialog) => {
      dialog.querySelector('#vfx-new-formats').addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-vfx-format]');
        if (!card) return;
        formatId = card.dataset.vfxFormat;
        dialog.querySelectorAll('[data-vfx-format]').forEach((c) => c.classList.toggle('active', c === card));
      });
      dialog.querySelector('#vfx-new-templates').addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-vfx-template]');
        if (!card) return;
        templateId = card.dataset.vfxTemplate;
        dialog.querySelectorAll('[data-vfx-template]').forEach((c) => c.classList.toggle('active', c === card));
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Nouveau flipbook Roblox (grille, cadence, modèle)
// ---------------------------------------------------------------------------
const ROBLOX_FPS = [12, 24, 30];

export function openNewRobloxProjectDialog() {
  let gridId = '4x4';
  let templateId = 'rb-burst';
  const templateCards = ROBLOX_TEMPLATES.map((t) => {
    const pal = getPalette(t.palette);
    const g = getRobloxGrid(t.grid);
    return `<button type="button" class="vfx-template-card${t.id === templateId ? ' active' : ''}" data-vfx-template="${t.id}">
      <span class="vfx-template-swatches">${pal.colors.map((c) => `<i style="background:${c}"></i>`).join('')}</span>
      <span class="vfx-template-text"><strong>${escapeHtml(t.name)}</strong><small>${escapeHtml(t.description)} · ${g.label} · ${t.fps} i/s</small></span>
    </button>`;
  }).join('');
  const content = `
    <div class="vfx-new-grid">
      <div class="form-grid">
        <label class="field field-full"><span>Nom du flipbook</span><input type="text" id="vfx-new-name" value="Flipbook Roblox" maxlength="60" data-autofocus></label>
        <div class="field field-full"><span>Grille Roblox (FlipbookLayout)</span><div class="rbx-grid-cards" id="vfx-new-formats">${ROBLOX_GRIDS.map((g) => `<button type="button" class="preset-card${g.id === gridId ? ' active' : ''}" data-vfx-grid="${g.id}" title="${g.imagesLabel} — ${g.description}"><strong>Grille ${g.label}</strong><small>${g.cells} img · ${1024 / g.cols} px</small></button>`).join('')}</div></div>
        <label class="field"><span>Images par seconde (12 à 30)</span><select id="vfx-new-fps">${ROBLOX_FPS.map((f) => `<option value="${f}"${f === 24 ? ' selected' : ''}>${f} IPS</option>`).join('')}</select></label>
        <label class="field"><span>Images du flipbook</span><div class="input-unit"><input type="text" id="vfx-new-frames" value="16" readonly tabindex="-1"><span>4×4</span></div></label>
        <label class="field field-full"><span>Fond</span><select id="vfx-new-bg"><option value="" selected>Transparent (recommandé pour les particules)</option><option value="#101318">Encre (noir bleuté)</option><option value="#000000">Noir</option><option value="#ffffff">Blanc</option></select></label>
        <div class="field field-full"><div class="rbx-new-summary" id="vfx-new-summary"></div></div>
      </div>
      <div class="vfx-template-picker">
        <span class="field-label">Modèle de flipbook</span>
        <div class="vfx-template-list" id="vfx-new-templates">${templateCards}</div>
      </div>
    </div>`;
  openModal({
    title: 'Nouveau flipbook Roblox',
    subtitle: 'Choisissez une grille (2×2, 4×4 ou 8×8), une cadence et un modèle : le projet est prêt à exporter en PNG + script Luau.',
    size: 'lg',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Créer le flipbook', kind: 'primary', primary: true, id: 'vfx-new-confirm', onClick: (close) => {
          const base = document.getElementById('vfx-new-name').value.trim() || 'Flipbook Roblox';
          const bg = document.getElementById('vfx-new-bg').value || null;
          const chosenFps = Number(document.getElementById('vfx-new-fps').value) || 24;
          const g = getRobloxGrid(gridId);
          createRobloxProject({ name: base, grid: gridId, fps: chosenFps, templateId, background: bg });
          requestMode('vfx-roblox');
          close();
          toast(`Flipbook Roblox « ${base} » créé : grille ${g.label}, ${g.cells} images.`, 'success');
        }
      }
    ],
    onMount: (dialog) => {
      const framesEl = dialog.querySelector('#vfx-new-frames');
      const fpsEl = dialog.querySelector('#vfx-new-fps');
      const summary = dialog.querySelector('#vfx-new-summary');
      const updateGridUi = () => {
        const g = getRobloxGrid(gridId);
        dialog.querySelectorAll('[data-vfx-grid]').forEach((c) => c.classList.toggle('active', c.dataset.vfxGrid === gridId));
        framesEl.value = String(g.cells);
        const unit = framesEl.parentElement.querySelector('span');
        if (unit) unit.textContent = g.label;
        const rate = Math.min(30, Number(fpsEl.value) || 24);
        summary.innerHTML = `Feuille <strong>1024 × 1024 px</strong> · ${g.cells} images · cases ${1024 / g.cols} px · lecture ${rate} i/s dans Roblox`;
      };
      dialog.querySelector('#vfx-new-formats').addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-vfx-grid]');
        if (!card) return;
        gridId = card.dataset.vfxGrid;
        updateGridUi();
      });
      dialog.querySelector('#vfx-new-templates').addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-vfx-template]');
        if (!card) return;
        templateId = card.dataset.vfxTemplate;
        const tpl = getRobloxTemplate(templateId);
        gridId = tpl.grid;
        fpsEl.value = String(ROBLOX_FPS.includes(tpl.fps) ? tpl.fps : 24);
        dialog.querySelectorAll('[data-vfx-template]').forEach((c) => c.classList.toggle('active', c === card));
        updateGridUi();
      });
      fpsEl.addEventListener('change', updateGridUi);
      updateGridUi();
    }
  });
}


// ---------------------------------------------------------------------------
// Export du projet VFX
// ---------------------------------------------------------------------------

export function openVfxGenericExportDialog(project = vfxStore.project) {
  if (!project) { toast('Aucun projet VFX à exporter.', 'info'); return; }
  const formats = [
    { id: 'spritesheet', label: 'Feuille de sprites', hint: 'PNG + JSON · moteurs de jeu' },
    { id: 'gif', label: 'GIF animé', hint: 'Aperçu et partage' },
    { id: 'pngseq', label: 'Séquence PNG', hint: 'Archive ZIP image par image' },
    { id: 'webm', label: 'Vidéo WebM', hint: 'Enregistrement en temps réel' },
    { id: 'frame', label: 'Image actuelle', hint: 'PNG de l’image affichée' }
  ];
  let format = 'spritesheet';
  let scale = 1;
  let columns = 0;
  let loop = true;
  let background = null;
  let bgTouched = false;
  const baseNameSafe = sanitizeFilename(project.projectName || project.name || 'vfx', 'vfx');
  const notes = {
    spritesheet: 'Le PNG regroupe toutes les images en grille ; un fichier JSON accompagne le téléchargement (positions, taille des images, cadence).',
    gif: 'Le GIF est limité à 256 couleurs par image ; choisissez un fond opaque pour un rendu optimal.',
    pngseq: 'Chaque image est exportée en PNG dans une archive ZIP (nom_001.png, nom_002.png…).',
    webm: 'Le WebM est enregistré en temps réel, à la cadence du projet. Durée : ' + (project.frameCount / project.fps).toFixed(1).replace('.', ',') + ' s.',
    frame: 'Exporte uniquement l’image affichée dans le studio.'
  };
  const content = `
    <div class="export-layout vfx-export-layout">
      <div class="export-preview-wrap"><div class="export-preview" id="vfx-export-preview"></div><p class="form-help" id="vfx-export-dims"></p></div>
      <div class="export-settings">
        <div class="field"><span>Format</span><div class="format-grid vfx-format-grid" id="vfx-export-formats">${formats.map((f) => `<button type="button" class="format-card${f.id === format ? ' active' : ''}" data-vfx-format="${f.id}"><strong>${f.label}</strong><small>${f.hint}</small></button>`).join('')}</div></div>
        <div class="vfx-export-row">
          <label class="field"><span>Échelle</span><select id="vfx-export-scale"><option value="0.5">50 %</option><option value="1" selected>100 %</option><option value="2">200 %</option><option value="3">300 %</option></select></label>
          <label class="field" id="vfx-export-cols-field"><span>Colonnes</span><div class="input-unit"><input type="number" id="vfx-export-cols" min="0" max="64" step="1" value="0" title="0 = disposition automatique"><span>auto</span></div></label>
        </div>
        <div class="vfx-export-row">
          <label class="field"><span>Fond</span><select id="vfx-export-bg"><option value="">Transparent</option><option value="#101318">Encre (noir bleuté)</option><option value="#000000">Noir</option><option value="#ffffff">Blanc</option></select></label>
          <label class="opt-check vfx-export-loop" id="vfx-export-loop-field"><input type="checkbox" id="vfx-export-loop" checked><span>Lecture en boucle</span></label>
        </div>
        <div class="export-note" id="vfx-export-note"></div>
      </div>
    </div>`;
  openModal({
    title: 'Exporter le projet VFX',
    subtitle: 'Feuille de sprites, GIF animé, séquence PNG, WebM ou image seule.',
    size: 'lg',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Exporter', kind: 'primary', primary: true, id: 'vfx-export-confirm', icon: 'download', onClick: async (close) => {
          const btn = document.getElementById('vfx-export-confirm');
          const noteEl = document.getElementById('vfx-export-note');
          if (btn) { btn.disabled = true; }
          const progress = (done, total) => { if (noteEl) noteEl.textContent = `Export en cours… ${done} / ${total} images`; };
          try {
            if (format === 'spritesheet') {
              if (btn) btn.innerHTML = 'Export…';
              const res = await exportVfxSpriteSheet(project, { scale, columns, background }, progress);
              downloadBlob(res.pngBlob, baseNameSafe + '-spritesheet.png');
              await sleep(400);
              downloadBlob(new Blob([res.jsonText], { type: 'application/json' }), baseNameSafe + '-spritesheet.json');
              toast(`Feuille de sprites exportée : ${res.layout.cols} × ${res.layout.rows} cases (${formatBytes(res.pngBlob.size)}).`, 'success');
            } else if (format === 'gif') {
              const blob = await exportVfxGif(project, { scale, loop, background }, progress);
              downloadBlob(blob, baseNameSafe + '.gif');
              toast(`GIF animé exporté (${formatBytes(blob.size)}).`, 'success');
            } else if (format === 'pngseq') {
              const blob = await exportVfxPngSequence(project, { scale, background }, progress);
              downloadBlob(blob, baseNameSafe + '-images.zip');
              toast(`Séquence PNG exportée (${formatBytes(blob.size)}).`, 'success');
            } else if (format === 'webm') {
              const blob = await exportVfxWebm(project, { scale, background }, progress);
              downloadBlob(blob, baseNameSafe + '.webm');
              toast(`Vidéo WebM exportée (${formatBytes(blob.size)}).`, 'success');
            } else {
              const blob = await exportVfxFramePng(project, project.currentFrame, { scale });
              downloadBlob(blob, baseNameSafe + '-image-' + String(project.currentFrame + 1).padStart(2, '0') + '.png');
              toast(`Image ${project.currentFrame + 1} exportée en PNG.`, 'success');
            }
            close();
          } catch (err) {
            console.error('[VFX] export impossible', err);
            toast('Export impossible : ' + (err.message || 'erreur inconnue'), 'error');
            if (noteEl) noteEl.textContent = 'L’export a échoué.';
            if (btn) { btn.disabled = false; btn.innerHTML = 'Exporter'; }
          }
        }
      }
    ],
    onMount: (dialog) => {
      const preview = dialog.querySelector('#vfx-export-preview');
      const dims = dialog.querySelector('#vfx-export-dims');
      const note = dialog.querySelector('#vfx-export-note');
      const scaleEl = dialog.querySelector('#vfx-export-scale');
      const colsField = dialog.querySelector('#vfx-export-cols-field');
      const colsEl = dialog.querySelector('#vfx-export-cols');
      const bgEl = dialog.querySelector('#vfx-export-bg');
      const loopField = dialog.querySelector('#vfx-export-loop-field');
      const loopEl = dialog.querySelector('#vfx-export-loop');
      const update = () => {
        const previewCanvas = renderProjectToCanvas(project, project.currentFrame, { scale: Math.min(1, 320 / Math.max(project.width, project.height)) });
        previewCanvas.style.maxWidth = '100%';
        previewCanvas.style.maxHeight = '100%';
        previewCanvas.style.width = 'auto';
        previewCanvas.style.height = 'auto';
        preview.innerHTML = '';
        preview.append(previewCanvas);
        const outW = Math.round(project.width * scale);
        const outH = Math.round(project.height * scale);
        const dur = (project.frameCount / project.fps).toFixed(1).replace('.', ',');
        dims.textContent = `${project.frameCount} images · ${project.fps} IPS · ${dur} s · ${outW} × ${outH} px`;
        colsField.hidden = format !== 'spritesheet';
        loopField.hidden = format !== 'gif';
        scaleEl.disabled = false;
        note.textContent = notes[format] || '';
      };
      dialog.querySelector('#vfx-export-formats').addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-vfx-format]');
        if (!card) return;
        format = card.dataset.vfxFormat;
        dialog.querySelectorAll('[data-vfx-format]').forEach((c) => c.classList.toggle('active', c === card));
        if (!bgTouched) { background = format === 'gif' || format === 'webm' ? '#101318' : null; bgEl.value = background || ''; }
        update();
      });
      scaleEl.addEventListener('change', () => { scale = Number(scaleEl.value); update(); });
      colsEl.addEventListener('input', () => { columns = Math.max(0, Math.round(Number(colsEl.value) || 0)); });
      bgEl.addEventListener('change', () => { bgTouched = true; background = bgEl.value || null; });
      loopEl.addEventListener('change', () => { loop = loopEl.checked; });
      update();
    }
  });
}

// Choisit le dialogue d'export : version Roblox (flipbook PNG + Luau) ou version générique.
export function openVfxExportDialog(project = vfxStore.project, options = {}) {
  if (!project) { toast('Aucun projet VFX à exporter.', 'info'); return; }
  const roblox = options.format === 'roblox' || (options.roblox !== false && getVfxFlavor() === 'roblox');
  if (roblox) return openVfxRobloxExportDialog(project, options);
  return openVfxGenericExportDialog(project);
}
