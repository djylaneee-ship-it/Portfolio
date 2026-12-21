// Studio d'images (refonte 2.43) : miniatures Roblox à fort CTR, icônes de jeu, images libres et textures,
// galerie des créations ; et pages Textures VFX / Textures de build. Fonctions déplacées d'app.js
// (genCard, quotaText, renderStudio, renderTextures). Le titre des miniatures est posé ici, sur un canvas.
const IM = { tab: 'thumb', variants: [], vformat: 'thumbnail', edit: null, busy: false, last: [], filter: '', form: {}, notes: [] };
try { IM.tab = localStorage.getItem('rovex-im-tab') || 'thumb'; } catch {}

const IM_TABS = () => [['thumb', t('im.tab.thumb'), 'image'], ['icon', t('im.tab.icon'), 'gamepad'], ['free', t('im.tab.free'), 'wand'], ['texture', t('im.tab.texture'), 'textures']];
const IM_GENRES = ['simulator', 'obby', 'horror', 'tycoon', 'combat', 'td', 'other'];
// Palettes proposées (mêmes clés que thumbgen.js) et la couleur de leur pastille.
const IM_PALETTES = { '': ['#7C3AED', '#A78BFA'], vivid: ['#FACC15', '#38BDF8'], neon: ['#84CC16', '#E879F9'], dark: ['#0F766E', '#DC2626'], gold: ['#EAB308', '#059669'], fire: ['#9333EA', '#F97316'], royal: ['#1D4ED8', '#EAB308'] };
const IM_COLORS = ['#FFFFFF', '#FDE047', '#FB923C', '#4ADE80', '#38BDF8', '#F472B6'];
const IM_KIND_OF = (r) => (r.tags || []).find((x) => ['icon', 'ui', 'thumbnail', 'texture', 'vfx', 'art'].includes(x)) || '';
const IM_FILTERS = [['', 'im.g.all'], ['thumbnail', 'im.g.thumbs'], ['icon', 'im.g.icons'], ['img', 'im.g.images'], ['texture', 'im.g.textures']];
const imInFilter = (r, f) => !f || (f === 'img' ? ['ui', 'art', 'vfx', ''].includes(IM_KIND_OF(r)) : IM_KIND_OF(r) === f);

// Message d'erreur lisible : clé « im.err.* » si on la connaît, sinon le message du serveur.
const imErr = (e) => (e && e.key && has('im.err.' + e.key) ? t('im.err.' + e.key) : (e && e.message) || t('err.generic'));

function quotaText(q) {
  if (!q || !q.ok) return '';
  return q.unlimited ? t('st.unlimited') : t('st.left', { n: Math.max(0, q.limit - q.used), limit: q.limit });
}

// Carte de la galerie (créations IA de la bibliothèque).
function genCard(r) {
  const kind = IM_KIND_OF(r);
  const wide = kind === 'thumbnail';
  const final = (r.tags || []).includes('final');
  return `<article class="gen-card im-card ${wide ? 'wide' : ''}" data-id="${r.id}">
    <button type="button" class="gen-media im-media ${wide ? '' : 'checker'}" data-im="open" title="${esc(t('im.open'))}"><img src="/media/${esc(r.file)}" alt="" loading="lazy"></button>
    <div class="im-acts">
      ${wide || kind === 'icon' ? `<button type="button" class="icon-btn" data-im="title" title="${esc(t('im.addTitle'))}">${icon('edit')}</button>` : ''}
      <a class="icon-btn" href="/media/${esc(r.file)}" download="${esc(r.file)}" title="${esc(t('st.download'))}">${icon('download')}</a>
      <button type="button" class="icon-btn" data-im="copy" title="${esc(t('im.copyImg'))}">${icon('copy')}</button>
      <button type="button" class="icon-btn" data-im="roblox" title="${esc(t('im.toRoblox'))}">${icon('upload')}</button>
      <button type="button" class="icon-btn danger" data-im="del" title="${esc(t('delete'))}">${icon('trash')}</button>
    </div>
    <div class="gen-meta im-meta">
      <b title="${esc(r.description || '')}">${esc(r.title)}</b>
      <span class="im-sub">${kind ? `<span class="im-kind">${esc(t('st.k.' + kind))}</span>` : ''}${final ? `<span class="im-kind final">${esc(t('im.final'))}</span>` : ''}<span>${esc(ago(r.addedAt || r.createdAt || r.at || ''))}</span></span>
    </div>
  </article>`;
}

async function renderStudio() {
  const [g, th] = await Promise.all([api('/gen'), api('/gen/thumb').catch(() => null)]);
  IM.g = g;
  IM.th = th || { cloudflare: {}, pollinations: {}, shared: g.available };
  const q = g.quota && g.quota.image;
  if (!IM_TABS().some(([id]) => id === IM.tab)) IM.tab = 'thumb';
  view.innerHTML = `
    ${pageHead(t('navsec.create'), t('im.title'), t('im.sub'), `<div class="im-head-chips" id="im-head">${imHead()}</div>`)}
    <div class="im-tabs-row">${uiTabs(IM_TABS(), IM.tab, 'im-tabs')}</div>
    <div class="im-body" id="im-body"></div>
    <section class="im-gallery-sec">
      <div class="section-head im-gal-head"><h2>${t('im.history')}</h2><div class="im-chips" id="im-gfilter"></div></div>
      <div class="gen-grid im-gallery" id="im-gallery"></div>
    </section>
    ${isAdmin() && g.available ? `<details class="panel im-admin"><summary>${icon('admin')} ${t('st.limTitle')}</summary>
      <p class="muted">${t('st.limText')}</p>
      <div class="row"><label class="lim">${t('st.limImg')} <input class="input" id="lim-img" type="number" min="0" max="1000" value="${q && q.limit != null ? q.limit : 20}"></label>
        <button class="btn primary" id="lim-save">${t('save')}</button></div>
    </details>` : ''}`;
  $$('.im-tabs [data-tab]').forEach((b) => b.onclick = () => {
    if (IM.busy) return toast(t('im.wait'), true);
    IM.tab = b.dataset.tab;
    try { localStorage.setItem('rovex-im-tab', IM.tab); } catch {}
    $$('.im-tabs [data-tab]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-selected', x === b); });
    imBody();
  });
  const ls = $('#lim-save');
  if (ls) ls.onclick = async () => {
    try { await api('/gen/limits', { method: 'PUT', body: { images: $('#lim-img').value } }); toast(t('toast.saved')); }
    catch (e) { toast(e.message, true); }
  };
  imBody();
  imGallery();
}

// Pastilles de l'en-tête : quota du jour et état de l'IA d'images (générateur Rovex ou clé de l'utilisateur).
function imHead() {
  const g = IM.g;
  const q = g.quota && g.quota.image;
  const own = IM.th.cloudflare.set || IM.th.pollinations.set;
  return `${g.available && q ? uiChip(esc(quotaText(q)), 'accent', 'clock') : ''}${g.available || own ? uiChip(t('im.ready'), 'ok') : `<a href="#" class="im-keys-go" title="${esc(t('im.keysGo'))}">${uiChip(t('im.off'), 'warn', 'alert')}</a>`}`;
}

// ---------- Corps de l'onglet ----------
function imBody() {
  const box = $('#im-body');
  if (!box) return;
  box.classList.remove('im-in');
  void box.offsetWidth;
  box.classList.add('im-in');
  if (IM.tab === 'thumb' || IM.tab === 'icon') imThumbTab(box, IM.tab === 'icon' ? 'icon' : 'thumbnail');
  else imFreeTab(box, IM.tab === 'texture');
}

function imThumbTab(box, format) {
  const f = IM.form;
  const g = IM.g;
  const own = IM.th.cloudflare.set || IM.th.pollinations.set;
  const can = g.available || own;
  const icon1 = format === 'icon';
  box.innerHTML = `<div class="im-grid">
    <div class="im-col">
      <form class="panel im-form" id="im-tform" autocomplete="off">
        <div class="im-ph"><h3>${icon(icon1 ? 'gamepad' : 'image')} ${t(icon1 ? 'im.iconTitle' : 'im.thumbTitle')}</h3><p class="muted">${t(icon1 ? 'im.iconSub' : 'im.thumbSub')}</p></div>
        <div class="field"><label for="im-game">${t('im.f.game')}</label><input class="input" id="im-game" maxlength="60" value="${esc(f.game || '')}" placeholder="${esc(t('im.f.gamePh'))}"></div>
        <div class="field"><label>${t('im.f.genre')}</label><div class="im-chips" id="im-genre">${IM_GENRES.map((x) => `<button type="button" class="im-chip ${(f.genre || 'simulator') === x ? 'on' : ''}" data-v="${x}">${t('im.genre.' + x)}</button>`).join('')}</div></div>
        <div class="field"><label for="im-scene">${t('im.f.scene')}</label><textarea class="input" id="im-scene" rows="2" maxlength="300" placeholder="${esc(t('im.f.scenePh'))}">${esc(f.scene || '')}</textarea></div>
        <div class="field"><label for="im-char">${t('im.f.char')}</label><input class="input" id="im-char" maxlength="160" value="${esc(f.character || '')}" placeholder="${esc(t('im.f.charPh'))}"></div>
        ${icon1 ? '' : `<div class="field"><label for="im-text">${t('im.f.text')} <small class="muted">${t('im.f.textHint')}</small></label><input class="input" id="im-text" maxlength="28" value="${esc(f.text || '')}" placeholder="${esc(t('im.f.textPh'))}"></div>`}
        <div class="field"><label>${t('im.f.palette')}</label><div class="im-chips" id="im-pal">${Object.entries(IM_PALETTES).map(([k, [a, b]]) => `<button type="button" class="im-chip im-sw ${(f.palette || '') === k ? 'on' : ''}" data-v="${k}" title="${esc(t('im.pal.' + (k || 'auto')))}"><i style="background:linear-gradient(135deg,${a} 50%,${b} 50%)"></i>${t('im.pal.' + (k || 'auto'))}</button>`).join('')}</div></div>
        <div class="im-form-foot">
          <div class="im-seg" id="im-count" title="${esc(t('im.f.count'))}">${[2, 3, 4].map((n) => `<button type="button" class="${(f.count || 4) === n ? 'on' : ''}" data-v="${n}">${n}</button>`).join('')}<span>${t('im.f.variants')}</span></div>
          <button class="btn primary" id="im-tgo" ${can ? '' : 'disabled'}>${icon('spark')} ${t('im.generate')}</button>
        </div>
        ${can ? `<p class="im-note">${icon('info')} ${t(icon1 ? 'im.noteIcon' : 'im.noteThumb')}</p>` : `<p class="im-note warn">${icon('alert')} <span>${t('im.needEngine')} <a href="#" class="im-keys-go">${t('im.keysGo')}</a></span></p>`}
      </form>
    </div>
    <div class="im-col">
      ${can ? '' : imKeysPanel()}
      <div class="panel im-stage" id="im-stage"></div>
      ${imChecklist(format)}
      ${can ? imKeysPanel() : ''}
    </div>
  </div>`;
  const pick = (sel, key) => $$(`#${sel} [data-v]`).forEach((b) => b.onclick = () => {
    $$(`#${sel} [data-v]`).forEach((x) => x.classList.toggle('on', x === b));
    IM.form[key] = key === 'count' ? Number(b.dataset.v) : b.dataset.v;
  });
  pick('im-genre', 'genre');
  pick('im-pal', 'palette');
  pick('im-count', 'count');
  const keep = () => Object.assign(IM.form, { game: $('#im-game').value, scene: $('#im-scene').value, character: $('#im-char').value, ...($('#im-text') ? { text: $('#im-text').value } : {}) });
  ['#im-game', '#im-scene', '#im-char', '#im-text'].forEach((s) => { const el = $(s); if (el) el.oninput = keep; });
  $('#im-tform').onsubmit = async (e) => {
    e.preventDefault();
    if (IM.busy) return toast(t('im.wait'), true);
    keep();
    if (!`${f.game || ''}${f.scene || ''}${f.character || ''}`.trim()) return toast(t('im.err.thumbEmptyForm'), true);
    await imGenerateThumb(format);
  };
  imKeysBind();
  imStage(format);
}

// Panneau d'aperçu : variantes, éditeur du titre, ou état vide / chargement.
function imStage(format) {
  const st = $('#im-stage');
  if (!st) return;
  if (IM.busy) {
    const n = IM.form.count || 4;
    st.innerHTML = `<div class="im-ph"><h3>${icon('spark')} ${t('im.working')}</h3><p class="muted" id="im-timer">${t('im.workingSub', { s: 0 })}</p></div>
      <div class="im-variants ${format === 'icon' ? 'sq' : ''}">${Array.from({ length: n }, (_, i) => `<div class="im-var skel" style="--i:${i}"></div>`).join('')}</div>`;
    return;
  }
  if (IM.edit && IM.edit.format === format) return imEditor(st);
  const vs = IM.vformat === format ? IM.variants : [];
  if (!vs.length) {
    st.innerHTML = uiEmpty({ ico: format === 'icon' ? 'gamepad' : 'image', title: t('im.stageEmpty'), text: t(format === 'icon' ? 'im.stageEmptyIcon' : 'im.stageEmptyText') });
    return;
  }
  st.innerHTML = `<div class="im-ph row-between"><div><h3>${icon('layers')} ${t('im.variantsTitle', { n: vs.length })}</h3><p class="muted">${t('im.variantsSub')}</p></div>
      <div class="im-head-chips">${IM.provider ? uiChip(esc(t('im.via.' + IM.provider)), IM.provider === 'rovex' ? 'muted' : 'accent', 'spark') : ''}</div></div>
    ${IM.notes.some((k) => has('im.note.' + k)) ? `<p class="im-note warn">${icon('info')} ${IM.notes.filter((k) => has('im.note.' + k)).map((k) => esc(t('im.note.' + k))).join(' · ')}</p>` : ''}
    <div class="im-variants ${format === 'icon' ? 'sq' : ''}">${vs.map((v, i) => `<button type="button" class="im-var" data-v="${i}" style="--i:${i}">
      <img src="${esc(v.url)}" alt="">
      <span class="im-var-tag">${t(v.side === 'right' ? 'im.heroRight' : 'im.heroLeft')} · ${esc(t('im.emo.' + v.emotion) || v.emotion)}</span>
      <span class="im-var-go">${icon('edit')} ${t(format === 'icon' ? 'im.finish' : 'im.addTitle')}</span></button>`).join('')}</div>`;
  $$('#im-stage [data-v]').forEach((b) => b.onclick = () => {
    const v = vs[Number(b.dataset.v)];
    imOpenEditor({ url: v.url, format, side: v.side === 'right' ? 'left' : 'right', prompt: v.prompt || '' });
  });
}

async function imGenerateThumb(format) {
  const f = IM.form;
  IM.busy = true;
  IM.edit = null;
  imStage(format);
  imReveal($('#im-stage'));
  const btn = $('#im-tgo');
  if (btn) { btn.disabled = true; btn.innerHTML = `<i class="spinner"></i> ${t('im.working')}`; }
  const t0 = Date.now();
  const timer = setInterval(() => { const el = $('#im-timer'); if (el) el.textContent = t('im.workingSub', { s: Math.round((Date.now() - t0) / 1000) }); }, 1000);
  try {
    const out = await api('/gen/thumb', { method: 'POST', body: { format, game: f.game, genre: f.genre || 'simulator', scene: f.scene, character: f.character, palette: f.palette || '', count: f.count || 4, label: t(format === 'icon' ? 'im.tab.icon' : 'im.tab.thumb') } });
    IM.variants = out.items;
    IM.vformat = format;
    IM.provider = out.provider;
    IM.notes = out.notes || [];
    toast(t('st.done', { n: out.items.length }));
    imGallery(true);
  } catch (e) {
    toast(imErr(e), true);
  } finally {
    clearInterval(timer);
    IM.busy = false;
    if ($('#im-stage')) {
      imStage(format);
      const b = $('#im-tgo');
      if (b) { b.disabled = false; b.innerHTML = `${icon('spark')} ${t('im.generate')}`; }
    }
  }
}

// Conseils CTR (recherche : Creator Hub, DevForum, retours de la communauté).
function imChecklist(format) {
  const keys = format === 'icon' ? ['i1', 'i2', 'i3', 'i4', 'i5'] : ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
  return `<details class="panel im-check" open><summary>${icon('target')} ${t('im.ctrTitle')}</summary>
    <ul>${keys.map((k, i) => `<li style="--i:${i}">${icon(k === 'c7' || k === 'i5' ? 'alert' : 'check')}<span>${t('im.ctr.' + k)}</span></li>`).join('')}</ul>
    <p class="im-note">${icon('trending')} ${t('im.ctrBench')}</p>
  </details>`;
}

// Clés gratuites de l'utilisateur (gardées sur son PC) : Cloudflare Workers AI, puis Pollinations.
function imKeysPanel() {
  const cf = IM.th.cloudflare || {};
  const po = IM.th.pollinations || {};
  return `<details class="panel im-keys" ${cf.set || po.set || IM.g.available ? '' : 'open'}>
    <summary>${icon('key')} ${t('im.keysTitle')} <span class="im-head-chips">${cf.set ? uiChip('Cloudflare', 'ok') : ''}${po.set ? uiChip('Pollinations', 'ok') : ''}${!cf.set && !po.set ? (IM.g.available ? uiChip(t('im.keysNone'), 'muted') : uiChip(t('im.keysNeeded'), 'warn', 'alert')) : ''}</span></summary>
    <p class="muted">${t('im.keysText')}</p>
    <div class="im-key">
      <div class="row-between"><b>${t('im.cfTitle')}</b>${cf.set ? `<button type="button" class="btn small" data-clear="cloudflare">${t('im.keyClear')}</button>` : ''}</div>
      <small class="muted">${t('im.cfText')}</small>
      <div class="im-key-row"><input class="input" id="im-cf-acc" placeholder="${esc(cf.set ? cf.account : t('im.cfAccount'))}" spellcheck="false">
        <input class="input" id="im-cf-tok" type="password" placeholder="${esc(cf.set ? '••••••••' : t('im.cfToken'))}" spellcheck="false"></div>
      <small><a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener">${icon('external')} ${t('im.cfGet')}</a></small>
    </div>
    <div class="im-key">
      <div class="row-between"><b>${t('im.poTitle')}</b>${po.set ? `<button type="button" class="btn small" data-clear="pollinations">${t('im.keyClear')}</button>` : ''}</div>
      <small class="muted">${t('im.poText')}</small>
      <div class="im-key-row"><input class="input" id="im-po-key" type="password" placeholder="${esc(po.set ? po.key : 'sk_…')}" spellcheck="false"></div>
      <small><a href="https://enter.pollinations.ai" target="_blank" rel="noopener">${icon('external')} ${t('im.poGet')}</a></small>
    </div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn primary" id="im-keys-save">${t('save')}</button></div>
  </details>`;
}

function imKeysBind() {
  $$('.im-keys-go').forEach((a) => a.onclick = (e) => {
    e.preventDefault();
    const d = $('.im-keys');
    if (!d) return;
    d.open = true;
    d.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  });
  const save = $('#im-keys-save');
  if (!save) return;
  const done = (th) => {
    IM.th = { ...IM.th, ...th };
    toast(t('toast.saved'));
    const h = $('#im-head');
    if (h) h.innerHTML = imHead();
    imBody();
    imKeysBind();
  };
  save.onclick = async () => {
    try { done(await api('/gen/thumb/keys', { method: 'PUT', body: { cfAccount: $('#im-cf-acc').value, cfToken: $('#im-cf-tok').value, polliKey: $('#im-po-key').value } })); }
    catch (e) { toast(imErr(e), true); }
  };
  $$('.im-keys [data-clear]').forEach((b) => b.onclick = async () => {
    try { done(await api('/gen/thumb/keys', { method: 'PUT', body: { clear: b.dataset.clear } })); } catch (e) { toast(imErr(e), true); }
  });
}

// ---------- Éditeur du titre (posé par Rovex, pas par l'IA) ----------
function imOpenEditor(o) {
  IM.edit = { text: o.format === 'icon' ? '' : (IM.form.text || ''), color: IM_COLORS[1], size: o.format === 'icon' ? 0.2 : 0.16, y: o.format === 'icon' ? 0.8 : 0.42, ...o };
  if (IM.tab !== (o.format === 'icon' ? 'icon' : 'thumb')) {
    IM.tab = o.format === 'icon' ? 'icon' : 'thumb';
    $$('.im-tabs [data-tab]').forEach((x) => x.classList.toggle('on', x.dataset.tab === IM.tab));
    imBody();
  } else imStage(o.format);
  imReveal($('#im-stage'));
}

// Fait défiler jusqu'au panneau d'aperçu s'il n'est pas bien visible (barre du haut comprise : scroll-margin-top).
function imReveal(el) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.top < 140 || r.top > innerHeight * 0.6) el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

function imEditor(st) {
  const e = IM.edit;
  const icon1 = e.format === 'icon';
  st.innerHTML = `<div class="im-ph row-between"><div><h3>${icon('edit')} ${t(icon1 ? 'im.edIconTitle' : 'im.edTitle')}</h3><p class="muted">${t(icon1 ? 'im.edIconSub' : 'im.edSub')}</p></div>
      <button type="button" class="btn small" id="im-back">${icon('arrow-left')} ${t('im.back')}</button></div>
    <div class="im-canvas ${icon1 ? 'sq' : ''}"><canvas id="im-cv" width="${icon1 ? 512 : 1920}" height="${icon1 ? 512 : 1080}"></canvas></div>
    <div class="im-ed">
      <div class="field"><label for="im-ed-text">${t('im.f.text')}</label><input class="input" id="im-ed-text" maxlength="28" value="${esc(e.text)}" placeholder="${esc(t(icon1 ? 'im.edIconPh' : 'im.f.textPh'))}"></div>
      <div class="im-ed-row">
        <div class="field"><label>${t('im.ed.color')}</label><div class="im-colors">${IM_COLORS.map((c) => `<button type="button" class="${c === e.color ? 'on' : ''}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join('')}</div></div>
        <div class="field" ${icon1 ? 'hidden' : ''}><label>${t('im.ed.side')}</label><div class="im-seg" id="im-side">${['left', 'center', 'right'].map((s) => `<button type="button" class="${e.side === s ? 'on' : ''}" data-v="${s}">${t('im.ed.' + s)}</button>`).join('')}</div></div>
        <div class="field"><label for="im-ed-size">${t('im.ed.size')}</label><input type="range" id="im-ed-size" min="0.12" max="0.26" step="0.01" value="${e.size}"></div>
        <div class="field"><label for="im-ed-y">${t('im.ed.height')}</label><input type="range" id="im-ed-y" min="0.15" max="0.85" step="0.01" value="${e.y}"></div>
      </div>
      <div class="im-read"><div class="im-read-prev"><canvas id="im-p1"></canvas><small>${icon1 ? '150 px' : '300 px'}</small></div><div class="im-read-prev"><canvas id="im-p2"></canvas><small>${icon1 ? '64 px' : '150 px'}</small></div>
        <div class="im-read-txt"><b>${t('im.readTitle')}</b><span id="im-contrast"></span></div></div>
      ${e.prompt ? `<details class="im-promptbox"><summary>${icon('terminal')} ${t('im.promptUsed')}</summary><pre>${esc(e.prompt)}</pre><button type="button" class="btn small" id="im-cp-prompt">${icon('copy')} ${t('im.copyPrompt')}</button></details>` : ''}
      <div class="im-ed-foot">
        <button type="button" class="btn" id="im-save">${icon('folders')} ${t('im.saveGallery')}</button>
        <button type="button" class="btn primary" id="im-dl">${icon('download')} ${t(icon1 ? 'im.dlIcon' : 'im.dlThumb')}</button>
      </div>
    </div>`;
  const img = new Image();
  img.onload = () => imRedraw(img);
  img.onerror = () => toast(t('err.generic'), true);
  img.src = e.url;
  const redraw = () => img.complete && img.naturalWidth && imRedraw(img);
  $('#im-back').onclick = () => { IM.edit = null; imStage(e.format); };
  const cp = $('#im-cp-prompt');
  if (cp) cp.onclick = async () => { if (await copyText(e.prompt)) toast(t('im.promptCopied')); };
  $('#im-ed-text').oninput = (ev) => { e.text = ev.target.value; redraw(); };
  $('#im-ed-size').oninput = (ev) => { e.size = Number(ev.target.value); redraw(); };
  $('#im-ed-y').oninput = (ev) => { e.y = Number(ev.target.value); redraw(); };
  $$('.im-colors [data-c]').forEach((b) => b.onclick = () => { e.color = b.dataset.c; $$('.im-colors [data-c]').forEach((x) => x.classList.toggle('on', x === b)); redraw(); });
  $$('#im-side [data-v]').forEach((b) => b.onclick = () => { e.side = b.dataset.v; $$('#im-side [data-v]').forEach((x) => x.classList.toggle('on', x === b)); redraw(); });
  const out = () => $('#im-cv').toDataURL(icon1 ? 'image/png' : 'image/jpeg', 0.9);
  const name = () => `${(IM.form.game || 'roblox').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'roblox'}-${icon1 ? 'icon-512' : 'thumbnail-1920x1080'}.${icon1 ? 'png' : 'jpg'}`;
  $('#im-dl').onclick = () => {
    const a = document.createElement('a');
    a.href = out();
    a.download = name();
    document.body.appendChild(a);
    a.click();
    a.remove();
  };
  $('#im-save').onclick = async (ev) => {
    const b = ev.currentTarget;
    b.disabled = true;
    try {
      const title = [IM.form.game, e.text].filter((x) => String(x || '').trim()).join(' · ') || t(icon1 ? 'im.tab.icon' : 'im.tab.thumb');
      await api('/gen/thumb/save', { method: 'POST', body: { data: out(), title, format: e.format, prompt: e.prompt } });
      toast(t('im.saved'));
      imGallery(true);
    } catch (err) { toast(imErr(err), true); }
    b.disabled = false;
  };
}

const imLum = (r, g, b) => {
  const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
};
const imHex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const imRatio = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

// Dessine l'image (recadrée pour remplir le cadre) puis le titre : lettres épaisses, contour foncé, ombre, dégradé.
async function imRedraw(img) {
  const e = IM.edit;
  const cv = $('#im-cv');
  if (!e || !cv) return;
  try { await document.fonts.load('800 100px Unbounded'); } catch {}
  const W = cv.width;
  const H = cv.height;
  const x = cv.getContext('2d');
  x.imageSmoothingQuality = 'high';
  const k = Math.max(W / img.naturalWidth, H / img.naturalHeight);
  x.drawImage(img, (W - img.naturalWidth * k) / 2, (H - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
  const text = String(e.text || '').trim().toUpperCase();
  let ratio = null;
  let best = null;
  if (text) {
    const words = text.split(/\s+/).slice(0, 4);
    let lines = [words.join(' ')];
    if (words.length > 1 && text.length > 11) {
      let cut = 1;
      let gap = Infinity;
      for (let i = 1; i < words.length; i++) {
        const d = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
        if (d < gap) { gap = d; cut = i; }
      }
      lines = [words.slice(0, cut).join(' '), words.slice(cut).join(' ')];
    }
    const FONT = (s) => `800 ${s}px Unbounded, "Arial Black", Impact, sans-serif`;
    let fs = H * e.size;
    const maxW = e.side === 'center' || e.format === 'icon' ? W * 0.88 : W * 0.44;
    x.font = FONT(fs);
    const widest = () => Math.max(...lines.map((l) => x.measureText(l).width)) + fs * 0.3;
    if (widest() > maxW) { fs *= maxW / widest(); x.font = FONT(fs); }
    const tw = widest();
    const lh = fs * 1.06;
    const bh = lh * lines.length;
    const side = e.format === 'icon' ? 'center' : e.side;
    const cx = side === 'left' ? W * 0.05 + tw / 2 : side === 'right' ? W * 0.95 - tw / 2 : W / 2;
    const cy = Math.min(H * 0.95 - bh / 2, Math.max(H * 0.05 + bh / 2, H * e.y));
    // Lisibilité : couleur moyenne du fond derrière le titre, comparée à la couleur du texte (ratio ≥ 4,5).
    try {
      const bx = Math.max(0, Math.round(cx - tw / 2));
      const by = Math.max(0, Math.round(cy - bh / 2));
      const d = x.getImageData(bx, by, Math.max(1, Math.min(W - bx, Math.round(tw))), Math.max(1, Math.min(H - by, Math.round(bh)))).data;
      let r = 0; let g = 0; let b = 0; let n = 0;
      for (let i = 0; i < d.length; i += 4 * 9) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
      const bg = imLum(r / n, g / n, b / n);
      ratio = imRatio(imLum(...imHex(e.color)), bg);
      best = IM_COLORS.map((c) => [c, imRatio(imLum(...imHex(c)), bg)]).sort((a, z) => z[1] - a[1])[0];
    } catch {}
    x.save();
    x.translate(cx, cy);
    x.rotate(side === 'center' ? -0.03 : side === 'left' ? -0.05 : 0.05);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    lines.forEach((l, i) => {
      const ly = (i - (lines.length - 1) / 2) * lh;
      x.shadowColor = 'rgba(0, 0, 0, .55)';
      x.shadowBlur = fs * 0.2;
      x.shadowOffsetY = fs * 0.1;
      x.lineWidth = fs * 0.24;
      x.strokeStyle = '#0B1033';
      x.strokeText(l, 0, ly);
      x.shadowColor = 'transparent';
      const [r, g, b] = imHex(e.color);
      const gr = x.createLinearGradient(0, ly - fs / 2, 0, ly + fs / 2);
      gr.addColorStop(0, e.color);
      gr.addColorStop(1, `rgb(${Math.round(r * 0.74)}, ${Math.round(g * 0.74)}, ${Math.round(b * 0.74)})`);
      x.fillStyle = gr;
      x.fillText(l, 0, ly);
    });
    x.restore();
  }
  // Aperçus réduits : la taille réelle à laquelle les joueurs voient la miniature ou l'icône.
  const sizes = e.format === 'icon' ? [[150, 150], [64, 64]] : [[300, 169], [150, 84]];
  ['#im-p1', '#im-p2'].forEach((s, i) => {
    const p = $(s);
    if (!p) return;
    [p.width, p.height] = sizes[i];
    const px = p.getContext('2d');
    px.imageSmoothingQuality = 'high';
    px.drawImage(cv, 0, 0, p.width, p.height);
  });
  const c = $('#im-contrast');
  if (c) {
    if (ratio == null) c.innerHTML = uiChip(t(text ? 'im.read.na' : 'im.read.noText'), 'muted');
    else if (ratio >= 4.5) c.innerHTML = uiChip(t('im.read.ok', { r: ratio.toFixed(1) }), 'ok', 'check');
    else {
      c.innerHTML = `${uiChip(t('im.read.low', { r: ratio.toFixed(1) }), 'warn', 'alert')}${best && best[0] !== e.color ? ` <button type="button" class="btn small" id="im-fix"><i class="im-dot" style="background:${best[0]}"></i>${t('im.read.try')}</button>` : ''}`;
      const fix = $('#im-fix');
      if (fix) fix.onclick = () => { e.color = best[0]; $$('.im-colors [data-c]').forEach((x2) => x2.classList.toggle('on', x2.dataset.c === e.color)); imRedraw(img); };
    }
  }
}

// ---------- Image libre / Texture (générateur Rovex + Prompt Booster) ----------
function imFreeTab(box, texture) {
  const g = IM.g;
  const own = IM.th.cloudflare.set || IM.th.pollinations.set;
  const can = g.available || own;
  const kinds = texture ? ['texture', 'vfx'] : ['art', 'icon', 'ui', 'thumbnail', 'vfx'];
  const f = IM.form;
  const kind = kinds.includes(f.kind) ? f.kind : kinds[0];
  box.innerHTML = `<div class="im-grid">
    <div class="im-col">
      <form class="panel im-form" id="gen-form" autocomplete="off">
        <div class="im-ph"><h3>${icon(texture ? 'textures' : 'wand')} ${t(texture ? 'im.texTitle' : 'im.freeTitle')}</h3><p class="muted">${t(texture ? 'im.texSub' : 'im.freeSub')}</p></div>
        <div class="field"><label for="gen-prompt">${t('im.f.prompt')}</label><textarea class="input" id="gen-prompt" rows="4" maxlength="2000" required placeholder="${esc(t(texture ? 'im.f.texPh' : 'st.phImg'))}">${esc(f.prompt || '')}</textarea></div>
        <div class="field"><label>${t('im.f.kind')}</label><div class="im-chips" id="gen-kind">${kinds.map((k) => `<button type="button" class="im-chip ${k === kind ? 'on' : ''}" data-v="${k}">${t('st.k.' + k)}</button>`).join('')}</div></div>
        <div class="im-ed-row">
          <div class="field"><label for="gen-cat">${t('im.f.style')}</label><select class="select" id="gen-cat"><option value="">${t('st.autoCat')}</option>${catOptions(f.cat || '')}</select></div>
          <div class="field"><label>${t('im.f.count')}</label><div class="im-seg" id="gen-count">${[1, 2, 3, 4].map((n) => `<button type="button" class="${(f.n || 1) === n ? 'on' : ''}" data-v="${n}">${n}</button>`).join('')}</div></div>
        </div>
        <div class="im-form-foot">
          <button type="button" class="btn" id="gen-boost" ${g.text && g.text.available ? '' : 'disabled'} title="${esc(t('im.boostHint'))}">${icon('wand')} ${t('im.boost')}</button>
          <button class="btn primary" id="gen-go" ${can ? '' : 'disabled'}>${icon('spark')} ${t('st.generate')}</button>
        </div>
        <p class="im-note ${can ? '' : 'warn'}">${icon(can ? 'info' : 'alert')} ${own ? t('im.ownNote') : g.available ? t('st.tryNote') : `<span>${t('im.needEngine')} <a href="#" class="im-keys-go">${t('im.keysGo')}</a></span>`}</p>
      </form>
      <a class="panel im-booster" href="#/prompts">${icon('prompts')}<span><b>${t('im.pbTitle')}</b><small>${t('im.pbText')}</small></span>${icon('chevron-right')}</a>
      ${can ? imKeysPanel() : ''}
    </div>
    <div class="im-col">${can ? '' : imKeysPanel()}<div class="panel im-stage" id="im-free-stage"></div></div>
  </div>`;
  imKeysBind();
  const keep = () => Object.assign(IM.form, { prompt: $('#gen-prompt').value, cat: $('#gen-cat').value });
  $('#gen-prompt').oninput = keep;
  $('#gen-cat').onchange = keep;
  $$('#gen-kind [data-v]').forEach((b) => b.onclick = () => { $$('#gen-kind [data-v]').forEach((x) => x.classList.toggle('on', x === b)); IM.form.kind = b.dataset.v; });
  $$('#gen-count [data-v]').forEach((b) => b.onclick = () => { $$('#gen-count [data-v]').forEach((x) => x.classList.toggle('on', x === b)); IM.form.n = Number(b.dataset.v); });
  const curKind = () => ($('#gen-kind .on') || {}).dataset ? $('#gen-kind .on').dataset.v : kinds[0];
  $('#gen-boost').onclick = async (ev) => {
    const b = ev.currentTarget;
    const text = $('#gen-prompt').value.trim();
    if (!text) return toast(t('im.err.genPrompt'), true);
    b.disabled = true;
    b.innerHTML = `<i class="spinner"></i> ${t('im.boosting')}`;
    try {
      const r = await api('/gen/enhance-image', { method: 'POST', body: { text, kind: curKind() } });
      $('#gen-prompt').value = r.text;
      keep();
      toast(t('im.boosted'));
    } catch (e) { toast(imErr(e), true); }
    b.disabled = false;
    b.innerHTML = `${icon('wand')} ${t('im.boost')}`;
  };
  $('#gen-form').onsubmit = async (ev) => {
    ev.preventDefault();
    if (IM.busy) return toast(t('im.wait'), true);
    keep();
    const btn = $('#gen-go');
    btn.disabled = true;
    btn.innerHTML = `<i class="spinner"></i> ${t('st.working')}`;
    IM.busy = true;
    const n = IM.form.n || 1;
    $('#im-free-stage').innerHTML = `<div class="im-ph"><h3>${icon('spark')} ${t('im.working')}</h3><p class="muted">${t('im.freeWait')}</p></div><div class="im-variants sq">${Array.from({ length: n }, (_, i) => `<div class="im-var skel" style="--i:${i}"></div>`).join('')}</div>`;
    try {
      const out = await api('/gen/image', { method: 'POST', body: { prompt: $('#gen-prompt').value, kind: curKind(), category: $('#gen-cat').value || undefined, count: n } });
      toast(t('st.done', { n: out.items.length }));
      IM.last = out.items;
      imGallery(true);
    } catch (err) { toast(imErr(err), true); }
    IM.busy = false;
    if ($('#gen-go')) { btn.disabled = false; btn.innerHTML = `${icon('spark')} ${t('st.generate')}`; imFreeStage(); }
  };
  imFreeStage();
}

function imFreeStage() {
  const st = $('#im-free-stage');
  if (!st) return;
  if (!IM.last.length) {
    st.innerHTML = uiEmpty({ ico: 'image', title: t('im.stageEmpty'), text: t('im.freeEmpty') });
    return;
  }
  st.innerHTML = `<div class="im-ph"><h3>${icon('layers')} ${t('im.lastTitle', { n: IM.last.length })}</h3><p class="muted">${t('im.lastSub')}</p></div>
    <div class="im-variants sq">${IM.last.map((it, i) => `<a class="im-var checker" href="${esc(it.url)}" download style="--i:${i}"><img src="${esc(it.url)}" alt=""><span class="im-var-go">${icon('download')} ${t('st.download')}</span></a>`).join('')}</div>`;
}

// ---------- Galerie ----------
async function imGallery(reload = false) {
  const box = $('#im-gallery');
  if (!box) return;
  if (reload) { try { IM.g.items = (await api('/gen')).items; } catch {} }
  const items = IM.g.items || [];
  const fl = $('#im-gfilter');
  if (fl) {
    fl.hidden = !items.length;
    fl.style.display = items.length ? '' : 'none';
    fl.innerHTML = IM_FILTERS.map(([id, k]) => `<button type="button" class="im-chip ${IM.filter === id ? 'on' : ''}" data-f="${id}">${t(k)} <small>${num(items.filter((r) => imInFilter(r, id)).length)}</small></button>`).join('');
    $$('[data-f]', fl).forEach((b) => b.onclick = () => { IM.filter = b.dataset.f; imGallery(); });
  }
  const list = items.filter((r) => imInFilter(r, IM.filter));
  box.innerHTML = list.length ? list.map(genCard).join('') : uiEmpty({ ico: 'image', title: t('st.none'), text: t('st.noneText') });
  box.onclick = (e) => imCardAction(e, items);
}

async function imCardAction(e, items) {
  const b = e.target.closest('[data-im]');
  if (!b) return;
  const card = b.closest('[data-id]');
  const r = items.find((x) => x.id === card.dataset.id);
  if (!r) return;
  const url = '/media/' + r.file;
  const act = b.dataset.im;
  if (act === 'open') {
    openModal(`<div class="im-lightbox"><img src="${esc(url)}" alt=""><div class="row-between"><b>${esc(r.title)}</b><a class="btn small" href="${esc(url)}" download="${esc(r.file)}">${icon('download')} ${t('st.download')}</a></div>${r.description ? `<p class="muted im-prompt">${esc(r.description)}</p>` : ''}</div>`);
  } else if (act === 'title') {
    const kind = IM_KIND_OF(r);
    imOpenEditor({ url, format: kind === 'icon' ? 'icon' : 'thumbnail', side: 'right', prompt: r.description || '' });
  } else if (act === 'copy') {
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = ko; i.src = url; });
      const c = Object.assign(document.createElement('canvas'), { width: img.naturalWidth, height: img.naturalHeight });
      c.getContext('2d').drawImage(img, 0, 0);
      const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      toast(t('im.copiedImg'));
    } catch {
      if (await copyText(location.origin + url)) toast(t('im.copiedLink'));
    }
  } else if (act === 'roblox') {
    b.disabled = true;
    b.classList.add('busy');
    try {
      const out = await api('/gen/roblox', { method: 'POST', body: { id: r.id } });
      await copyText(out.rbxassetid);
      toast(t('im.uploaded', { id: out.rbxassetid }));
    } catch (err) { toast(imErr(err), true); }
    b.disabled = false;
    b.classList.remove('busy');
  } else if (act === 'del') {
    if (!confirm(t('st.confirmDel'))) return;
    try { await api('/gen/' + r.id, { method: 'DELETE' }); } catch (err) { return toast(imErr(err), true); }
    IM.g.items = items.filter((x) => x !== r);
    card.classList.add('im-out');
    setTimeout(() => imGallery(), 200);
  }
}

// ---------- Textures VFX et Textures de build ----------
// Le grand aperçu (position fixe) se cache dès qu'on fait défiler ou qu'on change de page.
const txPeekHide = () => { const pk = document.getElementById('tx-peek'); if (pk) pk.classList.remove('on'); };
addEventListener('scroll', txPeekHide, { passive: true, capture: true });
addEventListener('hashchange', txPeekHide);

// Libellés lisibles des collections et des cartes (les données de vfx-textures.js, lues par le MCP, ne changent pas).
const TX_MAPS = { ColorMap: 'color', NormalMap: 'normal', RoughnessMap: 'roughness', MetalnessMap: 'metalness', Texture: 'texture', TextureID: 'texture', TextureId: 'texture' };
const TX_CLASS = /^(MaterialVariant|SurfaceAppearance|MeshPart|SpecialMesh|Decal|Texture) (ColorMap|NormalMap|RoughnessMap|MetalnessMap|Texture|TextureID|TextureId)$/;
// Classes Roblox traduites (la classe brute reste dans le title).
const TX_CLS = { MaterialVariant: 'material', SurfaceAppearance: 'surface', MeshPart: 'mesh', SpecialMesh: 'mesh', Decal: 'decal', Texture: 'texture' };
// « MeshPart · TextureID » devient « Maillage · Texture ».
const txVariant = (v) => String(v || '').split(' · ').map((p) => (TX_CLS[p] ? t('im.tx.cls.' + TX_CLS[p]) : TX_MAPS[p] ? t('im.tx.map.' + TX_MAPS[p]) : p)).join(' · ');
function txGroupLabel(label) {
  const s = String(label || '');
  const m = s.match(TX_CLASS);
  if (m) return m[1] === 'Texture' ? t('im.tx.map.' + TX_MAPS[m[2]]) : `${t('im.tx.map.' + TX_MAPS[m[2]])} · ${t('im.tx.cls.' + TX_CLS[m[1]])}`;
  const n = s.match(/^Map (\d+)$/);
  if (n) return t('im.tx.g.map', { n: n[1] });
  const key = 'im.tx.g.' + s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return has(key) ? t(key) : s;
}
// Nom de carte : « Kiki · MaterialVariant ColorMap » devient « Couleur » + « MaterialVariant ».
function txCardName(x) {
  let name = String(x.name || '');
  if (x.folder && name.startsWith(x.folder + ' · ')) name = name.slice(x.folder.length + 3);
  const m = name.match(TX_CLASS);
  // Numérotées dans leur collection : « Couleur 12 », pour pouvoir citer et retrouver une texture.
  if (m) return { main: `${t('im.tx.map.' + TX_MAPS[m[2]])}${x.n ? ' ' + x.n : ''}`, sub: t('im.tx.cls.' + TX_CLS[m[1]]) };
  return { main: name, sub: '' };
}
const txNameHtml = (x) => {
  const nm = txCardName(x);
  const sub = [nm.sub, txVariant(x.variant)].filter(Boolean).join(' · ');
  return `<b title="${esc([x.name, x.variant].filter(Boolean).join(' · '))}">${esc(nm.main || t('tx.noName'))}${sub ? ` <small>${esc(sub)}</small>` : ''}</b>`;
};

async function renderTextures(params, build = false) {
  TEX = await api('/textures');
  const items = TEX.items.filter((x) => (x.kind === 'build') === build);
  const groups = TEX.groups.filter((g) => (g.kind === 'build') === build);
  // Numéro de chaque texture dans sa collection.
  const seen = {};
  items.forEach((x) => { x.n = (seen[x.groupId] = (seen[x.groupId] || 0) + 1); });
  const KINDS = ['particle', 'flipbook', 'decal', 'texture'];
  view.innerHTML = `
    ${build ? pageHead(t('navsec.roblox'), t('nav.buildtex'), t('tx.subBuild', { n: num(items.length) }))
      : pageHead(t('navsec.roblox'), t('nav.textures'), t('tx.sub', { n: num(items.length) }), `<button class="btn primary admin-only" id="tx-add">${icon('plus')} ${t('tx.add')}</button>`)}
    <div class="tx-filters">
    <div class="tx-bar">
      <label class="tx-search">${icon('search')}<input class="input" id="tx-q" placeholder="${t(build ? 'tx.searchBuild' : 'tx.search')}" value="${esc(params.get('q') || '')}"></label>
      <span class="tx-count" id="tx-count"></span>
    </div>
    ${build ? `<div class="tx-row"><span class="tx-lab">${t('im.tx.folders')}</span><div class="chips tx-folders">${['*', ...new Set(groups.map((g) => g.folder || ''))].map((f) => `<button class="chip" data-f="${esc(f)}">${f === '*' ? t('tx.folderAll') : `${icon('folders')} ${esc(f || t('tx.folderBase'))}`} <small>${num(f === '*' ? items.length : items.filter((x) => (x.folder || '') === f).length)}</small></button>`).join('')}</div></div>`
      : `<div class="tx-row"><span class="tx-lab">${t('im.tx.kind')}</span><div class="chips tx-kinds">${['', ...KINDS].map((k) => `<button class="chip" data-k="${k}">${k ? t('tx.kind.' + k) : t('tx.allKinds')} <small>${num(k ? items.filter((x) => x.kind === k).length : items.length)}</small></button>`).join('')}</div>
        <span class="tx-lab">${t('im.tx.grid')}</span><div class="chips tx-grids">${['', '2x2', '4x4', '8x8'].map((g) => `<button class="chip" data-gr="${g}">${g || t('tx.allGrids')}</button>`).join('')}</div></div>`}
    <div class="tx-row tx-coll"><span class="tx-lab">${t('im.tx.coll')}</span><div class="chips tx-chips"></div><button type="button" class="btn small tx-coll-more" id="tx-coll-more" hidden>${icon('chevron-down')} ${t('im.tx.allColl')}</button></div>
    ${build ? '' : `<p class="im-note">${icon('info')} ${t('tx.hint')}</p>`}
    </div>
    <div class="tx-grid" id="tx-grid-box"></div>
    <div class="row" style="justify-content:center;margin-top:18px"><button class="btn" id="tx-more" hidden>${t('tx.more')}</button></div>`;
  let group = params.get('g') || '';
  let kind = '';
  let gridF = '';
  // Dossiers des textures de build (de base, Kiki, Anime TD…) : « * » = tous.
  let folder = params.get('f') ?? (groups.find((g) => g.id === group) || {}).folder ?? '*';
  const inFolder = (x) => !build || folder === '*' || (x.folder || '') === folder;
  let shown = 0;
  let list = [];
  const filter = () => {
    const q = $('#tx-q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((x) => inFolder(x) && (!group || x.groupId === group) && (!kind || x.kind === kind) && (!gridF || x.flipbook === gridF)
      && q.every((w) => `${x.id} ${x.name} ${x.variant || ''} ${x.folder || ''} ${x.group} ${x.tip || ''} ${x.where || ''}`.toLowerCase().replace(/_/g, ' ').includes(w)));
  };
  const card = (x, i) => `<button class="tx-card" data-id="${x.id}" style="--i:${i % 24}" aria-label="${esc(t('im.tx.copyId'))} ${x.id}">
      <span class="tx-img ${x.thumb ? '' : 'loading'}" data-thumb="${x.id}" data-grid="${x.flipbook || ''}" ${x.thumb ? `style="background-image:url('${esc(x.thumb)}')"` : ''}></span>
      ${x.flipbook ? `<span class="tx-badge">${x.flipbook}</span>` : ''}
      <span class="tx-copy" data-done="${esc(t('im.tx.copied'))}">${icon('copy')} ${t('im.tx.copyId')}</span>
      ${txNameHtml(x)}
      <span class="mono">${x.id}</span>${x.tip ? `<small class="tx-tip">${esc(x.tip)}</small>` : ''}
      <span class="tx-fd" data-fd="${x.id}" title="${t('fd.addTo')}">${icon('folders')}</span>
    </button>`;
  // Aperçus Roblox : si tout un lot échoue (hors ligne, API des miniatures refusée), une seule note l'explique.
  const noThumbs = () => {
    if ($('#tx-nothumbs') || !$('.tx-filters')) return;
    $('.tx-filters').insertAdjacentHTML('beforeend', `<p class="im-note warn" id="tx-nothumbs">${icon('alert')} <span>${t('im.tx.noThumbs')}</span> <button type="button" class="btn small" id="tx-retry">${icon('refresh')} ${t('im.tx.retry')}</button></p>`);
    // Réessayer : on relance les aperçus des cartes affichées sans image.
    $('#tx-retry').onclick = () => {
      const note = $('#tx-nothumbs');
      if (note) note.outerHTML = '';
      const els = $$('#tx-grid-box .tx-img.none');
      els.forEach((el) => { el.classList.remove('none'); el.classList.add('loading'); el.innerHTML = ''; });
      loadThumbs(els.map((el) => el.dataset.thumb));
    };
  };
  const loadThumbs = async (ids) => {
    for (let i = 0; i < ids.length; i += 200) {
      const map = await api('/textures/thumbs', { method: 'POST', body: { ids: ids.slice(i, i + 200) } }).catch(() => ({}));
      if (!ids.slice(i, i + 200).some((id) => map[id])) noThumbs();
      for (const id of ids.slice(i, i + 200)) {
        const url = map[id];
        const it = items.find((x) => x.id === id);
        if (it && url) it.thumb = url;
        $$(`[data-thumb="${id}"]`).forEach((el) => { el.classList.remove('loading'); if (url) el.style.backgroundImage = `url('${url}')`; else { el.classList.add('none'); el.innerHTML = icon('image'); } });
      }
    }
  };
  const more = () => {
    const next = list.slice(shown, shown + 120);
    $('#tx-grid-box').insertAdjacentHTML('beforeend', next.map((x, i) => card(x, i)).join(''));
    shown += next.length;
    $('#tx-more').hidden = shown >= list.length;
    loadThumbs(next.filter((x) => !x.thumb).map((x) => x.id));
  };
  const draw = () => {
    list = filter();
    shown = 0;
    $('#tx-count').textContent = t('im.tx.count', { n: num(list.length) });
    $('#tx-grid-box').innerHTML = list.length ? '' : uiEmpty({ ico: 'search', title: t('tx.none'), text: t('im.tx.emptyText'), action: `<button class="btn" id="tx-reset">${icon('refresh')} ${t('im.tx.reset')}</button>` });
    const rs = $('#tx-reset');
    if (rs) rs.onclick = () => { $('#tx-q').value = ''; group = ''; kind = ''; gridF = ''; folder = '*'; marks(); chips(); draw(); };
    more();
  };
  const marks = () => {
    $$('.tx-kinds .chip').forEach((c) => c.classList.toggle('on', c.dataset.k === kind));
    $$('.tx-grids .chip').forEach((c) => c.classList.toggle('on', c.dataset.gr === gridF));
    $$('.tx-folders .chip').forEach((c) => c.classList.toggle('on', c.dataset.f === folder));
  };
  // Groupes du dossier choisi (tous les groupes hors page build).
  const chips = () => {
    const gs = groups.filter(inFolder);
    if (group && !gs.some((g) => g.id === group)) group = '';
    $('.tx-chips').innerHTML = `<button class="chip" data-g="">${t('tx.all')} <small>${num(items.filter(inFolder).length)}</small></button>${gs.map((g, i) => `${build && folder === '*' && (i === 0 || (gs[i - 1].folder || '') !== (g.folder || '')) ? `<span class="tx-sep">${icon('folders')} ${esc(g.folder || t('tx.folderBase'))}</span>` : ''}<button class="chip" data-g="${esc(g.id)}">${esc(txGroupLabel(g.label))} <small>${g.count}</small></button>`).join('')}`;
    $$('.tx-chips .chip').forEach((b) => { b.classList.toggle('on', b.dataset.g === group); b.onclick = () => { group = b.dataset.g; $$('.tx-chips .chip').forEach((c) => c.classList.toggle('on', c === b)); draw(); }; });
    const box = $('.tx-chips');
    const mb = $('#tx-coll-more');
    if (mb) {
      const row = box.closest('.tx-coll');
      const clip = !row.classList.contains('open') && box.scrollHeight > box.clientHeight + 4;
      row.classList.toggle('clip', clip);
      mb.hidden = !clip;
      mb.onclick = () => { row.classList.add('open'); row.classList.remove('clip'); mb.hidden = true; };
    }
  };
  $$('.tx-folders .chip').forEach((b) => b.onclick = () => { folder = b.dataset.f; marks(); chips(); draw(); });
  $$('.tx-kinds .chip').forEach((b) => b.onclick = () => { kind = b.dataset.k; if (kind && kind !== 'flipbook') gridF = ''; marks(); draw(); });
  $$('.tx-grids .chip').forEach((b) => b.onclick = () => { gridF = b.dataset.gr; if (gridF) kind = ''; marks(); draw(); });
  marks();
  chips();
  $('#tx-q').oninput = draw;
  $('#tx-more').onclick = more;
  // Clic : copie l'ID (coche sur la carte) ; survol : grand aperçu, et l'animation d'un flipbook joue image par image.
  $('#tx-grid-box').onclick = async (e) => {
    const fd = e.target.closest('[data-fd]');
    if (fd) {
      const x = items.find((it) => it.id === fd.dataset.fd);
      return addToFolder({ kind: 'texture', ref: x.id, name: [x.name, x.variant].filter(Boolean).join(' '), flipbook: x.flipbook || '', group: x.group || '', thumbnail: x.thumb || '' });
    }
    const c = e.target.closest('.tx-card');
    if (!c) return;
    if (await copyText('rbxassetid://' + c.dataset.id)) {
      toast(t('tx.copied', { id: c.dataset.id }));
      c.classList.remove('copied');
      void c.offsetWidth;
      c.classList.add('copied');
      setTimeout(() => c.classList.remove('copied'), 1400);
    }
  };
  let anim = null;
  let peekTimer = null;
  const peek = document.getElementById('tx-peek') || document.body.appendChild(Object.assign(document.createElement('div'), { id: 'tx-peek', className: 'tx-peek' }));
  peek.classList.remove('on');
  const stop = () => {
    if (anim) { clearInterval(anim.timer); anim.els.forEach((el) => { el.classList.remove('tx-anim'); el.style.backgroundPosition = ''; el.style.backgroundSize = ''; }); anim = null; }
    clearTimeout(peekTimer);
    peek.classList.remove('on');
  };
  const play = (els, n) => {
    let f = 0;
    els.forEach((el) => { el.classList.add('tx-anim'); el.style.backgroundSize = `${n * 100}% ${n * 100}%`; });
    const step = () => { const px = f % n; const py = Math.floor(f / n) % n; els.forEach((el) => { el.style.backgroundPosition = `${(px / (n - 1)) * 100}% ${(py / (n - 1)) * 100}%`; }); f = (f + 1) % (n * n); };
    step();
    return setInterval(step, 70);
  };
  $('#tx-grid-box').onmouseover = (e) => {
    const c = e.target.closest('.tx-card');
    const img = c && c.querySelector('.tx-img');
    if (!img || (anim && anim.card === c) || (!anim && peek.dataset.id === c.dataset.id && peek.classList.contains('on'))) return;
    stop();
    const x = items.find((it) => it.id === c.dataset.id);
    if (!x) return;
    peek.dataset.id = x.id;
    if (img.dataset.grid && img.style.backgroundImage) anim = { card: c, els: [img], timer: play([img], Number(img.dataset.grid[0])) };
    peekTimer = setTimeout(() => {
      if (!c.isConnected || !img.style.backgroundImage) return;
      peek.innerHTML = `<span class="tx-peek-img"></span>
        ${txNameHtml(x)}
        <span class="mono">rbxassetid://${x.id}</span>${x.flipbook ? `<span class="tx-peek-meta">Flipbook ${x.flipbook}</span>` : ''}${x.tip ? `<small class="tx-tip">${esc(x.tip)}</small>` : ''}${x.where ? `<small class="muted">${esc(x.where)}</small>` : ''}
        <small class="tx-peek-hint">${icon('copy')} ${t('im.tx.clickCopy')}</small>`;
      $('.tx-peek-img', peek).style.backgroundImage = img.style.backgroundImage;
      const r = c.getBoundingClientRect();
      const w = 260;
      const left = r.right + 12 + w < innerWidth ? r.right + 12 : Math.max(8, r.left - 12 - w);
      peek.style.left = left + 'px';
      peek.style.top = Math.max(8, Math.min(innerHeight - 380, r.top - 10)) + 'px';
      peek.classList.add('on');
      if (anim && anim.card === c) {
        clearInterval(anim.timer);
        const pi = $('.tx-peek-img', peek);
        anim.els = [img, pi];
        anim.timer = play(anim.els, Number(img.dataset.grid[0]));
      }
    }, 320);
  };
  $('#tx-grid-box').onmouseleave = stop;
  const add = $('#tx-add');
  if (add) add.onclick = () => {
    openModal(`<h2 class="detail-title">${t('tx.add')}</h2><p class="sub" style="margin-bottom:14px">${t('tx.addText')}</p>
      <div class="field"><label>${t('tx.section')}</label><input class="input" id="tx-sec" placeholder="${t('tx.sectionPh')}"></div>
      <div class="field"><label>IDs</label><textarea class="input big" id="tx-text" spellcheck="false" style="min-height:220px;font-family:var(--mono);font-size:12.5px" placeholder="* 13800702582 — ToonBird (Misc) · 4x4&#10;4x4 : 14106379216, 14117822736&#10;Wind : 10352559573, 6863041721"></textarea></div>
      <button class="btn primary" id="tx-save">${t('tx.import')}</button>`);
    $('#tx-save').onclick = async () => {
      try {
        const r = await api('/textures/import', { method: 'POST', body: { text: $('#tx-text').value, section: $('#tx-sec').value } });
        toast(t('tx.imported', { n: r.added }));
        closeModal();
        TEX = null;
        transition(() => renderTextures(params));
      } catch (err) { toast(err.message, true); }
    };
  };
  draw();
}
