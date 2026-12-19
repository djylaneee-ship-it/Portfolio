// Mode de travail courant de l'application : « image » (éditeur d'images), « vfx » (VFX Studio)
// ou « vfx-roblox » (VFX Roblox : flipbooks et textures de particules pour Roblox).
export const APP_MODES = ['image', 'vfx', 'vfx-roblox'];

export const appState = { mode: 'image', lastVfxMode: 'vfx' };

export function normalizeMode(mode) {
  if (mode === 'vfx' || mode === 'vfx-roblox') return mode;
  if (mode === 'roblox') return 'vfx-roblox';
  return 'image';
}

export function getMode() { return appState.mode; }

export function isVfxMode(mode = appState.mode) { return mode === 'vfx' || mode === 'vfx-roblox'; }

export function getVfxFlavor(mode = appState.mode) { return mode === 'vfx-roblox' ? 'roblox' : 'generic'; }

export function setModeState(mode) {
  const next = normalizeMode(mode);
  appState.mode = next;
  if (isVfxMode(next)) appState.lastVfxMode = next;
  return next;
}
