import { store } from './store.js';
import * as actions from './actions.js';
import { openModal, toast, $, $$, escapeHtml } from './ui.js';
import { icon, logoSvg } from './icons.js';
import { FONTS, APP_NAME, APP_VERSION, BLEND_MODES } from './constants.js';
import { createCanvas, baseName, sanitizeFilename, readFileAsText, formatBytes } from './core.js';
import { flattenDocument } from './render.js';
import { applyBrightnessContrast, applyHueSaturation, applyNoise, applyPixelate, applyVignette } from './pixels.js';
import {
  applyLevels, applyBloom, applyNeon, applyAura, applyChromaticGlitch, applyRadialBlur, applySparkles
} from './vfx-filters.js';
import {
  getExtensions, setExtensionEnabled, installExtensionSource, removeUserExtension,
  getUserExtensionSource, makeTemplateSource, downloadTemplate, reloadPlugins, getEnabledExtensionCount
} from './plugins.js';

// ---------------------------------------------------------------------------
// Nouveau document
// ---------------------------------------------------------------------------
const NEW_PRESETS = [
  { id: 'screen', label: 'Écran', detail: '1920 × 1080', w: 1920, h: 1080 },
  { id: 'poster', label: 'Affiche', detail: '1200 × 800', w: 1200, h: 800 },
  { id: 'square', label: 'Carré', detail: '1080 × 1080', w: 1080, h: 1080 },
  { id: 'story', label: 'Story', detail: '1080 × 1920', w: 1080, h: 1920 },
  { id: 'a4', label: 'A4 300 ppp', detail: '2480 × 3508', w: 2480, h: 3508 }
];

export function openNewDocumentDialog() {
  let selectedPreset = 'poster';
  const content = `
    <div class="form-grid">
      <label class="field field-full"><span>Nom du document</span><input type="text" id="new-name" value="Sans titre" maxlength="60" data-autofocus></label>
      <div class="field field-full"><span>Format</span><div class="preset-grid" id="new-presets">${NEW_PRESETS.map((p) => `<button type="button" class="preset-card${p.id === selectedPreset ? ' active' : ''}" data-preset="${p.id}"><strong>${p.label}</strong><small>${p.detail}</small></button>`).join('')}</div></div>
      <label class="field"><span>Largeur</span><div class="input-unit"><input type="number" id="new-width" min="1" max="10000" step="1" value="1200"><span>px</span></div></label>
      <label class="field"><span>Hauteur</span><div class="input-unit"><input type="number" id="new-height" min="1" max="10000" step="1" value="800"><span>px</span></div></label>
      <label class="field field-full"><span>Fond</span><select id="new-bg"><option value="#ffffff">Blanc</option><option value="">Transparent</option><option value="#101318">Encre (noir bleuté)</option></select></label>
    </div>
    <p class="form-help">Le document s’ouvre dans un nouvel onglet. Vous pourrez le retrouver avec le format de projet <code>.atelier</code>. Pour un effet animé, choisissez le mode <strong>VFX Studio</strong> en haut de la fenêtre.</p>`;
  openModal({
    title: 'Nouveau document',
    subtitle: 'Choisissez un format ou des dimensions personnalisées.',
    size: 'md',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Créer le document', kind: 'primary', primary: true, onClick: (close) => {
          const width = Math.round(Number(document.getElementById('new-width').value));
          const height = Math.round(Number(document.getElementById('new-height').value));
          if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1 || width > 10000 || height > 10000) {
            toast('Dimensions invalides : utilisez des valeurs entre 1 et 10 000 px.', 'error');
            return;
          }
          const base = document.getElementById('new-name').value.trim() || 'Sans titre';
          const bg = document.getElementById('new-bg').value || null;
          actions.newDocument({ name: base + '.atelier', width, height, background: bg, projectName: base });
          close();
        }
      }
    ],
    onMount: (dialog) => {
      const widthEl = dialog.querySelector('#new-width');
      const heightEl = dialog.querySelector('#new-height');
      const cards = [...dialog.querySelectorAll('[data-preset]')];
      const syncPreset = () => {
        const match = NEW_PRESETS.find((p) => p.w === Number(widthEl.value) && p.h === Number(heightEl.value));
        selectedPreset = match ? match.id : null;
        cards.forEach((c) => c.classList.toggle('active', c.dataset.preset === selectedPreset));
      };
      cards.forEach((card) => card.addEventListener('click', () => {
        const preset = NEW_PRESETS.find((p) => p.id === card.dataset.preset);
        if (!preset) return;
        selectedPreset = preset.id;
        widthEl.value = String(preset.w);
        heightEl.value = String(preset.h);
        cards.forEach((c) => c.classList.toggle('active', c === card));
      }));
      widthEl.addEventListener('input', syncPreset);
      heightEl.addEventListener('input', syncPreset);
    }
  });
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------
export function openTextDialog({ doc, x, y, options }) {
  const opt = options || {};
  const content = `
    <div class="form-grid">
      <label class="field field-full"><span>Texte</span><textarea id="text-value" rows="3" placeholder="Écrivez ici…" data-autofocus></textarea></label>
      <label class="field"><span>Police</span><select id="text-font">${FONTS.map((f) => `<option value="${escapeHtml(f.value)}"${f.value === (opt.font || 'Georgia') ? ' selected' : ''}>${escapeHtml(f.label)}</option>`).join('')}</select></label>
      <label class="field"><span>Taille</span><div class="input-unit"><input type="number" id="text-size" min="6" max="500" step="1" value="${opt.size || 84}"><span>px</span></div></label>
      <div class="field"><span>Style</span><div class="toggle-row"><button type="button" class="opt-toggle style-toggle" id="text-bold" aria-pressed="${opt.bold ? 'true' : 'false'}" title="Gras"><strong>G</strong></button><button type="button" class="opt-toggle style-toggle" id="text-italic" aria-pressed="${opt.italic ? 'true' : 'false'}" title="Italique"><em>I</em></button></div></div>
      <label class="field"><span>Couleur</span><div class="color-field"><input type="color" id="text-color" value="${opt.color || '#ffffff'}"><span id="text-color-value">${(opt.color || '#ffffff').toUpperCase()}</span></div></label>
      <div class="field field-full"><span>Alignement</span><div class="segmented" id="text-align" role="group" aria-label="Alignement">${[['left', 'Gauche'], ['center', 'Centre'], ['right', 'Droite']].map(([val, label]) => `<button type="button" class="seg-btn${(opt.align || 'left') === val ? ' active' : ''}" data-align="${val}">${label}</button>`).join('')}</div></div>
    </div>
    <p class="form-help">Le texte est ajouté sur un nouveau calque, positionné à ${Math.round(x)} px / ${Math.round(y)} px. Astuce : validez avec Ctrl + Entrée.</p>`;
  let align = opt.align || 'left';
  let bold = opt.bold !== false;
  let italic = Boolean(opt.italic);
  const modal = openModal({
    title: 'Ajouter du texte',
    size: 'md',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      { label: 'Ajouter le texte', kind: 'primary', primary: true, onClick: (close) => submit(close) }
    ],
    onMount: (dialog, close) => {
      const boldBtn = dialog.querySelector('#text-bold');
      const italicBtn = dialog.querySelector('#text-italic');
      const colorEl = dialog.querySelector('#text-color');
      const colorVal = dialog.querySelector('#text-color-value');
      boldBtn.classList.toggle('active', bold);
      italicBtn.classList.toggle('active', italic);
      boldBtn.addEventListener('click', () => { bold = !bold; boldBtn.classList.toggle('active', bold); boldBtn.setAttribute('aria-pressed', String(bold)); });
      italicBtn.addEventListener('click', () => { italic = !italic; italicBtn.classList.toggle('active', italic); italicBtn.setAttribute('aria-pressed', String(italic)); });
      colorEl.addEventListener('input', () => { colorVal.textContent = colorEl.value.toUpperCase(); });
      dialog.querySelector('#text-align').addEventListener('click', (evt) => {
        const btn = evt.target.closest('[data-align]');
        if (!btn) return;
        align = btn.dataset.align;
        dialog.querySelectorAll('#text-align .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
      });
      dialog.querySelector('#text-value').addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter' && (evt.ctrlKey || evt.metaKey)) { evt.preventDefault(); submit(close); }
      });
    }
  });
  function submit(close) {
    const dialog = modal.dialog;
    const text = dialog.querySelector('#text-value').value;
    if (!text.trim()) {
      toast('Saisissez au moins un caractère.', 'error');
      dialog.querySelector('#text-value').focus();
      return;
    }
    const size = Math.max(4, Math.min(800, Number(dialog.querySelector('#text-size').value) || 84));
    const font = dialog.querySelector('#text-font').value;
    const color = dialog.querySelector('#text-color').value;
    const layer = actions.addTextLayer(doc, { text, x, y, font, size, bold, italic, color, lineHeight: opt.lineHeight || 1.12, align });
    if (layer) toast('Texte ajouté sur un nouveau calque.', 'success');
    close();
  }
}

// ---------------------------------------------------------------------------
// Redimensionner l'image
// ---------------------------------------------------------------------------
export function openImageSizeDialog() {
  const doc = store.doc;
  if (!doc) return;
  let linked = true;
  const ratio = doc.width / doc.height;
  const content = `
    <div class="form-grid cols-2">
      <label class="field"><span>Largeur</span><div class="input-unit"><input type="number" id="size-w" min="1" max="10000" step="1" value="${doc.width}" data-autofocus><span>px</span></div></label>
      <label class="field"><span>Hauteur</span><div class="input-unit"><input type="number" id="size-h" min="1" max="10000" step="1" value="${doc.height}"><span>px</span></div></label>
      <label class="opt-check field-full"><input type="checkbox" id="size-link" checked><span>Conserver les proportions</span></label>
    </div>
    <p class="form-help">Tous les calques sont redimensionnés. L’historique permet de revenir en arrière.</p>`;
  openModal({
    title: 'Redimensionner l’image',
    size: 'sm',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Redimensionner', kind: 'primary', primary: true, onClick: (close) => {
          const w = Math.round(Number(document.getElementById('size-w').value));
          const h = Math.round(Number(document.getElementById('size-h').value));
          if (!Number.isFinite(w) || !Number.isFinite(h) || w < 1 || h < 1 || w > 10000 || h > 10000) {
            toast('Dimensions invalides (1 à 10 000 px).', 'error');
            return;
          }
          actions.resizeImage(doc, w, h);
          close();
        }
      }
    ],
    onMount: (dialog) => {
      const wEl = dialog.querySelector('#size-w');
      const hEl = dialog.querySelector('#size-h');
      const link = dialog.querySelector('#size-link');
      link.addEventListener('change', () => { linked = link.checked; });
      wEl.addEventListener('input', () => {
        if (!linked) return;
        const w = Number(wEl.value);
        if (w > 0) hEl.value = String(Math.max(1, Math.round(w / ratio)));
      });
      hEl.addEventListener('input', () => {
        if (!linked) return;
        const h = Number(hEl.value);
        if (h > 0) wEl.value = String(Math.max(1, Math.round(h * ratio)));
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Filtres et réglages avec aperçu en direct
// ---------------------------------------------------------------------------
function sliderField(id, label, min, max, step, value, unit = '') {
  return `<div class="slider-field"><div class="slider-head"><label for="${id}">${label}</label><span class="slider-value"><output for="${id}" data-out="${id}">${value}</output>${unit}</span></div><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"></div>`;
}

function colorField(id, label, value) {
  return `<label class="field"><span>${label}</span><div class="color-field"><input type="color" id="${id}" value="${value}"><span class="color-value">${value.toUpperCase()}</span></div></label>`;
}

const FILTER_DIALOGS = {
  brightness: {
    title: 'Luminosité et contraste', label: 'Luminosité / Contraste', size: 'sm',
    content: () => sliderField('f-brightness', 'Luminosité', -100, 100, 1, 0) + sliderField('f-contrast', 'Contraste', -100, 100, 1, 0),
    read: (dialog) => ({ brightness: Number(dialog.querySelector('#f-brightness').value), contrast: Number(dialog.querySelector('#f-contrast').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyBrightnessContrast(img.data, img.width, img.height, values.brightness, values.contrast));
    }
  },
  huesat: {
    title: 'Teinte et saturation', label: 'Teinte / Saturation', size: 'sm',
    content: () => sliderField('f-hue', 'Teinte', -180, 180, 1, 0, '°') + sliderField('f-sat', 'Saturation', -100, 100, 1, 0) + sliderField('f-light', 'Luminosité', -100, 100, 1, 0),
    read: (dialog) => ({ hue: Number(dialog.querySelector('#f-hue').value), saturation: Number(dialog.querySelector('#f-sat').value), lightness: Number(dialog.querySelector('#f-light').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyHueSaturation(img.data, img.width, img.height, values.hue, values.saturation, values.lightness));
    }
  },
  blur: {
    title: 'Flou gaussien', label: 'Flou gaussien', size: 'sm',
    content: () => sliderField('f-radius', 'Rayon', 0, 40, 0.5, 6, ' px'),
    read: (dialog) => ({ radius: Number(dialog.querySelector('#f-radius').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewCanvasEffect(doc, layer, base, (baseCanvas) => {
        const c = createCanvas(doc.width, doc.height);
        const ctx = c.getContext('2d');
        if (values.radius > 0) ctx.filter = `blur(${values.radius}px)`;
        ctx.drawImage(baseCanvas, 0, 0);
        return c;
      });
    }
  },
  pixelate: {
    title: 'Pixellisation', label: 'Pixellisation', size: 'sm',
    content: () => sliderField('f-block', 'Taille des blocs', 2, 64, 1, 12, ' px'),
    read: (dialog) => ({ block: Number(dialog.querySelector('#f-block').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyPixelate(img.data, img.width, img.height, values.block));
    }
  },
  noise: {
    title: 'Bruit', label: 'Bruit', size: 'sm',
    content: () => sliderField('f-amount', 'Intensité', 0, 100, 1, 25) + '<label class="opt-check"><input type="checkbox" id="f-mono" checked><span>Monochrome</span></label>',
    read: (dialog) => ({ amount: Number(dialog.querySelector('#f-amount').value), mono: dialog.querySelector('#f-mono').checked }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyNoise(img.data, img.width, img.height, values.amount, values.mono));
    }
  },
  vignette: {
    title: 'Vignette', label: 'Vignette', size: 'sm',
    content: () => sliderField('f-amount', 'Intensité', 0, 100, 1, 55),
    read: (dialog) => ({ amount: Number(dialog.querySelector('#f-amount').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyVignette(img.data, img.width, img.height, values.amount));
    }
  },
  levels: {
    title: 'Niveaux', label: 'Niveaux', size: 'sm',
    content: () => sliderField('f-black', 'Point noir', 0, 250, 1, 0) + sliderField('f-white', 'Point blanc', 5, 255, 1, 255) + sliderField('f-gamma', 'Gamma', 0.2, 3, 0.05, 1),
    read: (dialog) => ({ black: Number(dialog.querySelector('#f-black').value), white: Number(dialog.querySelector('#f-white').value), gamma: Number(dialog.querySelector('#f-gamma').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyLevels(img.data, img.width, img.height, values));
    }
  },
  vfxBloom: {
    title: 'Halo lumineux (bloom)', label: 'VFX · Halo lumineux', size: 'sm',
    content: () => sliderField('f-radius', 'Rayon', 2, 40, 1, 12) + sliderField('f-threshold', 'Seuil de luminosité', 0, 250, 5, 150) + sliderField('f-strength', 'Intensité', 10, 200, 5, 80),
    read: (dialog) => ({ radius: Number(dialog.querySelector('#f-radius').value), threshold: Number(dialog.querySelector('#f-threshold').value), strength: Number(dialog.querySelector('#f-strength').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyBloom(img.data, img.width, img.height, values));
    }
  },
  vfxNeon: {
    title: 'Contour néon', label: 'VFX · Contour néon', size: 'sm',
    content: () => sliderField('f-size', 'Épaisseur de la lueur', 1, 24, 1, 6) + colorField('f-color', 'Couleur du néon', '#a855f7') + sliderField('f-strength', 'Intensité', 20, 200, 5, 100),
    read: (dialog) => ({ size: Number(dialog.querySelector('#f-size').value), color: dialog.querySelector('#f-color').value, strength: Number(dialog.querySelector('#f-strength').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyNeon(img.data, img.width, img.height, values));
    }
  },
  vfxAura: {
    title: 'Aura énergétique', label: 'VFX · Aura énergétique', size: 'sm',
    content: () => colorField('f-color-a', 'Couleur proche', '#a855f7') + colorField('f-color-b', 'Couleur lointaine', '#22d3ee') + sliderField('f-size', 'Rayon de l’aura', 2, 40, 1, 10) + sliderField('f-intensity', 'Intensité', 20, 250, 5, 110),
    read: (dialog) => ({ colorA: dialog.querySelector('#f-color-a').value, colorB: dialog.querySelector('#f-color-b').value, size: Number(dialog.querySelector('#f-size').value), intensity: Number(dialog.querySelector('#f-intensity').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyAura(img.data, img.width, img.height, values));
    }
  },
  vfxGlitch: {
    title: 'Glitch chromatique', label: 'VFX · Glitch chromatique', size: 'sm',
    content: () => sliderField('f-shift', 'Décalage RVB', 0, 40, 1, 8) + sliderField('f-bands', 'Bandes', 1, 16, 1, 5) + sliderField('f-seed', 'Graine', 1, 99, 1, 7),
    read: (dialog) => ({ shift: Number(dialog.querySelector('#f-shift').value), bands: Number(dialog.querySelector('#f-bands').value), seed: Number(dialog.querySelector('#f-seed').value), strength: 100 }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyChromaticGlitch(img.data, img.width, img.height, values));
    }
  },
  vfxRadial: {
    title: 'Flou radial (vitesse)', label: 'VFX · Flou radial', size: 'sm',
    content: () => sliderField('f-amount', 'Étirement vers le centre', 2, 70, 1, 24, ' %') + sliderField('f-steps', 'Échantillons', 4, 20, 1, 10),
    read: (dialog) => ({ amount: Number(dialog.querySelector('#f-amount').value), steps: Number(dialog.querySelector('#f-steps').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applyRadialBlur(img.data, img.width, img.height, values));
    }
  },
  vfxSparkles: {
    title: 'Étincelles', label: 'VFX · Étincelles', size: 'sm',
    content: () => sliderField('f-count', 'Nombre d’étoiles', 4, 120, 1, 36) + sliderField('f-size', 'Taille', 4, 32, 1, 12) + colorField('f-color', 'Couleur', '#fff2c4') + sliderField('f-seed', 'Graine', 1, 99, 1, 42),
    read: (dialog) => ({ count: Number(dialog.querySelector('#f-count').value), size: Number(dialog.querySelector('#f-size').value), color: dialog.querySelector('#f-color').value, seed: Number(dialog.querySelector('#f-seed').value) }),
    preview: (doc, layer, base, values) => {
      actions.previewPixelEffect(doc, layer, base, (img) => applySparkles(img.data, img.width, img.height, values));
    }
  }
};

export function openFilterDialog(kind) {
  const def = FILTER_DIALOGS[kind];
  const doc = store.doc;
  const layer = actions.ensureEditableLayer(doc);
  if (!def || !doc || !layer) return;
  const baseCanvas = layer.canvas;
  let applied = false;
  const modal = openModal({
    title: def.title,
    subtitle: 'Aperçu en direct sur le calque actif.',
    size: def.size,
    content: def.content(),
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Appliquer', kind: 'primary', primary: true, onClick: (close) => {
          applied = true;
          doc.commit(def.label);
          store.refresh('filter');
          close();
        }
      }
    ],
    onClose: () => {
      if (!applied) {
        layer.canvas = baseCanvas;
        store.renderOnly();
      }
    },
    onMount: (dialog) => {
      const refresh = () => {
        for (const out of dialog.querySelectorAll('output[data-out]')) {
          const input = dialog.querySelector('#' + out.dataset.out);
          if (input) {
            const v = Number(input.value);
            out.textContent = input.step && Number(input.step) < 1 ? String(Math.round(v * 100) / 100) : input.value;
          }
        }
        dialog.querySelectorAll('input[type=color]').forEach((input) => {
          const label = input.parentElement?.querySelector('.color-value');
          if (label) label.textContent = input.value.toUpperCase();
        });
        const values = def.read(dialog);
        def.preview(doc, layer, baseCanvas, values);
        store.renderOnly();
      };
      dialog.querySelectorAll('input[type=range], input[type=color]').forEach((input) => input.addEventListener('input', refresh));
      dialog.querySelectorAll('input[type=checkbox]').forEach((input) => input.addEventListener('change', refresh));
      refresh();
    }
  });
  return modal;
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------
export function openExportDialog() {
  const doc = store.doc;
  if (!doc) { toast('Aucun document à exporter.', 'info'); return; }
  const formats = [
    { id: 'png', label: 'PNG', hint: 'Transparence conservée' },
    { id: 'jpeg', label: 'JPEG', hint: 'Fond blanc, idéal photo' },
    { id: 'webp', label: 'WebP', hint: 'Léger, transparence possible' },
    { id: 'psd', label: 'PSD', hint: 'Calques pour Photoshop / Photopea' }
  ];
  let format = 'png';
  let scale = 1;
  let quality = 0.92;
  const initialState = { format, scale, quality, filename: doc.projectName || baseName(doc.name) || 'image' };
  const content = `
    <div class="export-layout">
      <div class="export-preview-wrap"><div class="export-preview" id="export-preview"></div><p class="form-help" id="export-dims"></p></div>
      <div class="export-settings">
        <div class="field"><span>Format</span><div class="format-grid" id="export-formats">${formats.map((f) => `<button type="button" class="format-card${f.id === format ? ' active' : ''}" data-format="${f.id}"><strong>${f.label}</strong><small>${f.hint}</small></button>`).join('')}</div></div>
        <label class="field"><span>Échelle</span><select id="export-scale"><option value="0.5">50 %</option><option value="1" selected>100 %</option><option value="2">200 %</option><option value="3">300 %</option></select></label>
        <div class="slider-field" id="export-quality-field"><div class="slider-head"><label for="export-quality">Qualité</label><span class="slider-value"><output data-out="export-quality">92</output> %</span></div><input type="range" id="export-quality" min="0.4" max="1" step="0.01" value="0.92"></div>
        <label class="field"><span>Nom du fichier</span><div class="input-unit filename-unit"><input type="text" id="export-name" value="${escapeHtml(initialState.filename)}" maxlength="80"><span id="export-ext">.png</span></div></label>
        <div class="export-note" id="export-note"></div>
      </div>
    </div>`;
  openModal({
    title: 'Exporter l’image',
    subtitle: 'Choisissez un format, une échelle et un nom de fichier.',
    size: 'lg',
    content,
    actions: [
      { label: 'Annuler', kind: 'ghost', onClick: (close) => close() },
      {
        label: 'Exporter', kind: 'primary', primary: true, id: 'export-confirm', icon: 'download', onClick: async (close) => {
          const btn = document.getElementById('export-confirm');
          const filename = (document.getElementById('export-name').value.trim() || 'image');
          if (btn) { btn.disabled = true; btn.textContent = 'Export en cours…'; }
          try {
            const result = await actions.exportDocument(doc, { format, scale: format === 'psd' ? 1 : scale, quality, filename });
            toast(`Export terminé : ${result.filename} (${formatBytes(result.blob.size)})`, 'success');
            close();
          } catch (err) {
            console.error(err);
            toast('Export impossible : ' + (err.message || 'erreur inconnue'), 'error');
            if (btn) { btn.disabled = false; btn.innerHTML = 'Exporter'; }
          }
        }
      }
    ],
    onMount: (dialog) => {
      const preview = dialog.querySelector('#export-preview');
      const dims = dialog.querySelector('#export-dims');
      const scaleEl = dialog.querySelector('#export-scale');
      const qualityField = dialog.querySelector('#export-quality-field');
      const qualityEl = dialog.querySelector('#export-quality');
      const nameEl = dialog.querySelector('#export-name');
      const extEl = dialog.querySelector('#export-ext');
      const noteEl = dialog.querySelector('#export-note');
      const update = () => {
        const scaleFactor = Math.min(3, scale);
        if (format === 'psd') {
          preview.innerHTML = '';
          preview.append(buildPsdBadge());
        } else {
          const c = flattenDocument(doc, { scale: 0.22 * Math.min(scale, 2), background: format === 'jpeg' ? '#ffffff' : null });
          c.style.maxWidth = '100%';
          c.style.maxHeight = '100%';
          c.style.objectFit = 'contain';
          c.style.width = 'auto';
          c.style.height = 'auto';
          preview.innerHTML = '';
          preview.append(c);
        }
        const outW = Math.round(doc.width * (format === 'psd' ? 1 : scale));
        const outH = Math.round(doc.height * (format === 'psd' ? 1 : scale));
        dims.textContent = format === 'psd' ? `${doc.width} × ${doc.height} px · ${doc.layers.length} calque${doc.layers.length > 1 ? 's' : ''} · fusion + calques` : `${outW} × ${outH} px`;
        extEl.textContent = '.' + actions.exportExtension(format, doc);
        scaleEl.disabled = format === 'psd';
        qualityField.hidden = !(format === 'jpeg' || format === 'webp');
        noteEl.textContent = format === 'jpeg' ? 'Le fond transparent est remplacé par du blanc.' : format === 'psd' ? 'Le PSD contient les calques, leurs noms, l’opacité, la visibilité et les modes de fusion.' : format === 'webp' ? 'Le WebP conserve la transparence.' : 'Le PNG conserve la transparence.';
      };
      dialog.querySelector('#export-formats').addEventListener('click', (evt) => {
        const card = evt.target.closest('[data-format]');
        if (!card) return;
        format = card.dataset.format;
        dialog.querySelectorAll('[data-format]').forEach((c) => c.classList.toggle('active', c === card));
        update();
      });
      scaleEl.addEventListener('change', () => { scale = Number(scaleEl.value); update(); });
      qualityEl.addEventListener('input', () => {
        quality = Number(qualityEl.value);
        dialog.querySelector('output[data-out="export-quality"]').textContent = String(Math.round(quality * 100));
      });
      update();
    }
  });
}

function buildPsdBadge() {
  const el = document.createElement('div');
  el.className = 'psd-badge';
  el.innerHTML = `<div class="psd-icon">PSD</div><strong>Document Photoshop</strong><span>Calques nets, prêt à rouvrir dans The Forge, Photopea ou Photoshop.</span>`;
  return el;
}

// ---------------------------------------------------------------------------
// Raccourcis clavier
// ---------------------------------------------------------------------------
export function openShortcutsDialog() {
  const tools = [
    ['V', 'Déplacer'], ['M', 'Sélection rectangle / ellipse'], ['L', 'Lasso'], ['W', 'Baguette magique'], ['C', 'Recadrer'],
    ['I', 'Pipette'], ['B', 'Pinceau'], ['N', 'Crayon'], ['E', 'Gomme'], ['K', 'Pot de peinture'], ['G', 'Dégradé'],
    ['T', 'Texte'], ['U', 'Rectangle'], ['O', 'Ellipse'], ['P', 'Trait'], ['H', 'Main'], ['Z', 'Zoom']
  ];
  const commands = [
    ['Ctrl + N', 'Nouveau document'], ['Ctrl + O', 'Ouvrir une image, un PSD ou un projet'], ['Ctrl + S', 'Enregistrer le projet .atelier'],
    ['Ctrl + Maj + E', 'Exporter l’image'], ['Ctrl + Z', 'Annuler'], ['Ctrl + Maj + Z / Ctrl + Y', 'Rétablir'],
    ['Ctrl + A', 'Tout sélectionner'], ['Ctrl + D', 'Désélectionner'], ['Ctrl + Maj + I', 'Inverser la sélection'],
    ['Suppr', 'Effacer la sélection ou le calque'], ['Alt + Retour arrière', 'Remplir avec la couleur d’avant-plan'],
    ['X', 'Inverser avant-plan / arrière-plan'], ['[ / ]', 'Réduire / agrandir le pinceau'], ['Espace + glisser', 'Déplacer la vue'], ['Ctrl + molette', 'Zoomer'],
    ['Ctrl + 0', 'Ajuster à l’écran'], ['Ctrl + 1', 'Zoom 100 %'], ['Ctrl + + / −', 'Zoom avant / arrière'],
    ['Ctrl + Maj + N', 'Nouveau calque'], ['Ctrl + E', 'Fusionner vers le bas'], ['F7', 'Style de calque (effets)'], ['Ctrl + I', 'Inverser les couleurs'], ['Flèches', 'Déplacer le calque de 1 px (Maj : 10 px)'], ['Échap', 'Annuler l’action en cours']
  ];
  const vfxShortcuts = [
    ['Espace', 'Lecture / Pause'], [', / .  ou  ← / →', 'Image précédente / suivante'], ['Début / Fin', 'Première / dernière image'],
    ['K', 'Ajouter une image clé au calque actif'], ['Suppr', 'Supprimer l’image clé sélectionnée'], ['O', 'Pelure d’oignon'], ['V / B / E / I / H', 'Déplacer, pinceau, gomme, pipette, main'],
    ['Ctrl + Z / Ctrl + Maj + Z', 'Annuler / rétablir'], ['Ctrl + D', 'Dupliquer le calque'], ['Ctrl + S', 'Enregistrer le projet .vfx'], ['Ctrl + Maj + E', 'Exporter (GIF, sprites, PNG, WebM)'],
    ['Espace + glisser', 'Déplacer la vue'], ['Molette', 'Zoomer autour du curseur'], ['Double-clic (main)', 'Zoom 100 %'], ['F2', 'Renommer le calque']
  ];
  const rows = (list) => list.map(([key, label]) => `<div class="shortcut-row"><span>${escapeHtml(label)}</span><kbd>${escapeHtml(key)}</kbd></div>`).join('');
  openModal({
    title: 'Raccourcis clavier',
    subtitle: 'Toutes les commandes essentielles pour garder les mains sur le clavier.',
    size: 'lg',
    content: `<div class="shortcut-columns"><div><h3>Outils</h3>${rows(tools)}</div><div><h3>Commandes</h3>${rows(commands)}</div></div><h3 class="shortcut-vfx-title">VFX Studio</h3><div class="shortcut-columns"><div>${rows(vfxShortcuts.slice(0, 8))}</div><div>${rows(vfxShortcuts.slice(8))}</div></div>`,
    actions: [{ label: 'Fermer', kind: 'primary', primary: true, onClick: (close) => close() }]
  });
}

// ---------------------------------------------------------------------------
// À propos
// ---------------------------------------------------------------------------
export function openAboutDialog() {
  openModal({
    title: 'À propos de The Forge',
    size: 'sm',
    content: `
      <div class="about-hero">${logoSvg(46)}<div><h3>${APP_NAME} <span>v${APP_VERSION}</span></h3><p>Éditeur d’images local, sans publicité et extensible.</p></div></div>
      <ul class="about-list">
        <li>${icon('check', 15)}<span><strong>Zéro publicité</strong>, zéro compte, zéro suivi : tout reste dans votre navigateur.</span></li>
        <li>${icon('layers', 15)}<span><strong>Calques complets</strong> : modes de fusion, opacité, verrouillage, fusion, historique jusqu’à 40 étapes.</span></li>
        <li>${icon('image', 15)}<span><strong>Formats</strong> : PNG, JPEG, WebP, PSD à l’export ; images, PSD et projets <code>.atelier</code> à l’ouverture.</span></li>
        <li>${icon('film', 15)}<span><strong>VFX Studio</strong> : 12 effets procéduraux, calques, images clés, chronologie, pelure d’oignon, export GIF animé, feuille de sprites, séquence PNG et WebM.</span></li>
        <li>${icon('sparkles', 15)}<span><strong>Filtres VFX & pont</strong> : halo, néon, aura, glitch, flou radial et étincelles sur vos images ; envoi d’un calque ou d’une image vers le VFX Studio et retour.</span></li>
        <li>${icon('puzzle', 15)}<span><strong>Extensible</strong> : ajoutez vos filtres, outils, panneaux et commandes avec du JavaScript.</span></li>
      </ul>
      <p class="form-help">The Forge est une réécriture indépendante inspirée de l’ergonomie des éditeurs d’images professionnels. Il n’est affilié à aucun d’entre eux.</p>`,
    actions: [
      { label: 'Gérer les extensions', kind: 'ghost', onClick: (close) => { close(); setTimeout(() => openExtensionsManager(), 160); } },
      { label: 'Fermer', kind: 'primary', primary: true, onClick: (close) => close() }
    ]
  });
}

// ---------------------------------------------------------------------------
// Gestionnaire d'extensions
// ---------------------------------------------------------------------------
const API_DOC_HTML = `
  <h3>Créer une extension</h3>
  <p>Une extension est un simple fichier <code>.js</code>. Déposez-le dans <code>public/extensions/</code> pour qu’il apparaisse ici, ou installez-le directement depuis cette fenêtre.</p>
  <pre class="code-sample"><code>Atelier.registerPlugin({
  id: 'mon-extension',
  name: 'Mon extension',
  version: '1.0.0',
  setup(api) {
    api.addFilter({
      id: 'eclaircir',
      label: 'Mon filtre · Éclaircir',
      apply(imageData) {
        const d = imageData.data;
        for (let i = 0; i &lt; d.length; i += 4) {
          d[i] = Math.min(255, d[i] + 20);
        }
      }
    });
  }
});</code></pre>
  <h4>Ce que <code>api</code> permet d’ajouter</h4>
  <ul class="api-list">
    <li><code>api.addFilter({ id, label, apply(imageData) })</code><span>Ajoute un filtre au menu Filtre. <code>imageData</code> contient les pixels du calque actif ; la sélection et l’historique sont gérés.</span></li>
    <li><code>api.addTool({ id, name, icon, shortcut, options, onDown, onMove, onUp })</code><span>Ajoute un outil dans la barre de gauche. Dessinez dans <code>ctx</code> puis appelez <code>markDirty()</code>.</span></li>
    <li><code>api.addPanel({ id, title, render(container, api) })</code><span>Ajoute un onglet dans le panneau supérieur droit (Historique / Couleurs / …).</span></li>
    <li><code>api.addMenuItem('filtre', { label, action(api) })</code><span>Ajoute une commande dans l’un des menus : fichier, edition, image, calque, selection, filtre, affichage, extensions, aide.</span></li>
    <li><code>api.addStylePreset({ id, name, style })</code>, <code>api.setLayerStyle(style)</code>, <code>api.getLayerStyle()</code><span>Ajoute un style de calque au panneau Styles, ou applique / lit les effets du calque actif (ombre portée, contour, lueurs, biseau, incrustations…).</span></li>
    <li><code>api.on('doc:change', fn)</code><span>Réagit aux événements : doc:change, docs:change, view:change, tool:change.</span></li>
    <li><code>api.doc</code>, <code>api.layer</code>, <code>api.actions</code>, <code>api.toast()</code>, <code>api.commit()</code>, <code>api.setForeground()</code><span>Accès pratiques au document actif et aux actions de The Forge.</span></li>
  </ul>`;

export function openExtensionsManager() {
  const content = `
    <div class="ext-layout">
      <section class="ext-main">
        <div class="ext-toolbar" id="ext-toolbar">
          <button type="button" class="btn btn-primary btn-small" id="ext-new">${icon('code', 14)} Nouvelle extension</button>
          <button type="button" class="btn btn-ghost btn-small" id="ext-install-btn">${icon('upload', 14)} Installer un fichier .js</button>
          <input type="file" id="ext-file" accept=".js,text/javascript" hidden>
          <button type="button" class="btn btn-ghost btn-small" id="ext-template">${icon('download', 14)} Télécharger le modèle</button>
          <button type="button" class="btn btn-ghost btn-small" id="ext-reload" title="Relire le dossier des extensions et l’historique local">${icon('refresh', 14)} Recharger</button>
        </div>
        <div class="ext-list" id="ext-list"></div>
        <div class="ext-editor" id="ext-editor" hidden>
          <div class="ext-editor-head"><strong id="ext-editor-title">Nouvelle extension</strong><span>JavaScript · <code>Atelier.registerPlugin</code></span></div>
          <textarea id="ext-code" spellcheck="false" aria-label="Code de l’extension"></textarea>
          <div class="ext-editor-error" id="ext-editor-error" hidden></div>
          <div class="ext-editor-actions">
            <button type="button" class="btn btn-primary btn-small" id="ext-save">Enregistrer et activer</button>
            <button type="button" class="btn btn-ghost btn-small" id="ext-editor-cancel">Annuler</button>
            <span class="ext-editor-hint">Ctrl + Entrée pour enregistrer</span>
          </div>
        </div>
      </section>
      <aside class="ext-aside">${API_DOC_HTML}</aside>
    </div>`;
  const modal = openModal({
    title: 'Extensions',
    subtitle: 'Ajoutez vos propres filtres, outils, panneaux et commandes.',
    size: 'xl',
    content,
    actions: [{ label: 'Fermer', kind: 'primary', primary: true, onClick: (close) => close() }],
    onMount: (dialog) => {
      const listEl = dialog.querySelector('#ext-list');
      const toolbar = dialog.querySelector('#ext-toolbar');
      const editor = dialog.querySelector('#ext-editor');
      const codeEl = dialog.querySelector('#ext-code');
      const errorEl = dialog.querySelector('#ext-editor-error');
      const editorTitle = dialog.querySelector('#ext-editor-title');
      const fileInput = dialog.querySelector('#ext-file');
      let editing = false;

      const renderList = () => {
        const exts = getExtensions();
        listEl.innerHTML = '';
        if (!exts.length) {
          listEl.innerHTML = '<p class="panel-empty">Aucune extension pour le moment.</p>';
          return;
        }
        for (const ext of exts) {
          const card = document.createElement('article');
          card.className = 'ext-card' + (ext.enabled ? ' enabled' : ' disabled') + (ext.error ? ' has-error' : '');
          card.dataset.extId = ext.id;
          card.innerHTML = `
            <div class="ext-card-head">
              <div class="ext-card-title"><strong>${escapeHtml(ext.name)}</strong><span class="ext-origin ${ext.origin}">${ext.origin === 'user' ? 'Installée' : 'The Forge'}</span></div>
              <label class="switch" title="${ext.enabled ? 'Désactiver' : 'Activer'} l’extension"><input type="checkbox" data-ext-toggle="${escapeHtml(ext.id)}" ${ext.enabled ? 'checked' : ''} aria-label="Activer ${escapeHtml(ext.name)}"><span class="switch-track"></span></label>
            </div>
            <p class="ext-desc">${escapeHtml(ext.description || 'Aucune description fournie.')}</p>
            <div class="ext-card-meta">v${escapeHtml(ext.version || '1.0.0')}${ext.author ? ' · ' + escapeHtml(ext.author) : ''} · <code>${escapeHtml(ext.id)}</code></div>
            ${ext.error ? `<div class="ext-error">${escapeHtml(ext.error)}</div>` : ''}
            <div class="ext-card-foot">
              <span class="ext-source">${ext.origin === 'user' ? 'Stockée dans ce navigateur' : 'public/extensions/' + escapeHtml(ext.file || '')}</span>
              <span class="ext-card-actions">${ext.origin === 'user' ? `<button type="button" class="text-btn" data-ext-edit="${escapeHtml(ext.id)}">Modifier</button><button type="button" class="text-btn text-btn-danger" data-ext-delete="${escapeHtml(ext.id)}">Supprimer</button>` : ''}</span>
            </div>`;
          listEl.append(card);
        }
      };

      const openEditor = (source, title) => {
        editing = true;
        toolbar.hidden = true;
        listEl.hidden = true;
        editor.hidden = false;
        editorTitle.textContent = title || 'Nouvelle extension';
        codeEl.value = source;
        errorEl.hidden = true;
        codeEl.focus();
        codeEl.setSelectionRange(0, 0);
      };
      const closeEditor = () => {
        editing = false;
        toolbar.hidden = false;
        listEl.hidden = false;
        editor.hidden = true;
        errorEl.hidden = true;
        renderList();
      };
      const showError = (msg) => {
        errorEl.textContent = msg;
        errorEl.hidden = false;
      };

      listEl.addEventListener('change', async (evt) => {
        const toggle = evt.target.closest('[data-ext-toggle]');
        if (!toggle) return;
        await setExtensionEnabled(toggle.dataset.extToggle, toggle.checked);
        renderList();
      });
      listEl.addEventListener('click', async (evt) => {
        const editBtn = evt.target.closest('[data-ext-edit]');
        if (editBtn) {
          const source = getUserExtensionSource(editBtn.dataset.extEdit);
          if (source) openEditor(source, 'Modifier l’extension');
          return;
        }
        const delBtn = evt.target.closest('[data-ext-delete]');
        if (delBtn) {
          await removeUserExtension(delBtn.dataset.extDelete);
          renderList();
          toast('Extension supprimée.', 'info');
        }
      });

      dialog.querySelector('#ext-new').addEventListener('click', () => openEditor(makeTemplateSource(), 'Nouvelle extension'));
      dialog.querySelector('#ext-template').addEventListener('click', () => { downloadTemplate(); toast('Modèle téléchargé : ouvrez-le, modifiez-le, puis installez-le.', 'success'); });
      dialog.querySelector('#ext-reload').addEventListener('click', async () => {
        await reloadPlugins();
        renderList();
        toast('Extensions rechargées.', 'info');
      });
      dialog.querySelector('#ext-install-btn').addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        fileInput.value = '';
        if (!file) return;
        try {
          const source = await readFileAsText(file);
          const result = await installExtensionSource(source);
          if (!result.ok) { toast('Installation impossible : ' + result.error, 'error'); return; }
          renderList();
          toast(`Extension « ${result.meta.name} » installée et activée.`, 'success');
        } catch (err) {
          toast('Lecture du fichier impossible.', 'error');
        }
      });

      const saveEditor = async () => {
        const source = codeEl.value;
        const result = await installExtensionSource(source);
        if (!result.ok) { showError(result.error); return; }
        toast(`Extension « ${result.meta.name} » enregistrée et activée.`, 'success');
        closeEditor();
      };
      dialog.querySelector('#ext-save').addEventListener('click', saveEditor);
      dialog.querySelector('#ext-editor-cancel').addEventListener('click', closeEditor);
      codeEl.addEventListener('keydown', (evt) => {
        evt.stopPropagation();
        if (evt.key === 'Enter' && (evt.ctrlKey || evt.metaKey)) { evt.preventDefault(); saveEditor(); }
        else if (evt.key === 'Tab') {
          evt.preventDefault();
          const start = codeEl.selectionStart;
          const end = codeEl.selectionEnd;
          codeEl.value = codeEl.value.slice(0, start) + '  ' + codeEl.value.slice(end);
          codeEl.selectionStart = codeEl.selectionEnd = start + 2;
        }
      });

      renderList();
    }
  });
  return modal;
}

export function openExtensionDocsDialog() {
  openModal({
    title: 'API des extensions',
    subtitle: 'Tout ce qu’il faut pour ajouter une fonctionnalité à The Forge.',
    size: 'lg',
    content: `<div class="api-doc">${API_DOC_HTML}</div>`,
    actions: [
      { label: 'Gérer les extensions', kind: 'ghost', onClick: (close) => { close(); setTimeout(() => openExtensionsManager(), 160); } },
      { label: 'Fermer', kind: 'primary', primary: true, onClick: (close) => close() }
    ]
  });
}
