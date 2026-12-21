// Savoir (refonte 2.43) : cartes de ressources, bibliothèque, détail, recherche YouTube et chaînes.
// Les fonctions ici remplacent celles d'app.js (card, grid, bindCards, renderLibrary, openDetail, renderYoutube, renderChannels…).

// Icône au trait de chaque type de ressource.
const KN_TYPE_ICON = { video: 'video', chaine: 'channels', doc: 'changelog', article: 'library', outil: 'wrench', image: 'image', fichier: 'download', recherche: 'search', opensource: 'opensource', asset: 'cube' };
const knIco = (type) => KN_TYPE_ICON[type] || 'library';

// Site d'origine lisible (YouTube, DevForum…) à partir du lien.
function knSource(r) {
  const host = (String(r.url || '').match(/^https?:\/\/([^/?#]+)/i) || [])[1] || '';
  const h = host.replace(/^(www|m)\./i, '').toLowerCase();
  const map = [[/youtube\.com|youtu\.be/, 'YouTube'], [/devforum\.roblox\.com/, 'DevForum'], [/create\.roblox\.com/, 'Roblox Docs'], [/roblox\.com/, 'Roblox'], [/github\.com/, 'GitHub'], [/reddit\.com/, 'Reddit'], [/bsky\.app/, 'Bluesky'], [/sketchfab\.com/, 'Sketchfab'], [/dev\.to/, 'dev.to'], [/luau(-lang)?\.org/, 'Luau']];
  for (const [re, label] of map) if (re.test(h)) return label;
  return r.file ? t('kn.src.file') : h;
}

// Durée et vues rangées dans la description par l'exploration (« Durée 12:04 · 35K views · … »).
function knStats(r) {
  const d = String(r.description || '');
  const dur = (d.match(/(?:Durée|Duration)\s+(\d{1,2}(?::\d{2}){1,2})/i) || [])[1] || '';
  const views = ((d.match(/(\d[\d.,\s\u202f]*\s?[KkMmBb]?\s?(?:views|vues|vistas|visualizações))/i) || [])[1] || '').trim();
  return { dur, views };
}

// Texte d'erreur humain : clé connue de cette zone, sinon le message du serveur.
// html = false pour un toast (texte brut, sans échappement).
function knErr(e, name = '', html = true) {
  const x = html ? esc : (s) => String(s ?? '');
  return e && e.key && has('kn.err.' + e.key) ? t('kn.err.' + e.key, { name: x(name) }) : x((e && e.message) || t('err.generic'));
}

// ---------- Carte de ressource ----------
function card(r) {
  const c = cat(r.category);
  const ico = knIco(r.type);
  const { dur, views } = knStats(r);
  const media = r.thumbnail
    ? `<img src="${esc(r.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('ph');this.remove()">`
    : r.file && r.type === 'video' ? `<video src="/media/${esc(r.file)}#t=1" muted preload="metadata"></video>` : '';
  const star = `<button class="star admin-only ${r.favorite ? 'on' : ''}" data-star="${r.id}" title="${t('card.favorite')}" aria-label="${t('card.favorite')}">${STAR}</button>`;
  // Sans miniature (docs, articles) : carte compacte, l'icône du type dans une petite tuile à gauche.
  const flat = !media;
  return `<article class="card kn-card ${flat ? 'kn-card-flat' : ''}" style="--c:${c.color}" data-id="${r.id}" tabindex="0">
    <div class="thumb ${media ? '' : 'ph'}">${media}<span class="fb">${icon(ico)}</span>${r.type === 'video' && !flat ? `<span class="play">${PLAY}</span>` : ''}
      ${dur && !flat ? `<span class="kn-dur">${esc(dur)}</span>` : ''}
      ${flat ? '' : star}</div>${flat ? star : ''}
    <div class="card-body">
      <div class="kn-card-top"><span class="kn-type">${icon(ico)}${typeLabel(r.type)}</span><span class="kn-cat"><i style="background:${c.color}"></i>${esc(c.label)}</span></div>
      <h3>${esc(r.title)}</h3>
      <div class="meta">${r.level ? `<span class="lvl ${r.level}">${levelLabel(r.level)}</span>` : ''}<span class="kn-src">${esc(r.author || knSource(r))}</span>${views ? `<span class="kn-views">${icon('eye')}${esc(views)}</span>` : ''}</div>
    </div></article>`;
}

let LIST = [];
function bindCards(root, list) {
  LIST = list;
  if (!root) return;
  root.onclick = async (e) => {
    const star = e.target.closest('[data-star]');
    if (star) {
      e.stopPropagation();
      const r = LIST.find((x) => x.id === star.dataset.star);
      if (!r) return;
      r.favorite = !r.favorite;
      star.classList.toggle('on', r.favorite);
      if (!reduced) star.animate([{ transform: 'scale(1.5) rotate(-16deg)' }, { transform: 'scale(1)' }], { duration: 380, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      await api('/resources/' + r.id, { method: 'PUT', body: { favorite: r.favorite } });
      toast(r.favorite ? t('toast.favAdded') : t('toast.favRemoved'));
      return;
    }
    const el = e.target.closest('.card[data-id]');
    if (el) openDetail(LIST.find((x) => x.id === el.dataset.id));
  };
  root.onkeydown = (e) => {
    if (e.key !== 'Enter' || !e.target.matches('.card[data-id]')) return;
    openDetail(LIST.find((x) => x.id === e.target.dataset.id));
  };
}

function grid(list, emptyMsg = '') {
  if (!list.length) {
    return uiEmpty({ ico: 'library', title: t('empty.title'), text: emptyMsg || t('empty.text'),
      action: `<div class="row" style="justify-content:center"><button class="btn primary admin-only" onclick="openAdd()">${icon('plus')}${t('empty.add')}</button>
      <a class="btn" href="#/youtube?q=${encodeURIComponent(($('#search') && $('#search').value) || 'roblox studio')}">${icon('youtube')}${t('nav.youtube')}</a></div>` });
  }
  return `<div class="grid">${list.map(card).join('')}</div>`;
}

// ---------- Bibliothèque ----------
// Filtres gardés dans l'URL : #/library?q=…&cat=…&type=…&level=…&sort=…
let KN_SEQ = 0;
function knLibUrl(base, st) {
  const qs = new URLSearchParams();
  for (const k of ['q', 'cat', 'type', 'level', 'sort']) if (st[k]) qs.set(k, st[k]);
  return base + (qs.toString() ? '?' + qs : '');
}

async function renderLibrary(params, favorites = false) {
  const st = { q: params.get('q') || '', cat: params.get('cat') || '', type: params.get('type') || '', level: params.get('level') || '', sort: params.get('sort') || '' };
  const base = favorites ? '#/favorites' : '#/library';
  if ($('#search')) $('#search').value = st.q;
  const types = META.types.filter((ty) => favorites || !OS_TYPES.includes(ty));
  const cc = st.cat && cat(st.cat);
  const chip = (f, v, label, on, extra = '') => `<button type="button" class="kn-chip ${extra} ${on ? 'on' : ''}" data-f="${f}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
  view.innerHTML = `
    ${pageHead(favorites ? t('kn.fav.eyebrow') : cc ? t('lib.category') : t('lib.eyebrow'), favorites ? t('nav.favorites') : cc ? esc(cc.label) : t('nav.library'), favorites ? t('kn.lib.favSub') : cc ? esc(cc.desc) : t('kn.lib.sub'))}
    <div class="kn-search">
      <label class="kn-field">${icon('search')}<input id="kn-q" type="search" autocomplete="off" spellcheck="false" placeholder="${t('kn.lib.searchPh')}" value="${esc(st.q)}"></label>
      <label class="kn-sort" title="${t('kn.sort.label')}">${icon('sort')}<select id="kn-sort" aria-label="${t('kn.sort.label')}">
        <option value="">${t('kn.sort.relevance')}</option>
        <option value="recent" ${st.sort === 'recent' ? 'selected' : ''}>${t('kn.sort.recent')}</option>
        <option value="az" ${st.sort === 'az' ? 'selected' : ''}>${t('kn.sort.az')}</option></select>${icon('chevron-down')}</label>
    </div>
    <div class="kn-filters">
      <div class="kn-frow"><span class="kn-flabel">${t('kn.f.type')}</span><div class="kn-chips">
        ${chip('type', '', t('lib.all'), !st.type)}${types.map((ty) => chip('type', ty, icon(knIco(ty)) + typeLabel(ty), st.type === ty)).join('')}</div></div>
      <div class="kn-frow"><span class="kn-flabel">${t('kn.f.cat')}</span><div class="kn-chips">
        ${chip('cat', '', t('kn.f.allCats'), !st.cat)}${META.categories.map((x) => cat(x.id)).map((c) => chip('cat', c.id, `<i style="background:${c.color}"></i>${esc(c.label)}`, st.cat === c.id)).join('')}</div></div>
      <div class="kn-frow"><span class="kn-flabel">${t('kn.f.level')}</span><div class="kn-chips">
        ${chip('level', '', t('lib.allLevels'), !st.level)}${LEVELS.map((k) => chip('level', k, levelLabel(k), st.level === k, 'lv-' + k)).join('')}</div></div>
    </div>
    <div class="kn-resbar"><span class="kn-count" id="kn-count">&nbsp;</span><button type="button" class="kn-link" id="kn-reset" hidden>${icon('x')}${t('kn.f.reset')}</button></div>
    <div id="list">${knSkels(8)}</div>
    <div class="row more-row" id="more-row" hidden><button class="btn" id="more">${t('more')}</button></div>`;
  const apply = (fresh = true) => {
    history.replaceState(null, '', knLibUrl(base, st));
    $$('.kn-chip[data-f]').forEach((b) => { const on = (st[b.dataset.f] || '') === b.dataset.v; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $$('#side-cats a').forEach((a) => a.classList.toggle('active', !favorites && a.getAttribute('href') === '#/library?cat=' + st.cat));
    if (fresh) knLibLoad(st, favorites);
  };
  $$('.kn-chip[data-f]').forEach((b) => b.onclick = () => {
    const f = b.dataset.f;
    // La catégorie change le titre de la page : on recharge la page entière.
    if (f === 'cat' && !favorites) { st.cat = b.dataset.v; location.hash = knLibUrl(base, st); return; }
    st[f] = b.dataset.v;
    apply();
  });
  let tm;
  $('#kn-q').oninput = (e) => {
    clearTimeout(tm);
    tm = setTimeout(() => { st.q = e.target.value.trim(); if ($('#search')) $('#search').value = st.q; apply(); }, 260);
  };
  $('#kn-q').onkeydown = (e) => { if (e.key === 'Escape' && e.target.value) { e.stopPropagation(); e.target.value = ''; st.q = ''; apply(); } };
  $('#kn-sort').onchange = (e) => { st.sort = e.target.value; apply(); };
  $('#kn-reset').onclick = () => {
    const hadCat = st.cat;
    Object.assign(st, { q: '', type: '', level: '', cat: favorites ? st.cat : '' });
    $('#kn-q').value = '';
    if (hadCat && !favorites) { location.hash = base; return; }
    apply();
  };
  await knLibLoad(st, favorites);
}

const knSkels = (n) => `<div class="grid kn-skels">${'<div class="kn-skel"><div class="skel"></div><i></i><i></i></div>'.repeat(n)}</div>`;

async function knLibLoad(st, favorites) {
  const seq = ++KN_SEQ;
  const box = $('#list');
  if (!box) return;
  const qs = new URLSearchParams({ q: st.q, category: st.cat, type: st.type, level: st.level, order: st.sort, favorite: favorites ? '1' : '', exclude: favorites ? '' : OS_TYPES.join(','), limit: 60 });
  box.classList.add('kn-busy');
  let res;
  try { res = await api('/resources?' + qs); }
  catch (e) {
    if (seq !== KN_SEQ) return;
    box.classList.remove('kn-busy');
    box.innerHTML = uiEmpty({ ico: 'alert', title: t('kn.err.title'), text: esc(e.message), action: `<button class="btn" id="kn-retry">${icon('refresh')}${t('err.retry')}</button>` });
    $('#kn-retry').onclick = () => knLibLoad(st, favorites);
    return;
  }
  if (seq !== KN_SEQ || !document.body.contains(box)) return;
  box.classList.remove('kn-busy');
  const { total, items } = res;
  const filtered = Boolean(st.q || st.type || st.level || (st.cat && !favorites));
  $('#kn-count').innerHTML = st.q ? t('kn.lib.countQ', { n: total, num: num(total), q: esc(st.q) }) : t('lib.count', { n: total, num: num(total) });
  $('#kn-reset').hidden = !filtered;
  // Aucun favori : rien à filtrer, la recherche, les filtres et le compteur s'effacent.
  const bare = favorites && !filtered && !total;
  for (const el of $$('.kn-search, .kn-filters, .kn-resbar', view)) el.hidden = bare;
  // La barre du haut cache sa recherche tant que la page a #kn-q (knowledge.css) : sans favori, on la lui rend.
  const qi = $('#kn-q') || $('#kn-q-off');
  if (qi) qi.id = bare ? 'kn-q-off' : 'kn-q';
  if (!items.length) {
    const ytQ = st.q || (st.cat ? cat(st.cat).label + ' roblox' : 'roblox studio');
    const favEmpty = favorites && !filtered;
    box.innerHTML = uiEmpty({
      ico: favEmpty ? 'favorites' : 'search', title: favEmpty ? t('kn.lib.favEmptyT') : t('kn.lib.noneT'), text: favEmpty ? t('lib.favEmpty') : t('kn.lib.noneText'),
      action: `<div class="row" style="justify-content:center">${filtered ? `<button class="btn" data-kn-reset>${icon('x')}${t('kn.f.reset')}</button>` : ''}
        ${favEmpty ? `<a class="btn primary" href="#/library">${icon('library')}${t('kn.lib.browse')}</a>` : `<a class="btn primary" href="#/youtube?q=${encodeURIComponent(ytQ)}">${icon('youtube')}${t('kn.lib.onYoutube')}</a>`}</div>`,
    });
    const rb = $('[data-kn-reset]', box);
    if (rb) rb.onclick = () => $('#kn-reset').click();
  } else {
    box.innerHTML = `<div class="grid stagger">${items.map(card).join('')}</div>`;
    stagger(box.firstElementChild);
  }
  bindCards(box, items);
  const moreRow = $('#more-row');
  moreRow.hidden = items.length >= total;
  $('#more').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      qs.set('offset', items.length);
      const page = await api('/resources?' + qs);
      if (seq !== KN_SEQ) return;
      items.push(...page.items);
      const g = $('#list .grid');
      const start = g.children.length;
      g.insertAdjacentHTML('beforeend', page.items.map(card).join(''));
      [...g.children].slice(start).forEach((el, i) => el.style.setProperty('--i', Math.min(i, 14)));
      moreRow.hidden = items.length >= total;
    } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  };
}

// ---------- Détail d'une ressource ----------
function mediaFor(r) {
  const id = ytId(r.url);
  if (id) return `<div class="media"><iframe src="https://www.youtube-nocookie.com/embed/${id}" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen></iframe></div>`;
  if (r.file && r.type === 'video') return `<div class="media"><video src="/media/${esc(r.file)}" controls></video></div>`;
  if (r.type === 'image') return `<div class="media"><img src="${esc(r.file ? '/media/' + r.file : r.url)}" alt=""></div>`;
  const c = cat(r.category);
  const ph = `<div class="media kn-media-ph" style="--c:${c.color}"><span class="fb">${icon(knIco(r.type))}</span></div>`;
  if (r.thumbnail) return `<div class="media kn-media-img" style="--c:${c.color}"><img src="${esc(r.thumbnail)}" alt="" referrerpolicy="no-referrer" onerror="this.parentNode.outerHTML=${esc(JSON.stringify(ph))}"></div>`;
  return ph;
}

function openDetail(r) {
  if (!r) return;
  const c = cat(r.category);
  const link = r.url || (r.file ? '/media/' + r.file : '');
  const { dur, views } = knStats(r);
  // La date de publication (ISO, rangée par l'exploration) s'affiche à part, lisible.
  const iso = (String(r.description || '').match(/\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})/) || [])[0];
  const desc = String(r.description || '').split(' · ').filter((x) => x && !/^(Durée|Duration)\s/i.test(x) && x.trim() !== views && x.trim() !== iso).join(' · ');
  const lvTone = { debutant: 'ok', intermediaire: 'warn', avance: 'err' }[r.level] || 'muted';
  openModal(`<div class="kn-detail">
    ${mediaFor(r)}
    <div class="kn-d-chips">${uiChip(typeLabel(r.type), 'accent', knIco(r.type))}<span class="ui-chip kn-catchip"><i style="background:${c.color}"></i>${esc(c.label)}</span>${r.level ? uiChip(levelLabel(r.level), lvTone) : ''}${dur ? uiChip(esc(dur), 'muted', 'clock') : ''}</div>
    <h2 class="detail-title">${esc(r.title)}</h2>
    <p class="kn-d-by">${[r.author, knSource(r), views, iso && !Number.isNaN(Date.parse(iso)) ? date(iso) : ''].filter(Boolean).map((x) => esc(x)).join('<span class="kn-sep">·</span>')}</p>
    ${desc ? `<p class="kn-d-desc">${esc(desc)}</p>` : ''}
    ${(r.tags || []).length ? `<div class="tags kn-d-tags">${r.tags.slice(0, 8).map((x) => `<span class="tag">#${esc(x)}</span>`).join('')}</div>` : ''}
    <div class="kn-d-actions">
      ${link ? `<a class="btn primary" href="${esc(link)}" target="_blank" rel="noopener" ${r.file ? 'download' : ''}>${r.file ? icon('download') + t('detail.download') : icon('external') + t('detail.open')}</a>` : ''}
      <button class="btn" id="d-folder">${icon('folders')}${t('fd.addTo')}</button>
      ${r.url ? `<button class="btn" data-copy="${esc(r.url)}">${icon('copy')}${t('kn.copyLink')}</button>` : ''}
      <span class="kn-d-admin admin-only"><button class="btn" id="d-fav">${STAR}${r.favorite ? t('detail.unfav') : t('card.favorite')}</button>
      <button class="btn danger" id="d-del">${icon('trash')}${t('delete')}</button></span>
    </div>
    ${r.notes ? `<div class="kn-d-notes"><b>${t('f.notes')}</b><p>${esc(r.notes)}</p></div>` : ''}
    <details class="kn-d-edit admin-only"><summary>${icon('edit')}<span>${t('kn.d.edit')}</span>${icon('chevron-down', 'kn-chev')}</summary>
    <form id="d-form">
      <div class="field"><label>${t('f.title')}</label><input name="title" value="${esc(r.title)}"></div>
      <div class="two">
        <div class="field"><label>${t('f.category')}</label><select name="category">${catOptions(r.category)}</select></div>
        <div class="field"><label>${t('f.type')}</label><select name="type">${META.types.map((ty) => `<option value="${ty}" ${ty === r.type ? 'selected' : ''}>${typeLabel(ty)}</option>`).join('')}</select></div>
        <div class="field"><label>${t('f.tagsComma')}</label><input name="tags" value="${esc((r.tags || []).join(', '))}"></div>
        <div class="field"><label>${t('f.level')}</label><select name="level"><option value="">—</option>${LEVELS.map((k) => `<option value="${k}" ${k === r.level ? 'selected' : ''}>${levelLabel(k)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label>${t('f.notes')}</label><textarea name="notes" placeholder="${t('f.notesPh')}">${esc(r.notes)}</textarea></div>
      <button class="btn primary">${icon('check')}${t('save')}</button>
    </form></details>
  </div>`);
  $('#d-form').onsubmit = async (e) => {
    e.preventDefault();
    await api('/resources/' + r.id, { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) });
    toast(t('toast.saved')); closeModal(); refreshStats(); route();
  };
  $('#d-folder').onclick = async () => { await closeModal(); addToFolder({ kind: 'resource', ref: r.id }); };
  knRelated(r);
  $('#d-fav').onclick = async () => { await api('/resources/' + r.id, { method: 'PUT', body: { favorite: !r.favorite } }); closeModal(); refreshStats(); route(); };
  $('#d-del').onclick = async () => {
    if (!confirm(t('detail.confirmDelete', { title: r.title }))) return;
    await api('/resources/' + r.id, { method: 'DELETE' });
    toast(t('toast.deleted')); closeModal(); refreshStats(); route();
  };
}

// Quelques ressources proches (même catégorie, même type) sous le détail.
async function knRelated(r) {
  const anchor = $('.kn-d-actions');
  if (!anchor || !r.category) return;
  let res;
  const qs = new URLSearchParams({ category: r.category, type: r.type, exclude: OS_TYPES.includes(r.type) ? '' : OS_TYPES.join(','), limit: 7 });
  try { res = await api('/resources?' + qs); } catch { return; }
  const items = res.items.filter((x) => x.id !== r.id).slice(0, 4);
  if (!items.length || !document.body.contains(anchor)) return;
  const html = items.map((x) => knVid({ title: x.title, url: x.url || '#', thumbnail: x.thumbnail, text: x.author || knSource(x), id: x.id, ico: knIco(x.type) })).join('');
  anchor.insertAdjacentHTML('afterend', `<div class="kn-related"><h4>${t('kn.d.related')}</h4><div class="kn-vids">${html}</div></div>`);
  $$('.kn-related [data-rid]').forEach((a) => a.onclick = (e) => {
    e.preventDefault();
    openDetail(items.find((x) => x.id === a.dataset.rid));
  });
}

// ---------- YouTube : recherche de vidéos ----------
const KN_YT_IDEAS = [['vfx', 'roblox vfx tutorial'], ['scripting', 'roblox scripting tutorial'], ['moon', 'moon animator 2'], ['ui', 'roblox ui design'], ['gfx', 'roblox gfx blender'], ['combat', 'roblox combat system'], ['datastore', 'roblox datastore'], ['build', 'roblox building tips']];
async function renderYoutube(params) {
  const q = params.get('q') || '';
  view.innerHTML = `
    ${pageHead(t('kn.yt.eyebrow'), t('nav.youtube'), isAdmin() ? t('yt.sub') : t('kn.yt.subMember'))}
    <form class="kn-search" id="yt-form">
      <label class="kn-field">${icon('youtube')}<input id="yt-q" type="search" autocomplete="off" spellcheck="false" placeholder="${t('yt.ph')}" value="${esc(q)}"></label>
      <button class="btn primary">${icon('search')}${t('search')}</button>
    </form>
    <div class="kn-frow kn-ideas"><span class="kn-flabel">${t('kn.yt.ideas')}</span><div class="kn-chips">${KN_YT_IDEAS.map(([k, x]) => `<button type="button" class="kn-chip ${x === q ? 'on' : ''}" data-s="${esc(x)}" title="${esc(x)}">${esc(t('kn.yt.idea.' + k))}</button>`).join('')}</div></div>
    <div id="yt-res">${q ? '' : uiEmpty({ ico: 'youtube', title: t('kn.yt.startT'), text: isAdmin() ? t('kn.yt.startText') : t('kn.yt.startTextMember') })}</div>`;
  $('#yt-form').onsubmit = (e) => {
    e.preventDefault();
    const v = $('#yt-q').value.trim();
    if (!v) { $('#yt-q').focus(); return; }
    location.hash = '#/youtube?q=' + encodeURIComponent(v);
  };
  $$('[data-s]').forEach((b) => b.onclick = () => { location.hash = '#/youtube?q=' + encodeURIComponent(b.dataset.s); });
  if (q) loadYoutube(q);
  else setTimeout(() => { const i = $('#yt-q'); if (i) i.focus(); }, 280);
}

async function loadYoutube(q) {
  const out = $('#yt-res');
  if (!out) return;
  out.innerHTML = `<div class="kn-resbar"><span class="kn-count"><span class="spinner"></span>${t('kn.yt.searching', { q: esc(q) })}</span></div>${knSkels(8)}`;
  let res;
  try { res = await api('/youtube?q=' + encodeURIComponent(q), { timeout: 45e3 }); }
  catch (e) {
    if (!document.body.contains(out)) return;
    out.innerHTML = uiEmpty({ ico: 'alert', title: t('kn.yt.errT'), text: `${t('kn.yt.errHelp')}<small class="kn-tech">${esc(e.message)}</small>`, action: `<button class="btn" id="yt-retry">${icon('refresh')}${t('err.retry')}</button>` });
    $('#yt-retry').onclick = () => loadYoutube(q);
    return;
  }
  if (!document.body.contains(out)) return;
  if (!res.length) { out.innerHTML = uiEmpty({ ico: 'search', title: t('yt.none'), text: t('yt.noneText') }); return; }
  out.innerHTML = `<div class="kn-resbar"><span class="kn-count">${t('kn.yt.count', { n: res.length, num: num(res.length), q: esc(q) })}</span>
      <button class="btn small admin-only" id="add-all">${icon('plus')}${t('yt.addAll', { n: res.length })}</button></div>
    <div class="grid stagger">${res.map((v, i) => `
      <article class="card kn-card kn-yt" style="--c:#A78BFA;--i:${Math.min(i, 14)}">
        <a class="thumb" href="${esc(v.url)}" target="_blank" rel="noopener"><img src="${esc(v.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.parentNode.classList.add('ph');this.remove()"><span class="fb">${icon('video')}</span><span class="play">${PLAY}</span>${v.duration ? `<span class="kn-dur">${esc(v.duration)}</span>` : ''}</a>
        <div class="card-body"><h3 title="${esc(v.title)}">${esc(v.title)}</h3>
          <div class="meta"><span class="kn-src">${esc(v.author)}</span>${v.views ? `<span class="kn-views">${icon('eye')}${esc(v.views)}</span>` : ''}</div>
          <div class="kn-yt-actions"><button class="btn small admin-only" data-add="${i}">${icon('plus')}${t('add')}</button><a class="btn small" href="${esc(v.url)}" target="_blank" rel="noopener">${icon('external')}${t('view')}</a>
            <a class="btn small kn-icon-only" href="#/channels?find=${encodeURIComponent(v.url)}" title="${t('kn.yt.channel')}" aria-label="${t('kn.yt.channel')}">${icon('channels')}</a></div>
        </div>
      </article>`).join('')}</div>`;
  const addOne = async (b) => {
    if (b.disabled) return;
    b.disabled = true;
    const v = res[b.dataset.add];
    try {
      await api('/resources', { method: 'POST', body: { ...v, type: 'video', category: guess(v.title + ' ' + q) } });
      b.innerHTML = icon('check') + t('added');
      b.classList.add('kn-done');
    } catch (e) { b.disabled = false; toast(e.message, true); }
  };
  $$('[data-add]').forEach((b) => b.onclick = async () => { await addOne(b); refreshStats(); });
  if ($('#add-all')) $('#add-all').onclick = async (e) => {
    e.currentTarget.disabled = true;
    for (const b of $$('[data-add]')) await addOne(b);
    toast(t('yt.addedN', { n: res.length })); refreshStats();
  };
}

// ---------- Chaînes YouTube ----------
// Trouver une chaîne (nom, @pseudo, lien de chaîne ou de vidéo) → aperçu → la suivre ; liste des chaînes suivies.
async function renderChannels(params) {
  // Filtres de la liste (nom, catégorie) gardés dans l'URL : #/channels?q=…&category=… (pas « cat » : le menu le lit pour la bibliothèque)
  const st = { q: params.get('q') || '', cat: params.get('category') || '' };
  const first = await api('/channels?' + new URLSearchParams({ q: st.q, category: st.cat, limit: 60 }));
  const chip = (v, label) => `<button type="button" class="kn-chip ${st.cat === v ? 'on' : ''}" data-chcat="${v}" aria-pressed="${st.cat === v}">${label}</button>`;
  view.innerHTML = `
    ${pageHead(t('kn.ch.eyebrow'), t('ch.title'), isAdmin() ? t('kn.ch.sub') : t('kn.ch.subMember'),
      `<button class="btn admin-only" data-crawl='{"mode":"channels","scope":"dev","intensity":"normal","syncAfter":true}' title="${esc(t('ch.findText'))}">${icon('explore')}${t('kn.ch.discover')}</button>
       <button class="btn admin-only" data-crawl='{"mode":"sync"}' title="${esc(t('ch.syncText'))}">${icon('refresh')}${t('kn.ch.syncAll')}</button>`)}
    <section class="panel kn-finder">
      <div class="kn-finder-head"><span class="kn-finder-ico">${icon('search')}</span><div><h2>${t('kn.ch.findT')}</h2><p>${isAdmin() ? t('kn.ch.findText') : t('kn.ch.findTextMember')}</p></div></div>
      <form class="kn-search" id="kn-chf">
        <label class="kn-field">${icon('youtube')}<input id="kn-chq" autocomplete="off" spellcheck="false" placeholder="${t('kn.ch.ph')}"></label>
        <button class="btn primary" id="kn-chgo">${icon('search')}${t('kn.ch.go')}</button>
      </form>
      <div class="kn-formats"><span>${t('kn.ch.formats')}</span>${['@TheDevKing', 'youtube.com/@…', 'youtube.com/channel/UC…'].map((x) => `<code>${esc(x)}</code>`).join('')}<span>${esc(t('kn.ch.videoLink'))}</span><span>${esc(t('kn.ch.aName'))}</span>${''}</div>
      <div id="kn-chprev"></div>
    </section>
    <div id="job"></div>
    <div class="section-head kn-ch-head"><h2 id="kn-chcount"></h2>
      <label class="kn-field kn-field-sm">${icon('filter')}<input id="ch-q" type="search" autocomplete="off" placeholder="${t('ch.filter')}" value="${esc(st.q)}"></label></div>
    <div class="kn-frow kn-ch-cats"><span class="kn-flabel">${t('kn.f.cat')}</span><div class="kn-chips">
      ${chip('', t('kn.f.allCats'))}${META.categories.map((x) => cat(x.id)).map((c) => chip(c.id, `<i style="background:${c.color}"></i>${esc(c.label)}`)).join('')}</div></div>
    <div class="kn-chlist" id="ch-grid"></div>
    <div class="row more-row" id="more-row" hidden><button class="btn" id="more">${t('more')}</button></div>`;
  knChFill(st, first);
  bindCrawlButtons();
  $('#kn-chf').onsubmit = (e) => { e.preventDefault(); knChPreview($('#kn-chq').value); };
  // Un lien collé lance la recherche tout de suite.
  $('#kn-chq').onpaste = () => setTimeout(() => {
    const v = $('#kn-chq').value.trim();
    if (/youtu\.?be|^@|^UC[\w-]{22}$/i.test(v)) knChPreview(v);
  }, 0);
  let tm;
  $('#ch-q').oninput = (e) => { clearTimeout(tm); tm = setTimeout(() => { st.q = e.target.value.trim(); knChReload(st); }, 260); };
  $$('[data-chcat]').forEach((b) => b.onclick = () => {
    st.cat = b.dataset.chcat;
    $$('[data-chcat]').forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-pressed', on); });
    knChReload(st);
  });
  // Arrivée depuis une vidéo (page YouTube) : on cherche directement sa chaîne.
  const find = params.get('find') || '';
  if (find) { $('#kn-chq').value = find; knChPreview(find); }
  $('#ch-grid').onclick = (e) => knChAction(e);
  $('#more').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const page = await api('/channels?' + new URLSearchParams({ q: st.q, category: st.cat, limit: 60, offset: $$('#ch-grid .kn-chc').length }));
      $('#ch-grid').insertAdjacentHTML('beforeend', page.items.map(chCard).join(''));
      $('#more-row').hidden = $$('#ch-grid .kn-chc').length >= page.total;
    } catch (err) { toast(err.message, true); }
    btn.disabled = false;
  };
  watchJob();
}

// Remplit la liste des chaînes suivies (titre, cartes, « Charger plus »).
function knChFill(st, { total, followed, items }) {
  const filtered = Boolean(st.q || st.cat);
  $('#kn-chcount').textContent = filtered ? t('kn.ch.matches', { n: total, num: num(total) }) : t(isAdmin() ? 'kn.ch.followed' : 'kn.ch.listed', { n: num(followed) });
  const grid = $('#ch-grid');
  grid.innerHTML = items.length ? items.map(chCard).join('') : knChEmpty(st);
  grid.classList.add('stagger');
  stagger(grid);
  $('#more-row').hidden = items.length >= total;
}

let KN_CH_SEQ = 0;
async function knChReload(st) {
  const seq = ++KN_CH_SEQ;
  const qs = new URLSearchParams();
  if (st.q) qs.set('q', st.q);
  if (st.cat) qs.set('category', st.cat);
  history.replaceState(null, '', '#/channels' + (qs.toString() ? '?' + qs : ''));
  $('#ch-grid').classList.add('kn-busy');
  try {
    const res = await api('/channels?' + new URLSearchParams({ q: st.q, category: st.cat, limit: 60 }));
    if (seq !== KN_CH_SEQ || !$('#ch-grid')) return;
    $('#ch-grid').classList.remove('kn-busy');
    knChFill(st, res);
  } catch (e) {
    if (seq !== KN_CH_SEQ || !$('#ch-grid')) return;
    $('#ch-grid').classList.remove('kn-busy');
    toast(e.message, true);
  }
}

const knChEmpty = (st = {}) => uiEmpty(st.q
  ? { ico: 'search', title: t('kn.ch.noMatchT'), text: t('kn.ch.noMatchText') }
  : st.cat ? { ico: 'filter', title: t('kn.ch.noCatT'), text: t('kn.ch.noCatText') }
    : { ico: 'channels', title: t('ch.none'), text: t('kn.ch.noneText') });

const knAvatar = (src, name, cls = 'kn-av') => {
  const letter = esc((String(name || '?').replace(/^@/, '')[0] || '?').toUpperCase());
  return src
    ? `<span class="${cls}"><img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"><b>${letter}</b></span>`
    : `<span class="${cls}"><b>${letter}</b></span>`;
};

// « 295K subscribers » (texte anglais de YouTube) → « 295 k abonnés » dans la langue de l'interface.
function knSubs(s) {
  const m = String(s || '').match(/([\d.,]+)\s*([KMB])?/i);
  if (!m) return '';
  const n = parseFloat(m[1].replace(/,/g, '')) * ({ k: 1e3, m: 1e6, b: 1e9 }[(m[2] || '').toLowerCase()] || 1);
  if (!Number.isFinite(n)) return '';
  return t('kn.ch.subs', { n, num: new Intl.NumberFormat(locale(), { notation: 'compact', maximumFractionDigits: 1 }).format(n) });
}

function chCard(c) {
  const name = c.name || c.handle || '?';
  const handle = String(c.handle || '').startsWith('@') ? c.handle : '';
  const cc = c.category && cat(c.category);
  return `<article class="kn-chc" data-ch="${c.id}">
    <div class="kn-chc-row">
      <a class="kn-chc-main" href="${c.channelId ? `https://www.youtube.com/channel/${esc(c.channelId)}` : handle ? `https://www.youtube.com/${esc(handle)}` : '#'}" target="_blank" rel="noopener" title="${t('kn.ch.openYt')}">
        ${knAvatar(c.avatar, name)}
        <span class="kn-chc-id"><b>${esc(name)}</b><small>${[handle, knSubs(c.subscribers)].filter(Boolean).map((x) => esc(x)).join(' · ') || '&nbsp;'}</small></span>
      </a>
      <div class="kn-chc-act">
        <button type="button" class="btn small" data-vids="${c.id}" aria-expanded="false">${icon('video')}<span>${t('kn.ch.videos')}</span>${icon('chevron-down', 'kn-chev')}</button>
        <button type="button" class="icon-btn admin-only" data-refresh="${c.id}" title="${t('kn.ch.refresh')}" aria-label="${t('kn.ch.refresh')}">${icon('refresh')}</button>
        <button type="button" class="icon-btn admin-only kn-danger" data-del="${c.id}" data-name="${esc(name)}" title="${t('ch.unlink')}" aria-label="${t('ch.unlink')}">${icon('trash')}</button>
      </div>
    </div>
    <div class="kn-chc-meta">${cc ? `<span class="kn-cat"><i style="background:${cc.color}"></i>${esc(cc.label)}</span>` : ''}<span class="kn-when" data-when>${c.lastFetch ? icon('clock') + t('kn.ch.fetched', { when: ago(c.lastFetch) }) : ''}</span></div>
    <div class="kn-chc-vids" hidden></div>
  </article>`;
}

async function knChAction(e) {
  const del = e.target.closest('[data-del]');
  const ref = e.target.closest('[data-refresh]');
  const vids = e.target.closest('[data-vids]');
  if (!del && !ref && !vids) return;
  e.preventDefault();
  const el = e.target.closest('.kn-chc');
  if (del) {
    if (!confirm(t('kn.ch.confirmDel', { name: del.dataset.name }))) return;
    try { await api('/channels/' + del.dataset.del, { method: 'DELETE' }); } catch (err) { toast(err.message, true); return; }
    const done = () => el.remove();
    if (reduced) done();
    else el.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 220, easing: 'ease-in' }).onfinish = done;
    toast(t('kn.ch.removed'));
    refreshStats();
    return;
  }
  if (ref) {
    ref.disabled = true;
    ref.classList.add('kn-spin');
    try {
      const r = await api('/channels/' + ref.dataset.refresh + '/refresh', { method: 'POST', timeout: 45e3 });
      toast(r.added ? t('kn.ch.refreshed', { n: r.added, num: num(r.added) }) : t('kn.ch.upToDate'));
      $('[data-when]', el).innerHTML = icon('clock') + t('kn.ch.fetched', { when: ago(new Date().toISOString()) });
      if (!$('.kn-chc-vids', el).hidden) knChVideos(el, ref.dataset.refresh);
      if (r.added) refreshStats();
    } catch (err) { toast(knErr(err, '', false), true); }
    ref.disabled = false;
    ref.classList.remove('kn-spin');
    return;
  }
  const box = $('.kn-chc-vids', el);
  const open = box.hidden;
  box.hidden = !open;
  el.classList.toggle('open', open);
  vids.setAttribute('aria-expanded', open);
  if (open) knChVideos(el, vids.dataset.vids);
}

async function knChVideos(el, id) {
  const box = $('.kn-chc-vids', el);
  box.innerHTML = `<div class="kn-vids">${'<div class="kn-vid"><span class="kn-vid-th skel"></span></div>'.repeat(4)}</div>`;
  let res;
  try { res = await api('/channels/' + id + '/videos'); }
  catch (e) { box.innerHTML = `<p class="kn-muted">${esc(e.message)}</p>`; return; }
  if (!res.items.length) { box.innerHTML = `<p class="kn-muted">${icon('info')}${isAdmin() ? t('kn.ch.noVidsAdmin') : t('kn.ch.noVids')}</p>`; return; }
  box.innerHTML = `<div class="kn-vids">${res.items.map((r) => knVid({ title: r.title, url: r.url, thumbnail: r.thumbnail, when: (String(r.description || '').match(/\d{4}-\d{2}-\d{2}T[\d:.]+(?:Z|[+-]\d{2}:\d{2})/) || [])[0] || r.createdAt, id: r.id })).join('')}</div>
    ${res.total > res.items.length ? `<a class="kn-link" href="#/library?q=${encodeURIComponent(el.querySelector('.kn-chc-id b').textContent)}&type=video">${t('kn.ch.allVids', { n: num(res.total) })}${icon('arrow-right')}</a>` : ''}`;
  $$('[data-rid]', box).forEach((a) => a.onclick = (e) => {
    const r = res.items.find((x) => x.id === a.dataset.rid);
    if (!r) return;
    e.preventDefault();
    openDetail(r);
  });
}

// Petite vignette de vidéo (aperçu d'une chaîne ou vidéos d'une chaîne suivie).
function knVid(v) {
  const when = v.text ? esc(v.text) : v.when && !Number.isNaN(Date.parse(v.when)) ? ago(v.when) : esc(v.when || '');
  return `<a class="kn-vid" href="${esc(v.url)}" target="_blank" rel="noopener" ${v.id ? `data-rid="${v.id}"` : ''}>
    <span class="kn-vid-th">${v.thumbnail ? `<img src="${esc(v.thumbnail)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}${icon(v.ico || 'video')}</span>
    <b title="${esc(v.title)}">${esc(v.title)}</b>${when ? `<small>${when}</small>` : ''}</a>`;
}

let KN_PREV_SEQ = 0;
async function knChPreview(input) {
  const box = $('#kn-chprev');
  const value = String(input || '').trim();
  if (!box) return;
  if (!value) { box.innerHTML = ''; $('#kn-chq').focus(); return; }
  const seq = ++KN_PREV_SEQ;
  const btn = $('#kn-chgo');
  btn.disabled = true;
  box.innerHTML = `<div class="kn-prev kn-prev-loading"><span class="spinner"></span><div><b>${t('kn.ch.looking')}</b><p>${esc(value)}</p></div></div>`;
  let p;
  try { p = await api('/channels/preview?q=' + encodeURIComponent(value), { timeout: 45e3 }); }
  catch (e) {
    if (seq !== KN_PREV_SEQ) return;
    btn.disabled = false;
    const failT = ['channelTimeout', 'channelOffline', 'channelBusy', 'channelUnreadable'].includes(e.key) ? 'kn.ch.failNet' : ['channelBadUrl', 'channelNotYoutube', 'channelPlaylist', 'channelMissing'].includes(e.key) ? 'kn.ch.failLink' : 'kn.ch.failT';
    box.innerHTML = `<div class="kn-prev kn-prev-err">${icon('alert')}<div><b>${t(failT)}</b><p>${knErr(e, value)}</p></div></div>`;
    return;
  }
  if (seq !== KN_PREV_SEQ || !document.body.contains(box)) return;
  btn.disabled = false;
  const meta = [p.handle, knSubs(p.subscribers)].filter(Boolean).map((x) => esc(x)).join(' · ');
  box.innerHTML = `<div class="kn-prev">
    <div class="kn-prev-main">
      ${knAvatar(p.avatar, p.name, 'kn-av kn-av-lg')}
      <div class="kn-prev-id"><b>${esc(p.name)}</b>${meta ? `<span>${meta}</span>` : ''}${p.description ? `<p>${esc(p.description)}</p>` : ''}</div>
      <div class="kn-prev-act">
        ${p.linked ? uiChip(t('kn.ch.already'), 'ok', 'check') : `<select class="select admin-only" id="kn-chcat" aria-label="${t('f.category')}"><option value="">${t('autoCategory')}</option>${catOptions()}</select>
        <button type="button" class="btn primary admin-only" id="kn-follow">${icon('plus')}${t('kn.ch.follow')}</button>`}
        <a class="btn" href="${esc(p.url)}" target="_blank" rel="noopener">${icon('external')}${t('kn.ch.openYt')}</a>
      </div>
    </div>
    ${p.videos && p.videos.length
      ? `<div class="kn-prev-vids"><h4>${t('kn.ch.latest')}</h4><div class="kn-vids">${p.videos.map((v) => knVid({ ...v, when: v.published })).join('')}</div></div>`
      : `<p class="kn-muted">${icon('info')}${p.videosError ? t('kn.ch.noFeed') : t('kn.ch.noVideos')}</p>`}
    ${p.others && p.others.length ? `<div class="kn-others"><span>${t('kn.ch.others')}</span>${p.others.map((o) => `<button type="button" class="kn-other" data-other="${esc(o.channelId)}">${knAvatar(o.avatar, o.name, 'kn-av kn-av-xs')}<span>${esc(o.name)}</span></button>`).join('')}</div>` : ''}
  </div>`;
  if (!reduced) box.firstElementChild.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  $$('[data-other]', box).forEach((b) => b.onclick = () => { $('#kn-chq').value = 'https://www.youtube.com/channel/' + b.dataset.other; knChPreview(b.dataset.other); });
  const follow = $('#kn-follow');
  if (follow && isAdmin()) follow.onclick = async () => {
    follow.disabled = true;
    follow.innerHTML = `<span class="spinner"></span>${t('kn.ch.following')}`;
    try {
      await api('/channels', { method: 'POST', body: { handle: p.channelId, category: $('#kn-chcat').value } });
      toast(t('ch.linked'));
      refreshStats();
      route();
    } catch (e) {
      toast(knErr(e, p.name, false), true);
      follow.disabled = false;
      follow.innerHTML = icon('plus') + t('kn.ch.follow');
    }
  };
}
