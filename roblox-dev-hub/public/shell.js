// Cadre de l'app : menu réductible (icônes seules), sections du menu pliables, barre du haut en verre au défilement,
// et palette Ctrl+K pour aller à n'importe quelle page ou chercher dans la bibliothèque.
const SHELL_KEY = 'rovex-shell';
function shellPrefs() { try { return JSON.parse(localStorage.getItem(SHELL_KEY)) || {}; } catch { return {}; } }
function shellSave(p) { try { localStorage.setItem(SHELL_KEY, JSON.stringify(p)); } catch {} }

// ---------- Menu en icônes seules ----------
function applyRail(on) {
  document.body.classList.toggle('rail', on);
  const b = $('#rail-btn');
  if (b) { b.title = t(on ? 'shell.expand' : 'shell.collapse'); b.setAttribute('aria-pressed', String(on)); }
  setTimeout(() => { movePill(); moveSpacePill(); }, 260);
}
// Infobulle = texte du lien (utile en icônes seules).
function shellTitles() {
  for (const a of $$('#nav a')) { const s = a.querySelector('span'); if (s && s.textContent) a.title = s.textContent; }
}

// ---------- Sections pliables ----------
function applyFolds() {
  const folded = shellPrefs().folded || {};
  for (const h of $$('#nav .nav-sec')) {
    const key = h.dataset.i18n;
    const closed = Boolean(folded[key]);
    h.classList.toggle('closed', closed);
    h.setAttribute('aria-expanded', String(!closed));
    let el = h.nextElementSibling;
    while (el && !el.classList.contains('nav-sec')) {
      // le lien de la page ouverte reste visible même dans une section pliée
      if (el.tagName === 'A') el.classList.toggle('folded', closed && !el.classList.contains('active'));
      el = el.nextElementSibling;
    }
  }
}
function toggleFold(h) {
  const p = shellPrefs();
  p.folded = p.folded || {};
  p.folded[h.dataset.i18n] = !p.folded[h.dataset.i18n];
  shellSave(p);
  applyFolds();
  setTimeout(movePill, 220);
}

// ---------- Palette Ctrl+K ----------
let PAL = null;
function palItems(q) {
  const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const words = norm(q).split(/\s+/).filter(Boolean);
  // toutes les pages du menu, même d'un autre espace ou d'une section pliée, sauf celles interdites (admin, dev)
  const allowed = (a) => !(a.classList.contains('admin-only') && document.body.classList.contains('role-user')) && !(a.classList.contains('dev-only') && !document.body.classList.contains('dev-on'));
  const pages = $$('#nav a').filter(allowed)
    .map((a) => {
      const sec = (() => { let el = a.previousElementSibling; while (el && !el.classList.contains('nav-sec')) el = el.previousElementSibling; return el ? el.textContent : ''; })();
      return { kind: 'page', label: (a.querySelector('span') || a).textContent, sec, href: a.getAttribute('href'), icon: (a.querySelector('svg') || {}).outerHTML || '' };
    });
  const ico = (n) => (typeof icon === 'function' ? icon(n) : '');
  const admin = !document.body.classList.contains('role-user');
  const extra = [
    // Réglages : page d'admin, jamais proposée à un membre
    ...(admin ? [{ kind: 'page', label: t('nav.settings'), sec: t('navsec.app'), href: '#/settings', icon: ico('sliders') }] : []),
    { kind: 'page', label: t('nav.custom'), sec: t('navsec.app'), href: '#/custom', icon: ico('palette') },
    { kind: 'action', label: t(document.body.classList.contains('rail') ? 'shell.expand' : 'shell.collapse'), sec: t('shell.actions'), run: () => { const on = !document.body.classList.contains('rail'); const p = shellPrefs(); p.rail = on; shellSave(p); applyRail(on); } },
  ];
  const seen = new Set();
  const all = [...pages, ...extra].filter((x) => { const k = x.href || x.label; if (seen.has(k)) return false; seen.add(k); return true; });
  const hit = all.filter((x) => words.every((w) => norm(`${x.label} ${x.sec}`).includes(w)));
  // Les pages dont le nom correspond passent avant celles trouvées par leur section (tri stable).
  const byName = (x) => (words.every((w) => norm(x.label).includes(w)) ? (norm(x.label).startsWith(words[0] || '') ? 0 : 1) : 2);
  if (words.length) hit.sort((a, b) => byName(a) - byName(b));
  // recherche dans la bibliothèque : en premier seulement si aucune page ne correspond
  if (q.trim()) hit[hit.length ? 'push' : 'unshift']({ kind: 'search', label: t('shell.searchLib', { q: q.trim() }), sec: t('nav.library'), run: () => { location.hash = '#/library?q=' + encodeURIComponent(q.trim()); } });
  return hit.length > 12 ? [...hit.slice(0, 11), hit[hit.length - 1]] : hit;
}
function palRender() {
  const q = $('#pal-q').value;
  PAL.items = palItems(q);
  PAL.sel = Math.min(PAL.sel, Math.max(0, PAL.items.length - 1));
  // Sans recherche : liste groupée par section (titre de section une fois) ; avec recherche, la section reste à droite.
  const grouped = !q.trim();
  $('#pal-list').innerHTML = PAL.items.length ? PAL.items.map((x, i) => `${grouped && x.sec && (i === 0 || PAL.items[i - 1].sec !== x.sec) ? `<div class="pal-sec">${esc(x.sec)}</div>` : ''}<button class="pal-row ${i === PAL.sel ? 'on' : ''}" data-i="${i}" style="--i:${i}">
      <span class="pal-ic">${x.icon || (x.kind === 'search' ? '<svg class="line" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>' : '<svg class="line" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>')}</span>
      <b>${esc(x.label)}</b>${grouped ? '' : `<small>${esc(x.sec || '')}</small>`}</button>`).join('') : `<p class="pal-empty">${t('shell.nothing')}</p>`;
  const on = $('#pal-list .pal-row.on');
  if (on) on.scrollIntoView({ block: 'nearest' });
}
function palGo(i) {
  const x = PAL && PAL.items[i];
  palClose();
  if (!x) return;
  if (x.run) x.run(); else location.hash = x.href;
}
function palOpen() {
  if (PAL) return;
  const el = document.createElement('div');
  el.className = 'pal';
  el.innerHTML = `<div class="pal-back"></div><div class="pal-card" role="dialog" aria-modal="true">
    <label class="pal-in"><svg class="line" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>
      <input id="pal-q" placeholder="${esc(t('shell.palPh'))}" autocomplete="off" spellcheck="false"><kbd>${t('shell.kEsc')}</kbd></label>
    <div class="pal-list" id="pal-list"></div>
    <div class="pal-foot"><span><kbd>↑</kbd><kbd>↓</kbd> ${t('shell.move')}</span><span><kbd>${t('shell.kEnter')}</kbd> ${t('shell.open')}</span></div></div>`;
  document.body.append(el);
  PAL = { el, items: [], sel: 0 };
  // Apparition animée ; la cascade des lignes ne joue qu'à l'ouverture (pas à chaque lettre tapée).
  el.classList.add('anim');
  setTimeout(() => el.classList.remove('anim'), 450);
  requestAnimationFrame(() => el.classList.add('in'));
  const q = $('#pal-q');
  q.focus();
  palRender();
  q.oninput = () => { PAL.sel = 0; palRender(); };
  q.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); PAL.sel = (PAL.sel + 1) % Math.max(1, PAL.items.length); palRender(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); PAL.sel = (PAL.sel - 1 + PAL.items.length) % Math.max(1, PAL.items.length); palRender(); }
    else if (e.key === 'Enter') { e.preventDefault(); palGo(PAL.sel); }
    else if (e.key === 'Escape') { e.preventDefault(); palClose(); }
  };
  el.querySelector('.pal-back').onclick = palClose;
  $('#pal-list').onclick = (e) => { const r = e.target.closest('.pal-row'); if (r) palGo(Number(r.dataset.i)); };
  $('#pal-list').onmousemove = (e) => { const r = e.target.closest('.pal-row'); if (r && Number(r.dataset.i) !== PAL.sel) { PAL.sel = Number(r.dataset.i); $$('#pal-list .pal-row').forEach((b, i) => b.classList.toggle('on', i === PAL.sel)); } };
}
function palClose() {
  if (!PAL) return;
  const el = PAL.el;
  PAL = null;
  // La palette qui part ne garde ni ses id ni les clics : une palette rouverte tout de suite reste la seule active.
  el.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  el.style.pointerEvents = 'none';
  el.classList.remove('in');
  setTimeout(() => el.remove(), 200);
}

// ---------- Sélecteur d'espaces : icônes du kit ----------
const SPACE_ICONS = { create: 'wand', resources: 'library', cowork: 'cowork', forge: 'forge' };
function spaceIcons() {
  if (typeof icon !== 'function') return;
  for (const b of $$('#space-switch button')) {
    const s = b.querySelector('.sw-ic');
    if (s && !s.firstChild) s.innerHTML = icon(SPACE_ICONS[b.dataset.space] || 'dot');
  }
}

// ---------- Mise en route ----------
(function shellInit() {
  spaceIcons();
  if (typeof moveSpacePill === 'function') requestAnimationFrame(moveSpacePill);
  // Les polices chargées changent la largeur des boutons : la pastille se recale.
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (typeof moveSpacePill === 'function') moveSpacePill(); movePill(); });
  const p = shellPrefs();
  applyRail(Boolean(p.rail));
  shellTitles();
  applyFolds();
  const rb = $('#rail-btn');
  if (rb) rb.onclick = () => { const on = !document.body.classList.contains('rail'); const q = shellPrefs(); q.rail = on; shellSave(q); applyRail(on); };
  for (const h of $$('#nav .nav-sec')) {
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    h.onclick = () => toggleFold(h);
    h.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleFold(h); } };
  }
  // Textes du menu changés (langue) : infobulles à jour.
  new MutationObserver(() => shellTitles()).observe($('#nav'), { subtree: true, characterData: true, childList: true });
  window.addEventListener('hashchange', () => setTimeout(applyFolds, 0));
  // Barre du haut : fond en verre dès qu'on fait défiler.
  const top = $('.topbar');
  const onScroll = () => top && top.classList.toggle('scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();
  // Ctrl+K : palette (le champ de recherche reste accessible avec « / »).
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); e.stopImmediatePropagation(); PAL ? palClose() : palOpen(); }
    else if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName) && !document.activeElement.isContentEditable) { e.preventDefault(); $('#search').focus(); }
  }, true);
  const kb = $('.search kbd');
  if (kb) { kb.style.cursor = 'pointer'; kb.onclick = (e) => { e.preventDefault(); palOpen(); }; }
})();
