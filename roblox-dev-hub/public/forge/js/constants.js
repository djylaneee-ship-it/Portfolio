export const APP_NAME = 'The Forge';
export const APP_VERSION = '1.0.0';

export const FONTS = [
  { value: 'Segoe UI', label: 'Segoe UI', stack: '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif' },
  { value: 'Georgia', label: 'Georgia', stack: 'Georgia, "Times New Roman", serif' },
  { value: 'Impact', label: 'Impact', stack: 'Impact, "Arial Black", sans-serif' },
  { value: 'Trebuchet MS', label: 'Trebuchet MS', stack: '"Trebuchet MS", "Segoe UI", sans-serif' },
  { value: 'Courier New', label: 'Courier New', stack: '"Courier New", Consolas, monospace' },
  { value: 'Arial', label: 'Arial', stack: 'Arial, Helvetica, sans-serif' },
  { value: 'Verdana', label: 'Verdana', stack: 'Verdana, Geneva, sans-serif' },
  { value: 'Palatino', label: 'Palatino', stack: '"Palatino Linotype", Palatino, Georgia, serif' }
];

export function fontStack(name) {
  return (FONTS.find((f) => f.value === name) || FONTS[0]).stack;
}

export const BLEND_MODES = [
  { value: 'source-over', label: 'Normal', psd: 'norm' },
  { value: 'multiply', label: 'Produit', psd: 'mul ' },
  { value: 'screen', label: 'Superposition', psd: 'scrn' },
  { value: 'overlay', label: 'Incrustation', psd: 'over' },
  { value: 'darken', label: 'Obscurcir', psd: 'dark' },
  { value: 'lighten', label: 'Éclaircir', psd: 'lite' },
  { value: 'color-dodge', label: 'Densité couleur −', psd: 'div ' },
  { value: 'color-burn', label: 'Densité couleur +', psd: 'idiv' },
  { value: 'hard-light', label: 'Lumière crue', psd: 'hLit' },
  { value: 'soft-light', label: 'Lumière douce', psd: 'sLit' },
  { value: 'difference', label: 'Différence', psd: 'diff' },
  { value: 'exclusion', label: 'Exclusion', psd: 'smud' },
  { value: 'hue', label: 'Teinte', psd: 'hue ' },
  { value: 'saturation', label: 'Saturation', psd: 'sat ' },
  { value: 'color', label: 'Couleur', psd: 'colr' },
  { value: 'luminosity', label: 'Luminosité', psd: 'lum ' }
];

export const ZOOM_STEPS = [0.05, 0.08, 0.12, 0.17, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 5, 6, 8, 12, 16, 24, 32, 48, 64];

export const SWATCHES = [
  { name: 'Signal', colors: ['#ff8a3d', '#ffb15c', '#ffd9a0', '#f3ead8', '#d9cdb8', '#a89a82'] },
  { name: 'Lagune', colors: ['#134e4a', '#1f6f6b', '#2b9b94', '#7fd1c8', '#b9e6df', '#3d5a80'] },
  { name: 'Encre', colors: ['#0c0e11', '#101318', '#1c2026', '#2f3640', '#5a6472', '#9aa3b2'] },
  { name: 'The Forge', colors: ['#c94f3d', '#e26d5a', '#d7c84b', '#6a8f3a', '#7a4f8f', '#b07bc4'] }
];

export const MAX_HISTORY = 40;
export const MIN_ZOOM = 0.05;
export const MAX_ZOOM = 64;
