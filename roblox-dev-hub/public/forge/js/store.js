import { bus } from './bus.js';
import { uid, cloneCanvas, maskBounds } from './core.js';
import { MAX_HISTORY } from './constants.js';

export class DocumentSession {
  constructor({ name = 'Sans titre.atelier', width = 1080, height = 720, layers = [], id = null, projectName = null }) {
    this.id = id || uid('doc');
    this.name = name;
    this.projectName = projectName || name.replace(/\.atelier$/i, '');
    this.width = width;
    this.height = height;
    this.layers = layers;
    this.activeLayerId = layers.length ? layers[layers.length - 1].id : null;
    this.selection = null;
    this.history = [];
    this.historyIndex = -1;
    this.dirty = false;
    this.view = { zoom: 1, panX: 0, panY: 0, fitted: true };
    this.showGrid = false;
    this._antsSelection = null;
    this._antsEdges = null;
  }

  get activeLayer() {
    return this.layers.find((l) => l.id === this.activeLayerId) || this.layers[this.layers.length - 1] || null;
  }

  get selectionBounds() {
    return this.selection ? maskBounds(this.selection, this.width, this.height) : null;
  }

  snapshot() {
    return {
      width: this.width,
      height: this.height,
      layers: this.layers.map((l) => ({ ...l })),
      activeLayerId: this.activeLayerId,
      selection: this.selection ? new Uint8Array(this.selection) : null
    };
  }

  applySnapshot(snap) {
    this.width = snap.width;
    this.height = snap.height;
    this.layers = snap.layers.map((l) => ({ ...l }));
    this.activeLayerId = snap.activeLayerId;
    this.selection = snap.selection ? new Uint8Array(snap.selection) : null;
  }

  commit(label, { dirty = true } = {}) {
    this.history.length = this.historyIndex + 1;
    this.history.push({ label, at: Date.now(), snapshot: this.snapshot() });
    if (this.history.length > MAX_HISTORY) {
      this.history.shift();
    }
    this.historyIndex = this.history.length - 1;
    if (dirty) this.dirty = true;
  }

  initHistory(label = 'Origine') {
    if (this.historyIndex >= 0) return;
    this.commit(label, { dirty: false });
  }

  undo() {
    if (this.historyIndex <= 0) return null;
    this.historyIndex--;
    this.applySnapshot(this.history[this.historyIndex].snapshot);
    this.dirty = true;
    return this.history[this.historyIndex].label;
  }

  redo() {
    if (this.historyIndex >= this.history.length - 1) return null;
    this.historyIndex++;
    this.applySnapshot(this.history[this.historyIndex].snapshot);
    this.dirty = true;
    return this.history[this.historyIndex].label;
  }

  jumpTo(index) {
    if (index < 0 || index >= this.history.length || index === this.historyIndex) return false;
    this.historyIndex = index;
    this.applySnapshot(this.history[index].snapshot);
    this.dirty = true;
    return true;
  }

  // Prépare une copie du calque avant de le modifier : les instantanés précédents restent intacts.
  beginEdit(layer) {
    layer.canvas = cloneCanvas(layer.canvas);
    return layer.canvas;
  }
}

export const store = {
  docs: [],
  activeId: null,

  get doc() {
    return this.docs.find((d) => d.id === this.activeId) || null;
  },

  addDoc(doc, { activate = true } = {}) {
    doc.initHistory('Origine');
    this.docs.push(doc);
    if (activate || !this.activeId) this.activeId = doc.id;
    bus.emit('docs:change');
    bus.emit('doc:change', { reason: 'add' });
    return doc;
  },

  setActive(id) {
    if (this.activeId === id || !this.docs.some((d) => d.id === id)) return;
    this.activeId = id;
    bus.emit('docs:change');
    bus.emit('doc:change', { reason: 'activate' });
  },

  closeDoc(id = this.activeId) {
    const idx = this.docs.findIndex((d) => d.id === id);
    if (idx < 0) return;
    const wasActive = this.activeId === id;
    this.docs.splice(idx, 1);
    if (wasActive) {
      this.activeId = this.docs.length ? this.docs[Math.max(0, idx - 1)].id : null;
    }
    bus.emit('docs:change');
    bus.emit('doc:change', { reason: 'close' });
  },

  refresh(reason = 'edit') {
    bus.emit('doc:change', { reason });
  },

  renderOnly() {
    bus.emit('doc:render');
  }
};
