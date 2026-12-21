// Refonte 2.43 : code de la zone « startup ». Chargé après app.js.
// Écran de connexion (icônes, langues, champ d'ID), entrée animée dans l'app et visite de bienvenue.
(() => {
  const login = document.getElementById('login');
  if (!login) return;

  // ---------- Icônes du kit dans l'écran de connexion ----------
  for (const el of login.querySelectorAll('[data-ico]')) el.innerHTML = icon(el.dataset.ico);

  // ---------- Langues : 4 pastilles (le <select id="login-lang"> reste pour app.js et i18n.js) ----------
  const langs = document.getElementById('st-langs');
  function drawLangs() {
    langs.innerHTML = LANGS.map(([k, l]) => `<button type="button" data-lang="${k}" title="${esc(l)}" class="${k === LANG ? 'on' : ''}" aria-pressed="${k === LANG}">${k.toUpperCase()}</button>`).join('');
  }
  drawLangs();
  // Langue changée ailleurs (menu, premier lancement) : applyStatic() met à jour <html lang>.
  new MutationObserver(drawLangs).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  langs.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (!b || b.dataset.lang === LANG) return;
    setLang(b.dataset.lang);
    // Les textes changent : petit fondu pour que ce ne soit pas brutal.
    login.classList.remove('st-relang');
    void login.offsetWidth;
    login.classList.add('st-relang');
  });

  // ---------- Champ d'ID : majuscules et tirets automatiques ----------
  // Membres : RDH-XXXX-XXXX-XXXX. Admins : ADMIN-XXXX-… (jamais coupés ni raccourcis).
  const input = document.getElementById('login-code');
  const field = document.getElementById('st-field');
  function formatId(value, typing) {
    const raw = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!raw) return '';
    for (const [pre, max] of [['ADMIN', Infinity], ['RDH', 12]]) {
      if (raw.length <= pre.length && pre.startsWith(raw)) return raw + (raw === pre && typing ? '-' : '');
      if (raw.startsWith(pre)) return group(pre, raw.slice(pre.length), max, typing && max !== Infinity);
    }
    // Tapé sans préfixe : c'est un ID membre.
    return group('RDH', raw, 12, typing);
  }
  function group(pre, body, max, typing) {
    const b = body.slice(0, max);
    const out = pre + '-' + (b.match(/.{1,4}/g) || []).join('-');
    return out + (typing && b.length && b.length % 4 === 0 && b.length < max ? '-' : '');
  }
  const complete = (v) => /^RDH-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(v) || /^ADMIN(-[A-Z0-9]{4}){5,}$/.test(v);
  input.addEventListener('input', (e) => {
    const pos = input.selectionStart;
    if (pos !== null && pos < input.value.length) {
      // Correction au milieu de l'ID : on met juste en majuscules, sans déplacer le curseur.
      input.value = input.value.toUpperCase();
      input.setSelectionRange(pos, pos);
    } else {
      input.value = formatId(input.value, e.inputType === 'insertText');
    }
    field.classList.toggle('full', complete(input.value));
    field.classList.toggle('long', input.value.length > 20);
    field.classList.toggle('filled', Boolean(input.value));
    field.classList.remove('bad');
    document.getElementById('login-err').classList.remove('on');
  });

  // Bouton « Coller » : l'ID vient presque toujours de Discord.
  document.getElementById('st-paste').addEventListener('click', async () => {
    let text = '';
    try { text = await navigator.clipboard.readText(); } catch {}
    input.focus();
    if (!text.trim()) return;
    input.value = text.trim();
    input.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }));
  });

  // ---------- Entrée dans l'app juste après la connexion ----------
  let fresh = false;
  try { fresh = sessionStorage.getItem('rovex-login-ok') === '1'; sessionStorage.removeItem('rovex-login-ok'); } catch {}
  if (fresh) {
    document.body.classList.add('st-enter');
    setTimeout(() => document.body.classList.remove('st-enter'), 1200);
  }

  // ---------- Visite de bienvenue (une seule fois) ----------
  const SEEN = 'rovex-welcome-243';
  const seen = () => { try { return localStorage.getItem(SEEN) === '1'; } catch { return true; } };
  let open = false;
  let timer = null;

  // Écran 2 : bouton pour brancher Claude, ou son état s'il est déjà branché.
  const mcp = () => (typeof MCP !== 'undefined' && MCP ? MCP : {});
  const claudeState = () => mcp().state || (mcp().connected ? 'active' : 'none');
  const claudeLinked = () => claudeState() !== 'none' && typeof claudeStateLabel === 'function';
  function claude() {
    const m = mcp();
    const st = claudeState();
    if (!claudeLinked()) {
      return `<a class="btn primary st-plug" href="#/connect" data-go>${icon('connect')}${t('st.w2.cta')}</a><small class="st-note">${t('st.w2.note')}</small>`;
    }
    return `<a class="btn st-plug" href="#/connect" data-go>${icon('connect')}${t('st.w2.seen')}</a>
      <div class="st-pills st-state">${uiChip(esc(claudeStateLabel(m)), st === 'active' ? 'ok' : 'warn')}</div>`;
  }

  function slides() {
    const tool = (ico, route, title, text) => `<a class="st-tool" href="#/${route}" data-go>${icon(ico)}<b>${t(title)}</b><small>${t(text)}</small></a>`;
    return [
      `<div class="st-art st-art-hub"><span class="st-art-logo"><img src="logo.png" alt=""></span>
        <span class="st-orbit">${['library', 'examples', 'skills', 'textures'].map((i) => `<i>${icon(i)}</i>`).join('')}</span></div>
       <h2>${t('st.w1.title')}</h2><p>${t('st.w1.text')}</p>
       <div class="st-pills">${uiChip(t('st.w1.p1'), 'accent', 'library')}${uiChip(t('st.w1.p2'), 'accent', 'examples')}${uiChip(t('st.w1.p3'), 'accent', 'skills')}</div>`,
      `<div class="st-art st-art-plug"><span class="st-node">${icon('chat')}<small>Claude</small></span><span class="st-wire"><i></i></span><span class="st-node rx"><img src="logo.png" alt=""><small>Rovex</small></span></div>
       <h2>${t(claudeLinked() ? 'st.w2.titleOk' : 'st.w2.title')}</h2><p>${t('st.w2.text')}</p>
       ${claude()}`,
      `<h2>${t('st.w3.title')}</h2><p>${t('st.w3.text')}</p>
       <div class="st-tools">
         ${tool('robloxstudio', 'robloxstudio', 'st.w3.studio', 'st.w3.studioText')}
         ${tool('blender', 'blender', 'st.w3.blender', 'st.w3.blenderText')}
         ${tool('image', 'studio', 'st.w3.images', 'st.w3.imagesText')}
         ${tool('channels', 'channels', 'st.w3.yt', 'st.w3.ytText')}
       </div>`,
    ];
  }

  function welcome() {
    if (open || !document.body || !login.hidden) return;
    open = true;
    try { localStorage.setItem(SEEN, '1'); } catch {}
    const list = slides();
    let i = 0;
    const box = document.createElement('div');
    box.className = 'st-welcome';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', t('st.w1.title'));
    box.innerHTML = `<div class="st-w-card">
      <button class="icon-btn st-w-x" type="button" data-close title="${esc(t('st.w.skip'))}">${icon('x')}</button>
      <div class="st-w-step"></div>
      <div class="st-w-body"></div>
      <div class="st-w-foot">
        <button class="btn st-w-skip" type="button" data-close>${t('st.w.skip')}</button>
        <div class="st-dots">${list.map((_, n) => `<button type="button" data-dot="${n}" aria-label="${n + 1}"></button>`).join('')}</div>
        <div class="st-w-nav"><button class="btn st-w-prev" type="button">${icon('arrow-left')}</button><button class="btn primary st-w-next" type="button"></button></div>
      </div></div>`;
    document.body.append(box);
    const body = box.querySelector('.st-w-body');

    function show(n, dir = 1) {
      i = Math.max(0, Math.min(list.length - 1, n));
      body.style.setProperty('--dir', dir);
      body.innerHTML = `<div class="st-slide st-slide-${i + 1}">${list[i]}</div>`;
      box.querySelector('.st-w-step').textContent = t('st.w.step', { n: i + 1, total: list.length });
      box.querySelectorAll('[data-dot]').forEach((d, n2) => d.classList.toggle('on', n2 === i));
      box.querySelector('.st-w-prev').hidden = i === 0;
      const last = i === list.length - 1;
      box.querySelector('.st-w-next').innerHTML = last ? `${t('st.w.go')}${icon('check')}` : `${t('st.w.next')}${icon('arrow-right')}`;
      box.querySelector('.st-w-skip').style.visibility = last ? 'hidden' : '';
    }
    function close() {
      if (!box.isConnected || box.classList.contains('out')) return;
      box.classList.add('out');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => { box.remove(); open = false; }, 320);
    }
    function onKey(e) {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') show(i + 1, 1);
      else if (e.key === 'ArrowLeft') show(i - 1, -1);
    }
    box.addEventListener('click', (e) => {
      if (e.target === box || e.target.closest('[data-close]')) return close();
      if (e.target.closest('[data-go]')) return close(); // le lien change de page tout seul
      const dot = e.target.closest('[data-dot]');
      if (dot) return show(+dot.dataset.dot, +dot.dataset.dot >= i ? 1 : -1);
      if (e.target.closest('.st-w-prev')) return show(i - 1, -1);
      if (e.target.closest('.st-w-next')) return i === list.length - 1 ? close() : show(i + 1, 1);
    });
    document.addEventListener('keydown', onKey, true);
    show(0);
    setTimeout(() => box.querySelector('.st-w-next').focus(), 60);
  }
  window.rovexWelcome = welcome; // pour la revoir depuis la console ou un futur bouton

  // Échap pressé juste avant (pop-up fermée au démarrage) : on ne surgit pas, la visite attendra le prochain lancement.
  let lastEsc = 0;
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') lastEsc = Date.now(); }, true);
  function maybeWelcome() {
    if (seen() || open || timer) return;
    timer = setTimeout(() => { timer = null; if (!seen() && Date.now() - lastEsc > 8000) welcome(); }, fresh ? 900 : 600);
  }

  // Branchement sans toucher à renderSession : on l'enveloppe.
  const rs = renderSession;
  renderSession = function () {
    const r = rs.apply(this, arguments);
    maybeWelcome();
    return r;
  };
  // Session déjà affichée avant le chargement de ce fichier : on lance quand même la visite.
  if (typeof SESSION !== 'undefined' && SESSION && SESSION.loggedIn && document.getElementById('side-user').childElementCount) maybeWelcome();
})();
