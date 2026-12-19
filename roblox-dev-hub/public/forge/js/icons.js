// Toutes les icônes sont dessinées à la main pour Atelier (aucune ressource externe).
const P = {
  move: '<path d="M12 3v18M3 12h18"/><path d="m9 6 3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  marquee: '<rect x="4" y="4" width="16" height="16" rx="1" stroke-dasharray="3 2.4"/>',
  lasso: '<path d="M5 9.2C5 6.3 8.1 4 12 4s7 2.3 7 5.2-3.1 5.2-7 5.2c-1.8 0-3.4-.4-4.7-1"/><path d="M12.6 14.4c0 1.5-1.7 2.5-1.7 3.7 0 .8.7 1.5 1.5 1.5 1 0 1.7-.8 1.7-1.9"/>',
  wand: '<path d="m4 20 10.2-10.2"/><path d="m14.4 4 .9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9.9-2.3Z"/><path d="m19 13 .6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6.6-1.5Z"/><path d="m6.5 5 .45 1.1 1.1.45-1.1.45L6.5 8.1 6.05 7 4.95 6.55l1.1-.45L6.5 5Z"/>',
  crop: '<path d="M6 3v15h15"/><path d="M3 6h15v15"/>',
  eyedropper: '<path d="m15 4.5 4.5 4.5"/><path d="m12.8 6.7 4.5 4.5-7.9 7.9a3 3 0 0 1-2.1.9l-3.3-.1-.1-3.3a3 3 0 0 1 .9-2.1l8-7.8Z"/><path d="m14.3 5.2 1.6-1.6a1.5 1.5 0 0 1 2.1 0l2.4 2.4a1.5 1.5 0 0 1 0 2.1l-1.6 1.6"/>',
  brush: '<path d="M14.2 4.1 19.9 9.8 12 17.7a2.4 2.4 0 0 1-1.7.7l-4.1.2-.2-4.1a2.4 2.4 0 0 1 .7-1.7l7.5-8.7Z"/><path d="m12.2 6 5.8 5.8"/><path d="M6.2 18.2c-1.6.7-2.4 1.7-2.6 2.8 1.4.1 2.7-.3 3.9-1.2"/>',
  pencil: '<path d="m4 20 1-4.5L16.5 4a2.1 2.1 0 0 1 3 0l.5.5a2.1 2.1 0 0 1 0 3L8.5 19 4 20Z"/><path d="m15 5.5 3.5 3.5"/>',
  eraser: '<path d="m4.5 14.2 8.1-9.1a2 2 0 0 1 2.9-.2l4.3 3.8a2 2 0 0 1 .1 2.9l-7.1 8.1H7.7l-3.2-2.8a1.8 1.8 0 0 1 0-2.7Z"/><path d="m8.8 10.2 6.7 5.8"/><path d="M12.8 19.7H20"/>',
  bucket: '<path d="m5 11 7-7 7 7-7 7-7-7Z"/><path d="M5 11h14"/><path d="m9.5 7.5 4 4"/><path d="M19.5 15.2s1.5 2.1 1.5 3.1a1.5 1.5 0 0 1-3 0c0-1 1.5-3.1 1.5-3.1Z"/>',
  gradient: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 15.5 15.5 4M4 20 20 4M8.5 20 20 8.5"/>',
  text: '<path d="M5 5h14M12 5v14M9 19h6"/>',
  rect: '<rect x="4" y="5" width="16" height="14" rx="2"/>',
  ellipse: '<ellipse cx="12" cy="12" rx="8.5" ry="7"/>',
  line: '<path d="m5.5 18.5 13-13"/><circle cx="5.5" cy="18.5" r="1.5" fill="currentColor" stroke="none"/><circle cx="18.5" cy="5.5" r="1.5" fill="currentColor" stroke="none"/>',
  hand: '<path d="M8 12.5V6.7a1.5 1.5 0 0 1 3 0V11"/><path d="M11 10.8V5.2a1.5 1.5 0 0 1 3 0v5.6"/><path d="M14 10.8V6.5a1.5 1.5 0 0 1 3 0V12"/><path d="M17 11.5V9.8a1.5 1.5 0 0 1 3 0V14c0 3.7-2.4 6.2-6.1 6.2h-1.2c-2 0-3.3-.7-4.6-2.4L5 13.3a1.5 1.5 0 0 1 .3-2.1c.7-.6 1.6-.5 2.2.1L8 12"/>',
  zoom: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M8 10.5h5M10.5 8v5"/>',
  undo: '<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>',
  redo: '<path d="m15 7 5 5-5 5"/><path d="M20 12H10a6 6 0 0 0-6 6v1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2.2"/><path d="M16 8V6.2A2.2 2.2 0 0 0 13.8 4H6.2A2.2 2.2 0 0 0 4 6.2v7.6A2.2 2.2 0 0 0 6.2 16H8"/>',
  trash: '<path d="M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6.5 7l.8 12a2 2 0 0 0 2 1.8h5.4a2 2 0 0 0 2-1.8l.8-12M10 11v5.5M14 11v5.5"/>',
  merge: '<path d="M12 4v9M8.5 10 12 13.5 15.5 10"/><path d="M4 17h16v3H4z"/>',
  fx: '<path d="M11 5.6c-1.9-.6-3.2.3-3.5 2.2L6 18.4M4.4 11h5.2"/><path d="m13 11 6.2 7.4M19.2 11 13 18.4"/>',
  up: '<path d="m6 14 6-6 6 6"/>',
  down: '<path d="m6 10 6 6 6-6"/>',
  eye: '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.8"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 6c.5-.1.9-.1 1.4-.1 6 0 9.5 6.1 9.5 6.1a17 17 0 0 1-2.7 3.3M6.3 7.6A17.6 17.6 0 0 0 2.5 12S6 18.1 12 18.1c1.5 0 2.9-.3 4.2-.8"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="9.5" rx="2.2"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.1-1.8"/>',
  puzzle: '<path d="M9.2 4.5A1.8 1.8 0 0 1 12.8 4.5V6h3.4a1.3 1.3 0 0 1 1.3 1.3v3.1h1.3a1.8 1.8 0 0 1 0 3.6h-1.3v3.8a1.3 1.3 0 0 1-1.3 1.3h-3.8v-1.3a1.8 1.8 0 0 0-3.6 0V20H5.9a1.3 1.3 0 0 1-1.3-1.3v-3.4H6a1.8 1.8 0 0 0 0-3.6H4.6V7.3A1.3 1.3 0 0 1 5.9 6h3.3V4.5Z"/>',
  download: '<path d="M12 4v10M8 10.5l4 4 4-4"/><path d="M4.5 18.5v1.2h15v-1.2"/>',
  upload: '<path d="M12 15V5M8 8.5l4-4 4 4"/><path d="M4.5 18.5v1.2h15v-1.2"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="8.5" cy="9.5" r="1.6"/><path d="m4.5 17 4.8-4.5 3.4 3.1 2.5-2.2 4.3 3.8"/>',
  folder: '<path d="M3.5 7.2A2.2 2.2 0 0 1 5.7 5h3.5l2 2.2h7.1a2.2 2.2 0 0 1 2.2 2.2v7.4a2.2 2.2 0 0 1-2.2 2.2H5.7a2.2 2.2 0 0 1-2.2-2.2V7.2Z"/>',
  save: '<path d="M5 4.5h11.2L19.5 8v11.5H5a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 5 4.5Z"/><path d="M7.5 4.5v5h7v-5M8 19.5v-5.8h8v5.8"/>',
  code: '<path d="m9 8-4.5 4L9 16M15 8l4.5 4L15 16M13.2 5.5l-2.4 13"/>',
  refresh: '<path d="M19 8.5A8 8 0 0 0 5.5 7L4 9M4 4.5V9h4.5"/><path d="M5 15.5A8 8 0 0 0 18.5 17l1.5-2M20 19.5V15h-4.5"/>',
  sparkles: '<path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3Z"/><path d="m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z"/>',
  star: '<path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.6-5.1-2.7-5.1 2.7 1-5.6-4.1-4 5.7-.8L12 3.8Z"/>',
  heart: '<path d="M12 20s-7.5-4.4-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.6 12 20 12 20Z"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.7v.2"/>',
  keyboard: '<rect x="2.8" y="6" width="18.4" height="12" rx="2.4"/><path d="M6.5 10h.01M10 10h.01M13.5 10h.01M17 10h.01M7 14h10"/>',
  grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 9.3h16M4 14.7h16M9.3 4v16M14.7 4v16"/>',
  sliders: '<path d="M5 7h7M16 7h3M5 17h3M12 17h7"/><circle cx="14" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>',
  phone: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.4"/><path d="M11 18.2h2"/>',
  layers: '<path d="m12 4 8.5 4.5L12 13 3.5 8.5 12 4Z"/><path d="m4.5 12 7.5 4 7.5-4M4.5 15.5l7.5 4 7.5-4"/>',
  play: '<path d="M8 5.2 19 12 8 18.8Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="7" y="5.5" width="3.6" height="13" rx="1" fill="currentColor" stroke="none"/><rect x="13.4" y="5.5" width="3.6" height="13" rx="1" fill="currentColor" stroke="none"/>',
  first: '<path d="M7 6v12"/><path d="M18.5 6.5 10.5 12l8 5.5Z" fill="currentColor" stroke="none"/>',
  last: '<path d="M17 6v12"/><path d="M5.5 6.5 13.5 12l-8 5.5Z" fill="currentColor" stroke="none"/>',
  prev: '<path d="M15 6.5 8.5 12 15 17.5Z" fill="currentColor" stroke="none"/>',
  next: '<path d="M9 6.5 15.5 12 9 17.5Z" fill="currentColor" stroke="none"/>',
  diamond: '<path d="M12 4.6 19.4 12 12 19.4 4.6 12 12 4.6Z"/>',
  film: '<rect x="3.5" y="5" width="17" height="14" rx="2.2"/><path d="M8 5v14M16 5v14M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5"/>'
};

export function icon(name, size = 18, extraClass = '') {
  const inner = P[name] || P.info;
  return `<svg class="icon ${extraClass}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${inner}</svg>`;
}

export function logoSvg(size = 28) {
  return `<svg class="logo-svg" width="${size}" height="${size}" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <rect x="1" y="1" width="30" height="30" rx="8" fill="#7C3AED"/>
    <path d="M8.2 23.4 16 7.6l7.8 15.8h-4.3l-1.1-2.6h-4.8l-1.1 2.6H8.2Z" fill="#F1EDF9"/>
    <circle cx="16" cy="18.6" r="1.7" fill="#7C3AED"/>
  </svg>`;
}
