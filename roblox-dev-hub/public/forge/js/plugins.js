import { store } from './store.js';
import { bus } from './bus.js';
import * as actions from './actions.js';
import { APP_VERSION } from './constants.js';
import { downloadBlob, sanitizeFilename, createCanvas, cloneCanvas } from './core.js';
import { toast } from './ui.js';
import { invalidateLayerFx } from './render.js';
import { normalizeStyle } from './layerfx.js';

const LS_USER = 'atelier.extensions.user.v1';
const LS_DISABLED = 'atelier.extensions.disabled.v1';

export const pluginRegistry = {
  menus: [],
  filters: [],
  tools: [],
  panels: [],
  stylePresets: [],
  hooks: new Map()
};

const diskExts = [];
let catalog = [];
const apiByExt = new Map();

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch (err) {
    console.error('[The Forge] stockage local indisponible', err);
    return false;
  }
}

function getUserSources() {
  const list = readJson(LS_USER, []);
  return Array.isArray(list) ? list.filter((e) => e && e.id && typeof e.source === 'string') : [];
}

function getDisabled() {
  const list = readJson(LS_DISABLED, []);
  return new Set(Array.isArray(list) ? list : []);
}

function setDisabled(set) {
  writeJson(LS_DISABLED, [...set]);
}

export function parsePluginMeta(source, fallbackId = 'extension') {
  const meta = { id: fallbackId, name: fallbackId, version: '1.0.0', author: '', description: '' };
  const lines = String(source).split(/\r?\n/).slice(0, 50);
  for (const line of lines) {
    const m = /^\s*\/\/\s*@(\w+)\s+(.+?)\s*$/.exec(line);
    if (m && Object.prototype.hasOwnProperty.call(meta, m[1])) meta[m[1]] = m[2];
  }
  return meta;
}

export function evaluateDefinition(source) {
  let captured = null;
  const sandbox = {
    registerPlugin(def) {
      if (captured) throw new Error('Un fichier ne peut enregistrer qu’une extension à la fois.');
      captured = def;
    }
  };
  // eslint-disable-next-line no-new-func
  const fn = new Function('Atelier', '"use strict";\n' + source);
  fn(sandbox);
  if (!captured || typeof captured !== 'object') throw new Error('Atelier.registerPlugin({ … }) est introuvable.');
  if (!captured.id || typeof captured.id !== 'string') throw new Error('L’extension doit fournir un identifiant « id ».');
  if (typeof captured.setup !== 'function') throw new Error('L’extension doit fournir une fonction setup(api).');
  return captured;
}

export async function refreshDiskExtensions() {
  const embedded = globalThis.__ATELIER_EMBED_EXTENSIONS__;
  let list = null;
  if (Array.isArray(embedded)) {
    list = embedded;
  } else if (typeof location !== 'undefined' && location.protocol.startsWith('http')) {
    try {
      const res = await fetch('api/extensions', { cache: 'no-store' });
      if (res.ok) list = await res.json();
    } catch (err) {
      console.warn('[The Forge] liste des extensions du dossier indisponible', err);
    }
  }
  if (!Array.isArray(list)) return;
  diskExts.length = 0;
  for (const item of list) {
    if (!item || !item.source) continue;
    const fallback = String(item.file || '').replace(/\.js$/i, '');
    const meta = parsePluginMeta(item.source, fallback);
    diskExts.push({ ...meta, source: item.source, file: item.file, origin: 'atelier' });
  }
}

function rebuildCatalog() {
  const disabled = getDisabled();
  const users = getUserSources().map((u) => {
    const meta = parsePluginMeta(u.source, u.id);
    return { ...meta, id: u.id, source: u.source, origin: 'user', installedAt: u.installedAt || null };
  });
  const userIds = new Set(users.map((u) => u.id));
  const merged = [];
  for (const d of diskExts) {
    if (userIds.has(d.id)) continue;
    merged.push({ ...d, enabled: !disabled.has(d.id), error: null });
  }
  for (const u of users) merged.push({ ...u, enabled: !disabled.has(u.id), error: null });
  catalog = merged;
}

export function getExtensions() {
  return catalog.map((e) => ({ ...e }));
}

export function getEnabledExtensionCount() {
  return catalog.filter((e) => e.enabled && !e.error).length;
}

export function getPluginApi(extId) {
  return apiByExt.get(extId) || null;
}

function createApi(ext) {
  const owner = ext.id;
  const api = {
    id: owner,
    version: APP_VERSION,
    addMenuItem(menu, item) {
      if (!menu || !item || !item.label) throw new Error('addMenuItem attend (menu, { label, action }).');
      pluginRegistry.menus.push({ ...item, menu, extId: owner });
    },
    addFilter(filter) {
      if (!filter || !filter.id || typeof filter.apply !== 'function' || !filter.label) {
        throw new Error('addFilter attend { id, label, apply(imageData, api) }.');
      }
      pluginRegistry.filters.push({ ...filter, extId: owner });
    },
    addTool(tool) {
      if (!tool || !tool.id || !tool.name || typeof tool.onDown !== 'function') {
        throw new Error('addTool attend { id, name, icon, onDown, onMove, onUp }.');
      }
      pluginRegistry.tools.push({ ...tool, extId: owner });
    },
    addPanel(panel) {
      if (!panel || !panel.id || !panel.title || typeof panel.render !== 'function') {
        throw new Error('addPanel attend { id, title, render(container, api) }.');
      }
      pluginRegistry.panels.push({ ...panel, extId: owner });
    },
    addStylePreset(preset) {
      const style = normalizeStyle(preset?.style);
      if (!preset || !preset.id || !preset.name || !style) {
        throw new Error('addStylePreset attend { id, name, style: { fill, effects } }.');
      }
      pluginRegistry.stylePresets.push({ id: `${owner}:${preset.id}`, name: String(preset.name), style, origin: 'extension', extId: owner });
    },
    getLayerStyle() {
      const style = store.doc?.activeLayer?.style;
      return style ? JSON.parse(JSON.stringify(style)) : null;
    },
    setLayerStyle(style, label = 'Style de calque') { return actions.setLayerStyle(style, { label }); },
    on(event, fn) {
      if (typeof fn !== 'function') return;
      if (!pluginRegistry.hooks.has(event)) pluginRegistry.hooks.set(event, []);
      pluginRegistry.hooks.get(event).push({ extId: owner, fn });
    },
    get doc() { return store.doc; },
    get layer() { return store.doc?.activeLayer || null; },
    get actions() { return actions; },
    setForeground(color) { bus.emit('tool:set-color', { slot: 'fg', color }); },
    setBackground(color) { bus.emit('tool:set-color', { slot: 'bg', color }); },
    toast(message, tone = 'info') { toast(message, tone); },
    // Une extension peut dessiner directement dans le canevas du calque : les effets sont alors recalculés.
    refresh(reason = 'plugin') { invalidateLayerFx(store.doc?.activeLayer?.canvas); store.refresh(reason); },
    render() { invalidateLayerFx(store.doc?.activeLayer?.canvas); store.renderOnly(); },
    commit(label = 'Extension') {
      const doc = store.doc;
      if (!doc) return;
      invalidateLayerFx(doc.activeLayer?.canvas);
      doc.commit(label);
      store.refresh('plugin');
    },
    applyPixelFilter(label, fn) { return actions.applyPixelFilter(label, fn, store.doc); },
    downloadBlob,
    sanitizeFilename,
    createCanvas,
    cloneCanvas
  };
  return api;
}

export async function reloadPlugins() {
  rebuildCatalog();
  pluginRegistry.menus = [];
  pluginRegistry.filters = [];
  pluginRegistry.tools = [];
  pluginRegistry.panels = [];
  pluginRegistry.stylePresets = [];
  pluginRegistry.hooks.clear();
  apiByExt.clear();
  for (const ext of catalog) {
    if (!ext.enabled) continue;
    try {
      const def = evaluateDefinition(ext.source);
      ext.name = def.name || ext.name;
      ext.version = def.version || ext.version;
      ext.author = def.author || ext.author;
      ext.description = def.description || ext.description;
      const api = createApi(ext);
      apiByExt.set(ext.id, api);
      await def.setup(api);
    } catch (err) {
      ext.error = err instanceof Error ? err.message : String(err);
      console.error(`[The Forge] extension « ${ext.id} » : `, err);
    }
  }
  bus.emit('plugins:changed');
  return getExtensions();
}

export async function initPlugins() {
  await refreshDiskExtensions();
  await reloadPlugins();
}

export function validateExtensionSource(source) {
  try {
    const def = evaluateDefinition(source);
    return { ok: true, def, meta: parsePluginMeta(source, def.id) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export async function installExtensionSource(source) {
  const check = validateExtensionSource(source);
  if (!check.ok) return check;
  const id = check.def.id;
  const sourceWithMeta = source;
  const users = getUserSources().filter((u) => u.id !== id);
  users.push({ id, source: sourceWithMeta, installedAt: new Date().toISOString() });
  if (!writeJson(LS_USER, users)) return { ok: false, error: 'Stockage local plein ou indisponible.' };
  const disabled = getDisabled();
  disabled.delete(id);
  setDisabled(disabled);
  await reloadPlugins();
  const installed = catalog.find((e) => e.id === id);
  if (installed?.error) return { ok: false, error: installed.error };
  return { ok: true, id, meta: check.meta };
}

export async function removeUserExtension(id) {
  const users = getUserSources().filter((u) => u.id !== id);
  writeJson(LS_USER, users);
  const disabled = getDisabled();
  disabled.delete(id);
  setDisabled(disabled);
  await reloadPlugins();
}

export async function setExtensionEnabled(id, enabled) {
  const disabled = getDisabled();
  if (enabled) disabled.delete(id);
  else disabled.add(id);
  setDisabled(disabled);
  await reloadPlugins();
}

export function getUserExtensionSource(id) {
  return getUserSources().find((u) => u.id === id)?.source || null;
}

export function makeTemplateSource(id = 'mon-extension-' + Math.random().toString(16).slice(2, 6)) {
  return `// @id ${id}
// @name Mon extension
// @version 1.0.0
// @author Moi
// @description Décrivez ici ce que fait votre extension.
Atelier.registerPlugin({
  id: '${id}',
  name: 'Mon extension',
  version: '1.0.0',
  author: 'Moi',
  description: 'Ajoute un filtre au menu Filtre.',
  setup(api) {
    // api.addFilter ajoute une commande dans le menu Filtre.
    // La fonction apply reçoit les pixels du calque actif (ImageData).
    api.addFilter({
      id: 'eclaircir',
      label: 'Mon filtre · Éclaircir',
      apply(imageData) {
        const d = imageData.data;
        for (let i = 0; i < d.length; i += 4) {
          if (!d[i + 3]) continue;
          d[i] = Math.min(255, d[i] + 22);
          d[i + 1] = Math.min(255, d[i + 1] + 14);
          d[i + 2] = Math.min(255, d[i + 2] + 6);
        }
      }
    });
  }
});
`;
}

export function downloadTemplate() {
  const blob = new Blob([makeTemplateSource('mon-extension')], { type: 'text/javascript; charset=utf-8' });
  downloadBlob(blob, 'modele-extension-atelier.js');
}

export function emitPluginEvent(event, detail) {
  const list = pluginRegistry.hooks.get(event);
  if (!list?.length) return;
  for (const hook of [...list]) {
    const api = apiByExt.get(hook.extId);
    if (!api) continue;
    try {
      hook.fn({ doc: store.doc, api, detail });
    } catch (err) {
      console.error(`[The Forge] extension « ${hook.extId} » (événement ${event}) : `, err);
    }
  }
}

for (const evt of ['doc:change', 'docs:change', 'view:change', 'tool:change']) {
  bus.on(evt, (detail) => emitPluginEvent(evt, detail));
}
