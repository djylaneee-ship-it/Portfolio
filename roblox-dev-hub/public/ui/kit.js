// Kit d'interface partagé (refonte 2.43) : icônes au trait cohérentes et petits composants.
// icon('plug') → <svg class="line ico">…</svg> ; les noms des pages du menu marchent aussi (ex. icon('blender')).
const ICONS = {
 "scissors": "<circle cx=\"6\" cy=\"6\" r=\"3\"/><circle cx=\"6\" cy=\"18\" r=\"3\"/><path d=\"M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12\"/>",
 "volume": "<path d=\"M11 5L6 9H2v6h4l5 4z\"/><path d=\"M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14\"/>",
 "volume-off": "<path d=\"M11 5L6 9H2v6h4l5 4z\"/><path d=\"M22 9l-6 6M16 9l6 6\"/>",
 "eye-off": "<path d=\"M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 4.2A10 10 0 0 1 12 4c6 0 10 8 10 8a18 18 0 0 1-3.2 4.1M6.6 6.6C3.9 8.4 2 12 2 12s4 8 10 8a9.7 9.7 0 0 0 5.4-1.6\"/>",
 "home": "<path d=\"M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z\"/>",
 "chat": "<path d=\"M4 5h16v11H9l-5 4z\"/><path d=\"M8.5 10.5h.01M12 10.5h.01M15.5 10.5h.01\" style=\"stroke-width:2.6\"/>",
 "team": "<circle cx=\"8\" cy=\"8\" r=\"3\"/><circle cx=\"16.5\" cy=\"9.5\" r=\"2.5\"/><path d=\"M2.5 19c.6-3 2.8-5 5.5-5s4.9 2 5.5 5M14 14.6c.8-.4 1.6-.6 2.5-.6 2.3 0 4.2 1.6 4.8 4\"/>",
 "connect": "<path d=\"M9 7V3M15 7V3M7 7h10v4a5 5 0 0 1-10 0zM12 16v5\"/>",
 "skills": "<path d=\"M12 2l2.4 4.9 5.4.8-3.9 3.8.9 5.4L12 14.4 7.2 16.9l.9-5.4L4.2 7.7l5.4-.8z\"/><path d=\"M5 21h14\"/>",
 "prompts": "<path d=\"M4 5h16v11H9l-5 4z\"/><path d=\"M8 9h8M8 12h5\"/>",
 "level": "<path d=\"M4 20V10M10 20V4M16 20v-7M22 20H2\"/>",
 "video": "<rect x=\"3\" y=\"5\" width=\"13\" height=\"14\" rx=\"2\"/><path d=\"M16 10l5-3v10l-5-3M7 9.5v5l4-2.5z\"/>",
 "studio": "<path d=\"M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z\"/><path d=\"M18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z\"/>",
 "learn": "<path d=\"M3 8l9-4 9 4-9 4z\"/><path d=\"M7 10v5c0 1.5 2.2 3 5 3s5-1.5 5-3v-5M21 8v6\"/>",
 "examples": "<path d=\"M12 3l2.5 5.5L20 11l-5.5 2.5L12 19l-2.5-5.5L4 11l5.5-2.5z\"/>",
 "robloxstudio": "<path d=\"M6.5 3.5l14 3.8-3.8 14-14-3.8z\"/><path d=\"M10.6 9.4l3.9 1.1-1.1 3.9-3.9-1.1z\"/>",
 "blender": "<circle cx=\"14\" cy=\"13\" r=\"5\"/><circle cx=\"14\" cy=\"13\" r=\"1.6\"/><path d=\"M3 9h7M6 5l6 5\"/>",
 "textures": "<rect x=\"3\" y=\"3\" width=\"8\" height=\"8\" rx=\"2\"/><rect x=\"13\" y=\"3\" width=\"8\" height=\"8\" rx=\"2\"/><rect x=\"3\" y=\"13\" width=\"8\" height=\"8\" rx=\"2\"/><path d=\"M17 13v8M13 17h8\"/>",
 "buildtex": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 9.3h18M3 14.6h18M9 4v5.3M15 9.3v5.3M9 14.6V20\"/>",
 "library": "<path d=\"M4 19V5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2zM8 7h6M8 11h6\"/>",
 "folders": "<path d=\"M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z\"/><path d=\"M12 11v5M9.5 13.5h5\"/>",
 "opensource": "<path d=\"M8 9l-4 3 4 3M16 9l4 3-4 3M13.5 5l-3 14\"/>",
 "channels": "<path d=\"M4 11a9 9 0 0 1 9 9M4 4a16 16 0 0 1 16 16\"/><circle cx=\"5\" cy=\"19\" r=\"1\"/>",
 "youtube": "<rect x=\"2.5\" y=\"5\" width=\"19\" height=\"14\" rx=\"4\"/><path d=\"M10 9.5v5l4.5-2.5z\"/>",
 "favorites": "<path d=\"M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z\"/>",
 "explore": "<path d=\"M13 2L4 14h7l-1 8 9-12h-7z\"/>",
 "cowork": "<rect x=\"3\" y=\"4\" width=\"5\" height=\"16\" rx=\"1.5\"/><rect x=\"10\" y=\"4\" width=\"5\" height=\"11\" rx=\"1.5\"/><rect x=\"17\" y=\"4\" width=\"4\" height=\"7\" rx=\"1.5\"/>",
 "forge": "<path d=\"M4 9h10l3-3h3v5h-3l-1 1v2a3 3 0 0 1-3 3H9a5 5 0 0 1-5-5V9Z\"/><path d=\"M8 16v4M13 16v4M6 20h9\"/>",
 "update": "<path d=\"M12 16V4M7 9l5-5 5 5\"/><path d=\"M4 15v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3\"/>",
 "changelog": "<path d=\"M6 3h9l4 4v14H6z\"/><path d=\"M9 11h7M9 15h7M9 7h3\"/><path d=\"M3 12h1.5M3 16h1.5\"/>",
 "dev": "<path d=\"M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14\"/>",
 "admin": "<path d=\"M12 3l8 3v6c0 4.5-3.4 8.5-8 9.5-4.6-1-8-5-8-9.5V6z\"/><path d=\"M9.5 12l2 2 3.5-4\"/>",
 "check": "<path d=\"M20 6 9 17l-5-5\"/>",
 "x": "<path d=\"M18 6 6 18M6 6l12 12\"/>",
 "alert": "<path d=\"M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z\"/><path d=\"M12 9v4M12 17h.01\"/>",
 "info": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 16v-4M12 8h.01\"/>",
 "help": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17h.01\"/>",
 "arrow-right": "<path d=\"M5 12h14M13 6l6 6-6 6\"/>",
 "arrow-left": "<path d=\"M19 12H5M11 6l-6 6 6 6\"/>",
 "chevron-right": "<path d=\"m9 6 6 6-6 6\"/>",
 "chevron-down": "<path d=\"m6 9 6 6 6-6\"/>",
 "refresh": "<path d=\"M21 12a9 9 0 1 1-2.6-6.4L21 8\"/><path d=\"M21 3v5h-5\"/>",
 "copy": "<rect x=\"9\" y=\"9\" width=\"12\" height=\"12\" rx=\"2\"/><path d=\"M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1\"/>",
 "external": "<path d=\"M14 4h6v6M20 4l-9 9\"/><path d=\"M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5\"/>",
 "download": "<path d=\"M12 4v12M7 11l5 5 5-5\"/><path d=\"M4 20h16\"/>",
 "upload": "<path d=\"M12 20V8M7 13l5-5 5 5\"/><path d=\"M4 4h16\"/>",
 "play": "<path d=\"M7 4v16l13-8z\"/>",
 "pause": "<path d=\"M8 5v14M16 5v14\"/>",
 "image": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><circle cx=\"9\" cy=\"10\" r=\"2\"/><path d=\"m21 16-5-5-9 9\"/>",
 "search": "<circle cx=\"11\" cy=\"11\" r=\"7\"/><path d=\"m20 20-3.5-3.5\"/>",
 "sliders": "<path d=\"M4 7h9M17 7h3M4 17h3M11 17h9\"/><circle cx=\"15\" cy=\"7\" r=\"2\"/><circle cx=\"9\" cy=\"17\" r=\"2\"/>",
 "terminal": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"m7 9 3 3-3 3M13 15h4\"/>",
 "monitor": "<rect x=\"3\" y=\"4\" width=\"18\" height=\"12\" rx=\"2\"/><path d=\"M8 20h8M12 16v4\"/>",
 "cube": "<path d=\"M12 3 20 7.5v9L12 21l-8-4.5v-9z\"/><path d=\"M12 12 20 7.5M12 12 4 7.5M12 12v9\"/>",
 "layers": "<path d=\"m12 3 9 5-9 5-9-5z\"/><path d=\"m3 13 9 5 9-5\"/>",
 "grid": "<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.5\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1.5\"/>",
 "link": "<path d=\"M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1\"/><path d=\"M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1\"/>",
 "wrench": "<path d=\"M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z\"/>",
 "clock": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/>",
 "user": "<circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21a8 8 0 0 1 16 0\"/>",
 "logout": "<path d=\"M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11\"/>",
 "plus": "<path d=\"M12 5v14M5 12h14\"/>",
 "minus": "<path d=\"M5 12h14\"/>",
 "trash": "<path d=\"M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3\"/>",
 "edit": "<path d=\"M4 20h4L19 9l-4-4L4 16z\"/><path d=\"m13.5 6.5 4 4\"/>",
 "eye": "<path d=\"M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z\"/><circle cx=\"12\" cy=\"12\" r=\"3\"/>",
 "target": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><circle cx=\"12\" cy=\"12\" r=\"5\"/><circle cx=\"12\" cy=\"12\" r=\"1\"/>",
 "trending": "<path d=\"m3 17 6-6 4 4 8-8M15 7h6v6\"/>",
 "key": "<circle cx=\"7.5\" cy=\"15.5\" r=\"4.5\"/><path d=\"m10.7 12.3 8.3-8.3M15 8l3 3M17 6l2 2\"/>",
 "globe": "<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18\"/>",
 "lock": "<rect x=\"4\" y=\"11\" width=\"16\" height=\"10\" rx=\"2\"/><path d=\"M8 11V7a4 4 0 0 1 8 0v4\"/>",
 "bell": "<path d=\"M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8\"/><path d=\"M10 21a2 2 0 0 0 4 0\"/>",
 "wand": "<path d=\"m4 20 11-11M15 4v2M19 8h2M18 5l1.5-1.5M12 6h2\"/><path d=\"m14 9 1 1\"/>",
 "palette": "<path d=\"M12 21a9 9 0 1 1 9-9c0 2-1.5 3-3 3h-2a2 2 0 0 0-1.5 3.3A1.6 1.6 0 0 1 12 21z\"/><circle cx=\"7.5\" cy=\"11\" r=\"1\"/><circle cx=\"10.5\" cy=\"7\" r=\"1\"/><circle cx=\"15\" cy=\"7.5\" r=\"1\"/>",
 "rocket": "<path d=\"M5 15c-1.5 1.3-2 4-2 4s2.7-.5 4-2\"/><path d=\"M9 12a12 12 0 0 1 10-9 12 12 0 0 1-9 10l-3 2-2-2z\"/><path d=\"M9 12H5l2-4h5M12 15v4l4-2v-5\"/>",
 "gamepad": "<rect x=\"2\" y=\"7\" width=\"20\" height=\"11\" rx=\"5\"/><path d=\"M7 11v3M5.5 12.5h3M15 12h.01M18 13h.01\"/>",
 "film": "<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"2\"/><path d=\"M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4\"/>",
 "mic": "<rect x=\"9\" y=\"3\" width=\"6\" height=\"11\" rx=\"3\"/><path d=\"M5 11a7 7 0 0 0 14 0M12 18v3\"/>",
 "filter": "<path d=\"M3 5h18l-7 8v6l-4 2v-8z\"/>",
 "sort": "<path d=\"M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4\"/>",
 "heart": "<path d=\"M12 20s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z\"/>",
 "dot": "<circle cx=\"12\" cy=\"12\" r=\"4\"/>",
 "spark": "<path d=\"M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5l-1.9-4.6L5.5 9l4.6-1.4z\"/>",
 "menu": "<path d=\"M4 6h16M4 12h16M4 18h16\"/>",
 "pin": "<path d=\"M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11z\"/><circle cx=\"12\" cy=\"10\" r=\"2.5\"/>"
};
const ICON_ALIAS = {"claude": "chat", "plug": "connect", "roblox": "robloxstudio", "settings": "sliders", "youtube": "youtube", "video": "video", "ai": "studio", "bolt": "explore", "shield": "admin", "star": "skills", "book": "library", "code": "opensource", "rss": "channels", "doc": "changelog"};
function icon(name, cls = '') {
  const d = ICONS[name] || ICONS[ICON_ALIAS[name]] || ICONS.dot;
  return `<svg class="line ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
}
// Pastille d'état : tone = ok | warn | err | info | muted | accent.
function uiChip(text, tone = 'muted', ico = '') {
  return `<span class="ui-chip ${tone}">${ico ? icon(ico) : '<i></i>'}${text}</span>`;
}
// État vide : un titre, une phrase, une action.
function uiEmpty({ ico = 'info', title = '', text = '', action = '' } = {}) {
  return `<div class="ui-empty"><span class="ui-empty-ico">${icon(ico)}</span><b>${title}</b>${text ? `<p>${text}</p>` : ''}${action || ''}</div>`;
}
// Onglets : tabs = [[id, libellé, icône?]] ; l'appelant écoute les clics sur [data-tab].
function uiTabs(tabs, active, cls = '') {
  return `<div class="ui-tabs ${cls}" role="tablist">${tabs.map(([id, label, ico]) => `<button type="button" role="tab" class="ui-tab ${id === active ? 'on' : ''}" data-tab="${id}" aria-selected="${id === active}">${ico ? icon(ico) : ''}<span>${label}</span></button>`).join('')}</div>`;
}
