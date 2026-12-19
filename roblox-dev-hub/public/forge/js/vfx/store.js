// Projets VFX : session, historique (40 étapes) et magasin réactif.
import { bus } from '../bus.js';
import { uid, clamp } from '../core.js';
import { cloneVfxLayer, MAX_VFX_HISTORY, LOOP_MODES } from './model.js';

export class VfxProject {
  constructor({
    id = null, name = 'Sans titre.vfx', width = 960, height = 540, fps = 24, frameCount = 48,
    loopMode = 'loop', background = null, layers = [], projectName = null
  } = {}) {
    this.id = id || uid('vfxdoc');
    this.name = name;
    this.projectName = projectName || name.replace(/\.vfx$/i, '');
    this.width = Math.max(1, Math.round(width));
    this.height = Math.max(1, Math.round(height));
    this.fps = clamp(Math.round(fps) || 24, 1, 60);
    this.frameCount = clamp(Math.round(frameCount) || 48, 1, 300);
    this.loopMode = LOOP_MODES.some((m) => m.value === loopMode) ? loopMode : 'loop';
    this.background = background || null;
    this.layers = layers;
    this.activeLayerId = layers.length ? layers[layers.length - 1].id : null;
    this.currentFrame = 0;
    this.onionSkin = false;
    this.dirty = false;
    this.view = { zoom: 1, panX: 0, panY: 0, fitted: true };
    this.history = [];
    this.historyIndex = -1;
    this.selectedKeyframe = null; // { layerId, channel, frame }
  }

  get activeLayer() {
    return this.layers.find((l) => l.id === this.activeLayerId) || this.layers[this.layers.length - 1] || null;
  }

  snapshot() {
    return {
      width: this.width,
      height: this.height,
      fps: this.fps,
      frameCount: this.frameCount,
      loopMode: this.loopMode,
      background: this.background,
      layers: this.layers.map(cloneVfxLayer),
      activeLayerId: this.activeLayerId
    };
  }

  applySnapshot(snap) {
    this.width = snap.width;
    this.height = snap.height;
    this.fps = snap.fps;
    this.frameCount = snap.frameCount;
    this.loopMode = snap.loopMode;
    this.background = snap.background;
    this.layers = snap.layers.map(cloneVfxLayer);
    this.activeLayerId = snap.activeLayerId;
    this.currentFrame = Math.min(this.currentFrame, this.frameCount - 1);
    if (this.selectedKeyframe && !this.layers.some((l) => l.id === this.selectedKeyframe.layerId)) this.selectedKeyframe = null;
  }

  commit(label, { dirty = true } = {}) {
    this.history.length = this.historyIndex + 1;
    this.history.push({ label, at: Date.now(), snapshot: this.snapshot() });
    if (this.history.length > MAX_VFX_HISTORY) this.history.shift();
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
}

export const vfxStore = {
  projects: [],
  activeId: null,

  get project() {
    return this.projects.find((p) => p.id === this.activeId) || null;
  },

  addProject(project, { activate = true } = {}) {
    project.initHistory('Origine');
    this.projects.push(project);
    if (activate || !this.activeId) this.activeId = project.id;
    bus.emit('vfx:projects', { reason: 'add' });
    bus.emit('vfx:change', { reason: 'add' });
    return project;
  },

  setActive(id) {
    if (this.activeId === id || !this.projects.some((p) => p.id === id)) return;
    this.activeId = id;
    bus.emit('vfx:projects', { reason: 'activate' });
    bus.emit('vfx:change', { reason: 'activate' });
  },

  closeProject(id = this.activeId) {
    const idx = this.projects.findIndex((p) => p.id === id);
    if (idx < 0) return;
    const wasActive = this.activeId === id;
    this.projects.splice(idx, 1);
    if (wasActive) this.activeId = this.projects.length ? this.projects[Math.max(0, idx - 1)].id : null;
    bus.emit('vfx:projects', { reason: 'close' });
    bus.emit('vfx:change', { reason: 'close' });
  },

  refresh(reason = 'edit') {
    bus.emit('vfx:change', { reason });
  },

  renderOnly() {
    bus.emit('vfx:render');
  }
};
