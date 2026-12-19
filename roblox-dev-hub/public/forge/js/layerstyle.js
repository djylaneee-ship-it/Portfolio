// Styles de calque : boîte de dialogue, styles enregistrés et vignettes d’aperçu.
import { store } from './store.js';
import { bus } from './bus.js';
import * as actions from './actions.js';
import { openModal, toast, escapeHtml } from './ui.js';
import { icon } from './icons.js';
import { BLEND_MODES } from './constants.js';
import { createCanvas, uid, clamp } from './core.js';
import { flattenDocument } from './render.js';
import {
  EFFECT_DEFS, effectDef, defaultEffect, normalizeStyle, renderStylePreview, BUILTIN_STYLE_PRESETS
} from './layerfx.js';
import { pluginRegistry } from './plugins.js';

// ---------------------------------------------------------------------------
// Styles enregistrés (fournis, extensions, utilisateur)
// ---------------------------------------------------------------------------
const LS_STYLES = 'atelier.styles.user.v1';
const previewCache = new Map();

function readUserPresets() {
  try {
    const list = JSON.parse(localStorage.getItem(LS_STYLES) || '[]');
    if (!Array.isArray(list)) return [];
    return list
      .map((p) => ({ id: String(p?.id || ''), name: String(p?.name || '').slice(0, 40), style: normalizeStyle(p?.style), origin: 'user' }))
      .filter((p) => p.id && p.name && p.style);
  } catch {
    return [];
  }
}

function writeUserPresets(list) {
  try {
    localStorage.setItem(LS_STYLES, JSON.stringify(list.map((p) => ({ id: p.id, name: p.name, style: p.style }))));
    return true;
  } catch (err) {
    console.error('[The Forge] enregistrement du style impossible', err);
    return false;
  }
}

export function getStylePresets() {
  return [...BUILTIN_STYLE_PRESETS, ...pluginRegistry.stylePresets, ...readUserPresets()];
}

export function saveStylePreset(name, style) {
  const clean = normalizeStyle(style);
  const label = String(name || '').trim().slice(0, 40);
  if (!clean || !label) return null;
  const preset = { id: uid('style'), name: label, style: clean, origin: 'user' };
  const list = readUserPresets();
  list.push(preset);
  if (!writeUserPresets(list)) return null;
  bus.emit('styles:changed');
  return preset;
}

export function deleteStylePreset(id) {
  const list = readUserPresets();
  const next = list.filter((p) => p.id !== id);
  if (next.length === list.length) return false;
  writeUserPresets(next);
  bus.emit('styles:changed');
  return true;
}

export function applyStylePreset(id, doc = store.doc) {
  const preset = getStylePresets().find((p) => p.id === id);
  if (!preset || !doc) return false;
  return actions.setLayerStyle(preset.style, { doc, label: 'Style « ' + preset.name + ' »' });
}

export function stylePreviewUrl(style, size = 56) {
  const key = size + '|' + JSON.stringify(style);
  let url = previewCache.get(key);
  if (!url) {
    const c = createCanvas(size, size);
    c.getContext('2d').putImageData(new ImageData(renderStylePreview(style, size), size, size), 0, 0);
    url = c.toDataURL('image/png');
    if (previewCache.size > 200) previewCache.clear();
    previewCache.set(key, url);
  }
  return url;
}

export function presetChipsHtml(presets = getStylePresets()) {
  return presets.map((p) => {
    const origin = p.origin === 'extension' ? ' (extension)' : p.origin === 'user' ? ' (mon style)' : '';
    const del = p.origin === 'user'
      ? '<button type="button" class="style-chip-del" data-style-delete="' + escapeHtml(p.id) + '" title="Supprimer ce style" aria-label="Supprimer le style ' + escapeHtml(p.name) + '">' + icon('close', 10) + '</button>'
      : '';
    return '<div class="style-chip-wrap"><button type="button" class="style-chip" data-style-preset="' + escapeHtml(p.id) + '" title="' + escapeHtml(p.name + origin) + '">'
      + '<img alt="" width="44" height="44" src="' + stylePreviewUrl(p.style) + '"><span>' + escapeHtml(p.name) + '</span></button>' + del + '</div>';
  }).join('');
}

// ---------------------------------------------------------------------------
// Boîte de dialogue « Style de calque »
// ---------------------------------------------------------------------------
const BLENDING_FIELDS = [
  { key: 'blendMode', label: 'Mode de fusion', type: 'blend', def: 'source-over' },
  { key: 'opacity', label: 'Opacité', type: 'percent', min: 0, max: 1, def: 1 },
  { key: 'fill', label: 'Fond', type: 'percent', min: 0, max: 1, def: 1 }
];

function fieldHtml(scope, f, value) {
  const id = 'fx-' + scope + '-' + f.key;
  const label = escapeHtml(f.label);
  if (f.type === 'percent' || f.type === 'number') {
    const percent = f.type === 'percent';
    const min = percent ? 0 : f.min;
    const max = percent ? 100 : f.max;
    const shown = percent ? Math.round(value * 100) : Math.round(value);
    const unit = percent ? '%' : f.unit.trim();
    const dial = f.key === 'angle'
      ? '<button type="button" class="fx-dial" data-fx-dial="angle" title="Faites glisser pour régler l’angle" aria-label="Cadran d’angle"><span class="fx-dial-needle" style="transform: rotate(' + (-shown) + 'deg)"></span></button>'
      : '';
    return '<div class="fx-row"><label for="' + id + '">' + label + '</label>'
      + '<span class="fx-range-wrap">' + dial + '<input type="range" id="' + id + '" data-fx-field="' + f.key + '" min="' + min + '" max="' + max + '" step="1" value="' + shown + '"></span>'
      + '<span class="fx-num"><input type="number" data-fx-field="' + f.key + '" min="' + min + '" max="' + max + '" step="1" value="' + shown + '" aria-label="' + label + '"><span>' + escapeHtml(unit) + '</span></span></div>';
  }
  if (f.type === 'color') {
    return '<div class="fx-row"><label for="' + id + '">' + label + '</label><span class="fx-color fx-wide"><input type="color" id="' + id + '" data-fx-field="' + f.key + '" value="' + value + '"><code data-fx-hex="' + f.key + '">' + value.toUpperCase() + '</code></span></div>';
  }
  if (f.type === 'blend') {
    return '<div class="fx-row"><label for="' + id + '">' + label + '</label><select id="' + id + '" class="select-sm fx-wide" data-fx-field="' + f.key + '">'
      + BLEND_MODES.map((b) => '<option value="' + b.value + '"' + (b.value === value ? ' selected' : '') + '>' + escapeHtml(b.label) + '</option>').join('') + '</select></div>';
  }
  if (f.type === 'choice') {
    if (f.choices.length <= 3) {
      return '<div class="fx-row"><span class="fx-row-label">' + label + '</span><span class="segmented fx-wide" role="group" aria-label="' + label + '" data-fx-choice="' + f.key + '">'
        + f.choices.map(([val, text]) => '<button type="button" class="seg-btn' + (val === value ? ' active' : '') + '" data-value="' + val + '">' + escapeHtml(text) + '</button>').join('') + '</span></div>';
    }
    return '<div class="fx-row"><label for="' + id + '">' + label + '</label><select id="' + id + '" class="select-sm fx-wide" data-fx-field="' + f.key + '">'
      + f.choices.map(([val, text]) => '<option value="' + val + '"' + (val === value ? ' selected' : '') + '>' + escapeHtml(text) + '</option>').join('') + '</select></div>';
  }
  return '<div class="fx-row"><span class="fx-row-label"></span><label class="opt-check fx-wide"><input type="checkbox" data-fx-field="' + f.key + '"' + (value ? ' checked' : '') + '><span>' + label + '</span></label></div>';
}

export function openLayerStyleDialog({ kind = null } = {}) {
  const doc = store.doc;
  const layer = actions.ensureEditableLayer(doc);
  if (!doc || !layer) return null;

  const original = { style: layer.style || null, blendMode: layer.blendMode || 'source-over', opacity: layer.opacity };
  const base = normalizeStyle(layer.style) || { fill: 1, effects: {} };
  const originalKinds = new Set(Object.keys(base.effects));
  const draft = { blendMode: original.blendMode, opacity: original.opacity, fill: base.fill, effects: {} };
  const kept = new Set(originalKinds);
  for (const def of EFFECT_DEFS) draft.effects[def.kind] = base.effects[def.kind] || defaultEffect(def.kind, false);

  let selected = 'blending';
  if (kind && effectDef(kind)) {
    selected = kind;
    if (!kept.has(kind)) { draft.effects[kind] = { ...draft.effects[kind], enabled: true }; kept.add(kind); }
  } else {
    selected = EFFECT_DEFS.find((d) => draft.effects[d.kind].enabled)?.kind || 'blending';
  }
  let applied = false;
  let frame = 0;
  let dialog = null;

  const buildStyle = () => {
    const effects = {};
    for (const k of kept) effects[k] = draft.effects[k];
    return normalizeStyle({ fill: draft.fill, effects });
  };

  const drawPreview = () => {
    const canvas = dialog?.querySelector('#fx-preview-canvas');
    if (!canvas) return;
    const scale = Math.min(206 / doc.width, 148 / doc.height, 1);
    canvas.width = Math.max(1, Math.round(doc.width * scale));
    canvas.height = Math.max(1, Math.round(doc.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(flattenDocument(doc), 0, 0, canvas.width, canvas.height);
  };

  const applyDraft = () => {
    frame = 0;
    layer.style = buildStyle();
    layer.blendMode = draft.blendMode;
    layer.opacity = draft.opacity;
    store.renderOnly();
    drawPreview();
  };
  const pushPreview = () => {
    if (!frame) frame = requestAnimationFrame(applyDraft);
  };

  const fieldsOf = (scope) => (scope === 'blending' ? BLENDING_FIELDS : effectDef(scope).fields);
  const getValue = (scope, key) => (scope === 'blending' ? draft[key] : draft.effects[scope][key]);
  const setValue = (scope, key, value) => {
    if (scope === 'blending') { draft[key] = value; return; }
    draft.effects[scope] = { ...draft.effects[scope], [key]: value };
    kept.add(scope);
  };

  const syncNav = () => {
    for (const item of dialog.querySelectorAll('[data-fx-select]')) {
      const k = item.dataset.fxSelect;
      item.classList.toggle('active', k === selected);
      const box = item.querySelector('input');
      if (box) {
        box.checked = Boolean(draft.effects[k].enabled);
        item.classList.toggle('enabled', box.checked);
      }
    }
  };

  const renderSettings = () => {
    const el = dialog.querySelector('#fx-settings');
    const title = selected === 'blending' ? 'Options de fusion' : effectDef(selected).label;
    let html = '<div class="fx-head"><h3>' + escapeHtml(title) + '</h3>'
      + (selected === 'blending' ? '' : '<button type="button" class="btn btn-ghost btn-small" data-fx-reset>Réinitialiser</button>') + '</div>';
    for (const f of fieldsOf(selected)) html += fieldHtml(selected, f, getValue(selected, f.key));
    if (selected === 'blending') {
      html += '<p class="form-help">Le fond règle l’opacité du contenu du calque sans atténuer ses effets (contour, ombres, lueurs…). Cochez un effet à gauche pour l’activer, puis réglez-le ici.</p>';
    }
    el.innerHTML = html;
    el.scrollTop = 0;
  };

  const renderPresets = () => {
    dialog.querySelector('#fx-presets').innerHTML = '<div class="style-grid">' + presetChipsHtml() + '</div>';
  };

  const select = (scope) => {
    selected = scope;
    syncNav();
    renderSettings();
  };

  const readControl = (field, input) => {
    if (field.type === 'percent') {
      const v = Number(input.value);
      return input.value === '' || !Number.isFinite(v) ? null : clamp(v, 0, 100) / 100;
    }
    if (field.type === 'number') {
      const v = Number(input.value);
      return input.value === '' || !Number.isFinite(v) ? null : clamp(v, field.min, field.max);
    }
    if (field.type === 'bool') return input.checked;
    return input.value;
  };

  const syncSiblings = (field, value, source) => {
    const root = dialog.querySelector('#fx-settings');
    if (field.type === 'percent' || field.type === 'number') {
      const shown = String(field.type === 'percent' ? Math.round(value * 100) : Math.round(value));
      for (const other of root.querySelectorAll('[data-fx-field="' + field.key + '"]')) {
        if (other !== source) other.value = shown;
      }
      if (field.key === 'angle') {
        const needle = root.querySelector('.fx-dial-needle');
        if (needle) needle.style.transform = 'rotate(' + (-Number(shown)) + 'deg)';
      }
    } else if (field.type === 'color') {
      const hex = root.querySelector('[data-fx-hex="' + field.key + '"]');
      if (hex) hex.textContent = String(value).toUpperCase();
    }
  };

  const onFieldInput = (evt) => {
    const input = evt.target.closest('[data-fx-field]');
    if (!input) return;
    const field = fieldsOf(selected).find((f) => f.key === input.dataset.fxField);
    if (!field) return;
    const value = readControl(field, input);
    if (value === null) return;
    setValue(selected, field.key, value);
    syncSiblings(field, value, input);
    pushPreview();
  };

  const loadStyle = (style) => {
    const clean = normalizeStyle(style) || { fill: 1, effects: {} };
    draft.fill = clean.fill;
    kept.clear();
    for (const def of EFFECT_DEFS) {
      draft.effects[def.kind] = clean.effects[def.kind] || defaultEffect(def.kind, false);
      if (clean.effects[def.kind]) kept.add(def.kind);
    }
    select(EFFECT_DEFS.find((d) => draft.effects[d.kind].enabled)?.kind || 'blending');
    pushPreview();
  };

  const content = '<div class="fx-layout">'
    + '<nav class="fx-nav" id="fx-nav" aria-label="Effets du calque">'
    + '<div class="fx-nav-item fx-nav-plain" data-fx-select="blending" role="button" tabindex="0">Options de fusion</div>'
    + EFFECT_DEFS.map((d) => '<div class="fx-nav-item" data-fx-select="' + d.kind + '" role="button" tabindex="0"><input type="checkbox" data-fx-enable="' + d.kind + '" aria-label="Activer ' + escapeHtml(d.label) + '"><span>' + escapeHtml(d.label) + '</span></div>').join('')
    + '</nav>'
    + '<section class="fx-settings" id="fx-settings"></section>'
    + '<aside class="fx-side">'
    + '<div class="fx-preview"><canvas id="fx-preview-canvas" aria-label="Aperçu du document"></canvas></div>'
    + '<div class="fx-side-title">Styles</div>'
    + '<div class="fx-presets" id="fx-presets"></div>'
    + '<div class="fx-save"><input type="text" id="fx-preset-name" maxlength="40" placeholder="Nom du style" aria-label="Nom du nouveau style"><button type="button" class="btn btn-ghost btn-small" id="fx-save-preset">Enregistrer</button></div>'
    + '</aside></div>';

  const modal = openModal({
    title: 'Style de calque',
    subtitle: 'Calque « ' + layer.name + ' » · effets non destructifs, aperçu en direct',
    size: 'lg',
    className: 'modal-fx',
    closeOnBackdrop: false,
    content,
    actions: [
      { label: 'Effacer le style', kind: 'ghost', id: 'fx-clear', onClick: () => loadStyle(null) },
      { label: 'Annuler', kind: 'ghost', id: 'fx-cancel', onClick: (close) => close() },
      {
        label: 'OK', kind: 'primary', primary: true, id: 'fx-ok', onClick: (close) => {
          if (frame) cancelAnimationFrame(frame);
          // Un effet décoché qui n’existait pas avant n’est pas mémorisé.
          for (const k of [...kept]) if (!draft.effects[k].enabled && !originalKinds.has(k)) kept.delete(k);
          const next = buildStyle();
          const changed = JSON.stringify(next) !== JSON.stringify(normalizeStyle(original.style))
            || draft.blendMode !== original.blendMode || draft.opacity !== original.opacity;
          applied = true;
          if (changed) {
            layer.style = next;
            layer.blendMode = draft.blendMode;
            layer.opacity = draft.opacity;
            doc.commit('Style de calque');
            store.refresh('style');
          } else {
            layer.style = original.style;
            layer.blendMode = original.blendMode;
            layer.opacity = original.opacity;
            store.renderOnly();
          }
          close();
        }
      }
    ],
    onClose: () => {
      if (applied) return;
      if (frame) cancelAnimationFrame(frame);
      layer.style = original.style;
      layer.blendMode = original.blendMode;
      layer.opacity = original.opacity;
      store.renderOnly();
    },
    onMount: (dlg) => {
      dialog = dlg;
      const nav = dlg.querySelector('#fx-nav');
      nav.addEventListener('click', (evt) => {
        const item = evt.target.closest('[data-fx-select]');
        if (!item) return;
        const scope = item.dataset.fxSelect;
        const box = evt.target.closest('input[data-fx-enable]');
        if (box) {
          draft.effects[scope] = { ...draft.effects[scope], enabled: box.checked };
          kept.add(scope);
          if (box.checked) select(scope); else syncNav();
          pushPreview();
          return;
        }
        if (scope !== 'blending' && !draft.effects[scope].enabled) {
          draft.effects[scope] = { ...draft.effects[scope], enabled: true };
          kept.add(scope);
          pushPreview();
        }
        select(scope);
      });
      nav.addEventListener('keydown', (evt) => {
        if ((evt.key === 'Enter' || evt.key === ' ') && evt.target.matches('[data-fx-select]')) {
          evt.preventDefault();
          evt.target.click();
        }
      });

      const settings = dlg.querySelector('#fx-settings');
      settings.addEventListener('input', onFieldInput);
      settings.addEventListener('change', onFieldInput);
      settings.addEventListener('click', (evt) => {
        const seg = evt.target.closest('[data-fx-choice] .seg-btn');
        if (seg) {
          const group = seg.closest('[data-fx-choice]');
          setValue(selected, group.dataset.fxChoice, seg.dataset.value);
          group.querySelectorAll('.seg-btn').forEach((b) => b.classList.toggle('active', b === seg));
          pushPreview();
          return;
        }
        if (evt.target.closest('[data-fx-reset]') && selected !== 'blending') {
          draft.effects[selected] = defaultEffect(selected, draft.effects[selected].enabled);
          kept.add(selected);
          renderSettings();
          pushPreview();
        }
      });
      settings.addEventListener('pointerdown', (evt) => {
        const dial = evt.target.closest('[data-fx-dial]');
        if (!dial) return;
        evt.preventDefault();
        const field = fieldsOf(selected).find((f) => f.key === dial.dataset.fxDial);
        const update = (e) => {
          const rect = dial.getBoundingClientRect();
          const deg = Math.round(Math.atan2(rect.top + rect.height / 2 - e.clientY, e.clientX - (rect.left + rect.width / 2)) * 180 / Math.PI);
          setValue(selected, field.key, deg);
          syncSiblings(field, deg, null);
          pushPreview();
        };
        const stop = () => {
          window.removeEventListener('pointermove', update);
          window.removeEventListener('pointerup', stop);
          window.removeEventListener('pointercancel', stop);
        };
        window.addEventListener('pointermove', update);
        window.addEventListener('pointerup', stop);
        window.addEventListener('pointercancel', stop);
        update(evt);
      });

      dlg.querySelector('#fx-presets').addEventListener('click', (evt) => {
        const del = evt.target.closest('[data-style-delete]');
        if (del) { deleteStylePreset(del.dataset.styleDelete); renderPresets(); return; }
        const chip = evt.target.closest('[data-style-preset]');
        if (!chip) return;
        const preset = getStylePresets().find((p) => p.id === chip.dataset.stylePreset);
        if (preset) loadStyle(preset.style);
      });
      const nameInput = dlg.querySelector('#fx-preset-name');
      const savePreset = () => {
        const style = buildStyle();
        if (!style) { toast('Activez au moins un effet avant d’enregistrer un style.', 'info'); return; }
        const name = nameInput.value.trim();
        if (!name) { toast('Donnez un nom à ce style.', 'info'); nameInput.focus(); return; }
        const saved = saveStylePreset(name, style);
        if (!saved) { toast('Enregistrement du style impossible.', 'error'); return; }
        nameInput.value = '';
        renderPresets();
        toast('Style « ' + saved.name + ' » enregistré.', 'success');
      };
      dlg.querySelector('#fx-save-preset').addEventListener('click', savePreset);
      nameInput.addEventListener('keydown', (evt) => {
        if (evt.key === 'Enter') { evt.preventDefault(); savePreset(); }
      });

      // La fenêtre se déplace par son en-tête pour dégager la toile.
      const head = dlg.querySelector('.modal-head');
      let pos = { x: 0, y: 0 };
      head.addEventListener('pointerdown', (evt) => {
        if (evt.target.closest('button')) return;
        const startX = evt.clientX - pos.x;
        const startY = evt.clientY - pos.y;
        const move = (e) => {
          pos = { x: e.clientX - startX, y: e.clientY - startY };
          dlg.style.transform = 'translate(' + pos.x + 'px, ' + pos.y + 'px)';
        };
        const stop = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', stop);
          window.removeEventListener('pointercancel', stop);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', stop);
        window.addEventListener('pointercancel', stop);
      });

      syncNav();
      renderSettings();
      renderPresets();
      applyDraft();
    }
  });
  modal.backdrop.classList.add('modal-backdrop-light');
  return modal;
}
